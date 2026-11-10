<?php

namespace Tests\Feature\Console;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * renvia:recuperar-acesso-admin (Etapa 24, caso B): recuperação EXCEPCIONAL de um administrador
 * existente. Nunca cria conta, exige motivo e confirmação, não reativa sem --reativar, gera senha
 * temporária (só o hash é gravado), devolve a conta ao primeiro acesso e registra a operação sem a senha.
 */
class RecuperarAcessoAdminTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private const MOTIVO = 'Último admin perdeu a senha; pedido formal da direção em 10/11.';

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    /** Roda o comando sem interação e devolve [código de saída, saída]. */
    private function rodar(array $parametros): array
    {
        $codigo = Artisan::call('renvia:recuperar-acesso-admin', $parametros + ['--no-interaction' => true]);

        return [$codigo, Artisan::output()];
    }

    private function parametros(array $extra = []): array
    {
        return array_merge([
            'organizacao' => $this->orgB->id,
            'email' => 'admin-b@teste.invalid',
            '--motivo' => self::MOTIVO,
            '--confirmar' => true,
        ], $extra);
    }

    /** A senha temporária impressa: a linha de 4 grupos de 4 símbolos. */
    private function senhaDa(string $saida): string
    {
        $this->assertSame(1, preg_match('/^\s+([A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){3})\s*$/m', $saida, $m), "senha não encontrada na saída:\n{$saida}");

        return $m[1];
    }

    public function test_recupera_o_admin_existente_e_devolve_ao_primeiro_acesso(): void
    {
        Log::spy();
        $sessaoAntiga = $this->login('admin-b@teste.invalid')->assertOk();

        [$codigo, $saida] = $this->rodar($this->parametros());

        $this->assertSame(0, $codigo, $saida);
        $senha = $this->senhaDa($saida);
        $admin = $this->adminB->fresh();
        $this->assertTrue(Hash::check($senha, $admin->password));
        $this->assertNotSame($senha, $admin->password);
        $this->assertNull($admin->senha_definida_em);
        $this->assertFalse(Hash::check(self::SENHA, $admin->password));

        // A sessão antiga cai; o login novo, com a temporária, entra no primeiro acesso.
        $this->assertErroApiSemDetalhes($this->novaRequisicao()->usarCookieDeSessaoDe($sessaoAntiga)->daSpa()->getJson('/api/v1/auth/me'), 401, 'nao_autenticado');
        $this->outroNavegador()->login('admin-b@teste.invalid', $senha)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);

        // Registro da operação, SEM a senha.
        Log::shouldHaveReceived('warning')->once()->withArgs(function (string $mensagem, array $contexto) use ($senha) {
            return $mensagem === 'renvia.recuperacao_admin'
                && $contexto['organizacao_id'] === $this->orgB->id
                && $contexto['usuario_id'] === $this->adminB->id
                && $contexto['motivo'] === self::MOTIVO
                && ! str_contains(json_encode($contexto), $senha);
        });
    }

    public function test_nunca_cria_conta_nem_aceita_quem_nao_e_admin_da_organizacao(): void
    {
        $total = Usuario::count();

        foreach ([
            ['email' => 'nao-existe@teste.invalid'],
            ['email' => 'operador-b@teste.invalid'],      // existe, mas é operador
            ['email' => 'admin-a@teste.invalid'],         // admin, mas de OUTRA organização
            ['email' => 'super@teste.invalid'],           // superadmin
            ['organizacao' => 999999],
        ] as $extra) {
            [$codigo, $saida] = $this->rodar($this->parametros($extra));
            $this->assertSame(1, $codigo, $saida);
        }

        $this->assertSame($total, Usuario::count());
        $this->assertTrue(Hash::check(self::SENHA, $this->adminA->fresh()->password));
        $this->assertTrue(Hash::check(self::SENHA, $this->operadorB->fresh()->password));
    }

    public function test_exige_motivo_e_confirmacao_explicita(): void
    {
        [$semMotivo] = $this->rodar($this->parametros(['--motivo' => null]));
        [$motivoCurto] = $this->rodar($this->parametros(['--motivo' => 'curto']));
        // Sem --confirmar, em modo não interativo, a pergunta assume "não".
        [$semConfirmar, $saida] = $this->rodar(array_diff_key($this->parametros(), ['--confirmar' => true]));

        $this->assertSame([1, 1, 1], [$semMotivo, $motivoCurto, $semConfirmar]);
        $this->assertStringContainsString('Cancelado', $saida);
        $this->assertTrue(Hash::check(self::SENHA, $this->adminB->fresh()->password));
    }

    public function test_conta_desativada_so_e_reativada_com_reativar(): void
    {
        $this->adminB->forceFill(['ativo' => false])->save();

        [$codigo] = $this->rodar($this->parametros());
        $this->assertSame(1, $codigo);
        $this->assertFalse($this->adminB->fresh()->ativo);
        $this->assertTrue(Hash::check(self::SENHA, $this->adminB->fresh()->password));

        [$codigo, $saida] = $this->rodar($this->parametros(['--reativar' => true]));
        $this->assertSame(0, $codigo, $saida);
        $this->assertTrue($this->adminB->fresh()->ativo);
        $this->outroNavegador()->login('admin-b@teste.invalid', $this->senhaDa($saida))->assertOk();
    }

    public function test_organizacao_desativada_e_recusada(): void
    {
        $this->orgB->forceFill(['ativo' => false])->save();

        [$codigo] = $this->rodar($this->parametros());

        $this->assertSame(1, $codigo);
        $this->assertTrue(Hash::check(self::SENHA, $this->adminB->fresh()->password));
    }

    /** A senha temporária não é gravada em arquivo nenhum (nem storage/app/private, nem log). */
    public function test_a_senha_nao_e_gravada_em_arquivo(): void
    {
        $antes = $this->arquivosDoStorage();

        [, $saida] = $this->rodar($this->parametros());
        $senha = $this->senhaDa($saida);

        foreach ($this->arquivosDoStorage() as $caminho => $modificadoEm) {
            if (($antes[$caminho] ?? null) === $modificadoEm) {
                continue;
            }
            $this->assertStringNotContainsString($senha, (string) @file_get_contents($caminho), "{$caminho} contém a senha temporária.");
        }
        $this->assertStringNotContainsString($senha, (string) $this->adminB->fresh()->getRawOriginal('password'));
    }

    /** @return array<string, int> caminho => modificado em (storage/app e storage/logs) */
    private function arquivosDoStorage(): array
    {
        $arquivos = [];
        foreach ([storage_path('app'), storage_path('logs')] as $pasta) {
            if (! File::isDirectory($pasta)) {
                continue;
            }
            foreach (File::allFiles($pasta) as $arquivo) {
                $arquivos[$arquivo->getPathname()] = $arquivo->getMTime();
            }
        }

        return $arquivos;
    }
}
