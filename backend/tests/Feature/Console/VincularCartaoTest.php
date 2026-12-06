<?php

namespace Tests\Feature\Console;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * renvia:vincular-cartao (Etapa 41). Roda em renvia_test (phpunit.xml força DB_DATABASE), com usuários
 * fictícios criados pelo cenário de duas organizações. Nunca toca no banco renvia.
 */
class VincularCartaoTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;

    private const UID = '769F8C06';

    private const OUTRO_UID = '6C12DB06';

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    private function tag(Usuario $usuario): ?string
    {
        return DB::table('usuarios')->where('id', $usuario->id)->value('tag_rfid_uid');
    }

    private function vincular(Usuario|int $usuario, string $uid, array $opcoes = []): \Illuminate\Testing\PendingCommand
    {
        return $this->artisan('renvia:vincular-cartao', ['usuario' => $usuario instanceof Usuario ? $usuario->id : $usuario, 'uid' => $uid] + $opcoes);
    }

    // ---------------------------------------------------------------- simulação

    public function test_sem_gravar_o_comando_so_simula_e_nada_muda(): void
    {
        $this->vincular($this->operadorA, self::UID)
            ->expectsOutputToContain('SIMULAÇÃO')
            ->expectsOutputToContain('Simulação concluída: nenhuma alteração foi feita.')
            ->assertExitCode(0);

        $this->assertNull($this->tag($this->operadorA));
    }

    public function test_confirmar_sozinho_nao_grava_sem_o_gravar(): void
    {
        $this->vincular($this->operadorA, self::UID, ['--confirmar' => true])->assertExitCode(0);

        $this->assertNull($this->tag($this->operadorA), '--confirmar só dispensa a pergunta de --gravar.');
    }

    // ---------------------------------------------------------------- gravação

    public function test_gravar_com_confirmacao_vincula_o_cartao_em_maiusculas(): void
    {

        $this->vincular($this->operadorA, '769f8c06', ['--gravar' => true])
            ->expectsConfirmation('Confirma o vínculo?', 'yes')
            ->expectsOutputToContain('Cartão vinculado.')
            ->assertExitCode(0);

        $this->assertSame(self::UID, $this->tag($this->operadorA));
    }

    public function test_recusar_a_confirmacao_nao_grava(): void
    {
        $this->vincular($this->operadorA, self::UID, ['--gravar' => true])
            ->expectsConfirmation('Confirma o vínculo?', 'no')
            ->expectsOutputToContain('Cancelado: nada foi alterado.')
            ->assertExitCode(1);

        $this->assertNull($this->tag($this->operadorA));
    }

    public function test_gravar_com_confirmar_nao_pergunta(): void
    {
        $this->vincular($this->adminA, self::UID, ['--gravar' => true, '--confirmar' => true])->assertExitCode(0);

        $this->assertSame(self::UID, $this->tag($this->adminA));
    }

    public function test_o_log_registra_quem_e_quando_mas_nunca_o_uid(): void
    {
        $registrado = [];
        Log::shouldReceive('warning')->once()->andReturnUsing(function (string $mensagem, array $contexto) use (&$registrado): void {
            $registrado = ['mensagem' => $mensagem] + $contexto;
        });

        $this->vincular($this->operadorA, self::UID, ['--gravar' => true, '--confirmar' => true])->assertExitCode(0);

        $this->assertSame('renvia.vinculo_cartao', $registrado['mensagem']);
        $this->assertSame($this->operadorA->id, $registrado['usuario_id']);
        $this->assertStringNotContainsString(self::UID, json_encode($registrado));
    }

    public function test_mesmo_cartao_no_mesmo_usuario_nao_muda_nada(): void
    {
        $this->operadorA->forceFill(['tag_rfid_uid' => self::UID])->save();

        $this->vincular($this->operadorA, self::UID, ['--gravar' => true])
            ->expectsOutputToContain('Nada a fazer.')
            ->assertExitCode(0);

        $this->assertSame(self::UID, $this->tag($this->operadorA));
    }

    public function test_outro_cartao_substitui_o_antigo_e_avisa(): void
    {
        $this->operadorA->forceFill(['tag_rfid_uid' => self::UID])->save();

        $this->vincular($this->operadorA, self::OUTRO_UID, ['--gravar' => true, '--confirmar' => true])
            ->expectsOutputToContain('SUBSTITUÍDO')
            ->assertExitCode(0);

        $this->assertSame(self::OUTRO_UID, $this->tag($this->operadorA));
    }

    // ---------------------------------------------------------------- recusas

    public function test_uid_ja_vinculado_a_outro_usuario_da_mesma_organizacao_e_recusado(): void
    {
        $this->adminA->forceFill(['tag_rfid_uid' => self::UID])->save();

        $this->vincular($this->operadorA, self::UID, ['--gravar' => true, '--confirmar' => true])
            ->expectsOutputToContain('já está vinculado a outro usuário da mesma organização')
            ->assertExitCode(1);

        $this->assertNull($this->tag($this->operadorA));
        $this->assertSame(self::UID, $this->tag($this->adminA));
    }

    public function test_o_mesmo_uid_em_outra_organizacao_nao_conflita_nem_e_revelado(): void
    {
        $this->operadorB->forceFill(['tag_rfid_uid' => self::UID])->save();

        $this->vincular($this->operadorA, self::UID, ['--gravar' => true, '--confirmar' => true])
            ->doesntExpectOutputToContain('Organização B')
            ->assertExitCode(0);

        $this->assertSame(self::UID, $this->tag($this->operadorA));
        $this->assertSame(self::UID, $this->tag($this->operadorB), 'O cartão da outra organização não foi tocado.');
    }

    public function test_superadmin_nao_recebe_cartao(): void
    {
        $this->vincular($this->superadmin, self::UID, ['--gravar' => true, '--confirmar' => true])
            ->expectsOutputToContain('superadmin')
            ->assertExitCode(1);

        $this->assertNull($this->tag($this->superadmin));
    }

    public function test_usuario_inativo_nao_recebe_cartao(): void
    {
        $inativo = $this->criarUsuario('operador', $this->orgA, 'inativo@teste.invalid', ativo: false);

        $this->vincular($inativo, self::UID, ['--gravar' => true, '--confirmar' => true])
            ->expectsOutputToContain('desativado')
            ->assertExitCode(1);

        $this->assertNull($this->tag($inativo));
    }

    public function test_organizacao_inativa_nao_recebe_cartao(): void
    {
        Organizacao::whereKey($this->orgB->id)->update(['ativo' => false]);

        $this->vincular($this->operadorB, self::UID, ['--gravar' => true, '--confirmar' => true])
            ->expectsOutputToContain('organização do usuário está desativada')
            ->assertExitCode(1);

        $this->assertNull($this->tag($this->operadorB));
    }

    public function test_usuario_inexistente_e_id_invalido(): void
    {
        $this->vincular(999999, self::UID, ['--gravar' => true, '--confirmar' => true])
            ->expectsOutputToContain('Usuário não encontrado.')
            ->assertExitCode(1);

        $this->artisan('renvia:vincular-cartao', ['usuario' => 'abc', 'uid' => self::UID])
            ->expectsOutputToContain('Usuário não encontrado.')
            ->assertExitCode(1);
    }

    public function test_uid_invalido_e_recusado_antes_de_qualquer_consulta(): void
    {
        foreach (['XYZ', '769F8C0', '76:9F:8C:06', '769F8C06 '] as $uid) {
            $this->vincular($this->operadorA, $uid, ['--gravar' => true, '--confirmar' => true])
                ->expectsOutputToContain('UID inválido')
                ->assertExitCode(1);
        }

        $this->assertNull($this->tag($this->operadorA));
    }

    // ---------------------------------------------------------------- schema (última barreira)

    public function test_o_banco_recusa_cartao_em_superadmin_e_uid_repetido_na_organizacao(): void
    {
        try {
            DB::table('usuarios')->where('id', $this->superadmin->id)->update(['tag_rfid_uid' => self::UID]);
            $this->fail('chk_usuarios_superadmin_sem_rfid deveria recusar.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('chk_usuarios_superadmin_sem_rfid', $e->getMessage());
        }
    }

    public function test_o_banco_recusa_uid_repetido_dentro_da_organizacao(): void
    {
        $this->adminA->forceFill(['tag_rfid_uid' => self::UID])->save();

        $this->expectException(QueryException::class);
        $this->expectExceptionMessage('uq_usuarios_org_rfid');
        DB::table('usuarios')->where('id', $this->operadorA->id)->update(['tag_rfid_uid' => self::UID]);
    }
}
