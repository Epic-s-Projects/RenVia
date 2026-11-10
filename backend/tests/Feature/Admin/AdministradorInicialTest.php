<?php

namespace Tests\Feature\Admin;

use App\Models\Organizacao;
use App\Models\Usuario;
use App\Services\AdministracaoInicial;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Administrador INICIAL (Etapa 24): o superadmin designa o primeiro admin de uma organização que nunca
 * recebeu nenhum; reemite a senha temporária ou corrige o e-mail SÓ antes da ativação; depois da
 * ativação (o admin definiu a própria senha) perde de vez essas permissões.
 */
class AdministradorInicialTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private Organizacao $nova;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();

        // Organização recém-cadastrada: nenhum usuário.
        $this->nova = Organizacao::create([
            'nome' => 'Escola Nova (teste)', 'cnpj' => '11.444.777/0001-61', 'tipo' => 'escola',
            'email' => 'escola@exemplo.invalid', 'telefone' => '(00) 0000-0000', 'cidade' => 'Araras', 'estado' => 'SP',
        ]);
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function designar(Organizacao|int $organizacao, array $corpo = [], ?Usuario $ator = null): TestResponse
    {
        $id = $organizacao instanceof Organizacao ? $organizacao->id : $organizacao;

        return $this->como($ator ?? $this->superadmin)->postJson("/api/v1/organizacoes/{$id}/administrador-inicial", $corpo + [
            'name' => 'Diretora Inicial', 'email' => 'diretora@escola.invalid',
        ]);
    }

    private function reemitir(Organizacao $organizacao, ?Usuario $ator = null): TestResponse
    {
        return $this->como($ator ?? $this->superadmin)->postJson("/api/v1/organizacoes/{$organizacao->id}/administrador-inicial/senha");
    }

    private function corrigir(Organizacao $organizacao, string $email, ?Usuario $ator = null): TestResponse
    {
        return $this->como($ator ?? $this->superadmin)->patchJson("/api/v1/organizacoes/{$organizacao->id}/administrador-inicial", ['email' => $email]);
    }

    /** O administrador inicial faz o primeiro acesso (define a própria senha). */
    private function ativar(string $email, string $temporaria): void
    {
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->putJson('/api/v1/auth/senha', [
            'senha_atual' => $temporaria, 'password' => 'minha-senha-pessoal-1', 'password_confirmation' => 'minha-senha-pessoal-1',
        ])->assertNoContent();
    }

    // ---- designar -------------------------------------------------------------------------------------

    public function test_superadmin_designa_o_administrador_inicial_com_senha_temporaria(): void
    {
        $this->como($this->superadmin)->getJson("/api/v1/organizacoes/{$this->nova->id}")->assertOk()
            ->assertJsonPath('organizacao.administracao.situacao', 'sem_administrador')
            ->assertJsonPath('organizacao.administracao.administrador_inicial', null);

        $resposta = $this->designar($this->nova)->assertCreated()
            ->assertJsonPath('organizacao.id', $this->nova->id)
            ->assertJsonPath('organizacao.administracao.situacao', 'aguardando_primeiro_acesso')
            ->assertJsonPath('organizacao.administracao.administrador_inicial', [
                'name' => 'Diretora Inicial', 'email' => 'diretora@escola.invalid', 'ativo' => true, 'senha_pendente' => true,
            ]);
        $this->assertStringContainsString('no-store', $resposta->headers->get('Cache-Control'));

        $temporaria = $resposta->json('senha_temporaria');
        $admin = Usuario::where('email', 'diretora@escola.invalid')->sole();
        $this->assertSame('admin', $admin->papel);
        $this->assertSame($this->nova->id, $admin->organizacao_id);
        $this->assertNull($admin->senha_definida_em);
        $this->assertTrue(Hash::check($temporaria, $admin->password));

        // A senha temporária NÃO aparece em nenhuma consulta posterior.
        foreach (['/api/v1/organizacoes', "/api/v1/organizacoes/{$this->nova->id}"] as $rota) {
            $corpo = $this->como($this->superadmin)->getJson($rota)->assertOk()->getContent();
            $this->assertStringNotContainsString($temporaria, $corpo);
            $this->assertStringNotContainsString('senha_temporaria', $corpo);
        }
    }

    public function test_o_superadmin_nao_escolhe_senha_papel_nem_organizacao(): void
    {
        foreach (['password' => 'escolhida-123', 'password_confirmation' => 'escolhida-123', 'papel' => 'superadmin', 'organizacao_id' => $this->orgA->id, 'ativo' => false, 'senha_definida_em' => '2026-01-01T00:00:00Z'] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->designar($this->nova, [$campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        }
        $this->assertSame(0, Usuario::where('organizacao_id', $this->nova->id)->count());
    }

    /** Uma conta inicial pendente JÁ conta como designada: não autoriza criar outras. */
    public function test_segundo_administrador_inicial_e_recusado_mesmo_com_o_primeiro_pendente(): void
    {
        $this->designar($this->nova)->assertCreated();

        $this->assertErroApiSemDetalhes($this->designar($this->nova, ['email' => 'outro@escola.invalid']), 409, 'administrador_ja_designado');
        $this->assertSame(1, Usuario::where('organizacao_id', $this->nova->id)->count());
    }

    public function test_organizacao_que_ja_tem_admin_nao_recebe_administrador_inicial(): void
    {
        // A tem admin ativo; B também. Nenhuma das duas recebe outro admin pelo superadmin.
        foreach ([$this->orgA, $this->orgB] as $organizacao) {
            $this->assertErroApiSemDetalhes($this->designar($organizacao, ['email' => "extra-{$organizacao->id}@teste.invalid"]), 409, 'administrador_ja_designado');
        }

        // Nem quando o único admin está DESATIVADO (a regra não é "nenhum admin ativo").
        $this->adminB->forceFill(['ativo' => false])->save();
        $this->assertErroApiSemDetalhes($this->designar($this->orgB, ['email' => 'extra@teste.invalid']), 409, 'administrador_ja_designado');
        $this->assertSame(0, Usuario::where('email', 'like', 'extra%')->count());
    }

    /** Organização com operadores, mas sem nenhum admin (dado legado): pode receber o inicial. */
    public function test_organizacao_so_com_operador_pode_receber_o_inicial(): void
    {
        $this->criarUsuario('operador', $this->nova, 'operador-legado@teste.invalid');

        $this->designar($this->nova)->assertCreated();
    }

    public function test_organizacao_desativada_nao_recebe_administrador_inicial(): void
    {
        $this->nova->forceFill(['ativo' => false])->save();

        $this->assertErroApiSemDetalhes($this->designar($this->nova), 409, 'organizacao_inativa');
        $this->assertSame(0, Usuario::where('organizacao_id', $this->nova->id)->count());
    }

    public function test_email_ja_usado_e_recusado(): void
    {
        $corpo = $this->assertErroApi($this->designar($this->nova, ['email' => 'operador-b@teste.invalid']), 422, 'validacao_falhou');

        $this->assertObjectHasProperty('email', $corpo->erro->detalhes);
        $this->assertSame(0, Usuario::where('organizacao_id', $this->nova->id)->count());
    }

    public function test_organizacao_inexistente_responde_404(): void
    {
        $this->assertErroApiSemDetalhes($this->designar(999999), 404, 'recurso_nao_encontrado');
    }

    public function test_admin_e_operador_nao_usam_as_rotas_institucionais(): void
    {
        foreach ([$this->adminA, $this->operadorA] as $ator) {
            $this->assertErroApiSemDetalhes($this->designar($this->nova, [], $ator), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->reemitir($this->orgA, $ator), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->corrigir($this->orgA, 'x@teste.invalid', $ator), 403, 'acesso_negado');
        }
        $this->assertSame(0, Usuario::where('organizacao_id', $this->nova->id)->count());
    }

    /**
     * Concorrência: a designação trava a linha da organização (FOR UPDATE) antes de conferir. O PHPUnit
     * usa uma conexão só; aqui, a segunda chamada chega ao Service depois da primeira, como a segunda
     * transação depois do lock, e relê a organização já com o admin.
     */
    public function test_designacao_concorrente_cria_um_so_administrador(): void
    {
        $servico = app(AdministracaoInicial::class);

        $primeira = $servico->designar($this->nova, 'Um', 'um@escola.invalid');
        $segunda = $servico->designar($this->nova, 'Dois', 'dois@escola.invalid');

        $this->assertArrayHasKey('senha_temporaria', $primeira);
        $this->assertSame(['erro' => 'administrador_ja_designado'], $segunda);
        $this->assertSame(['um@escola.invalid'], Usuario::where('organizacao_id', $this->nova->id)->pluck('email')->all());
    }

    // ---- antes da ativação: reemitir e corrigir ---------------------------------------------------------------

    /** Caso A: a senha temporária se perdeu antes do primeiro acesso. */
    public function test_reemitir_a_senha_antes_da_ativacao_invalida_a_anterior(): void
    {
        $primeira = $this->designar($this->nova)->json('senha_temporaria');

        $resposta = $this->reemitir($this->nova)->assertOk()
            ->assertJsonPath('organizacao.administracao.situacao', 'aguardando_primeiro_acesso');
        $this->assertStringContainsString('no-store', $resposta->headers->get('Cache-Control'));
        $segunda = $resposta->json('senha_temporaria');

        $this->assertNotSame($primeira, $segunda);
        $this->assertErroApiSemDetalhes($this->outroNavegador()->login('diretora@escola.invalid', $primeira), 401, 'credenciais_invalidas');
        $this->outroNavegador()->login('diretora@escola.invalid', $segunda)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);
    }

    public function test_corrigir_o_email_antes_da_ativacao(): void
    {
        $temporaria = $this->designar($this->nova, ['email' => 'diretora@escola-errada.invalid'])->json('senha_temporaria');

        $this->corrigir($this->nova, 'diretora@escola.invalid')->assertOk()
            ->assertJsonPath('organizacao.administracao.administrador_inicial.email', 'diretora@escola.invalid')
            ->assertJsonMissingPath('senha_temporaria');

        // A senha temporária continua a mesma; só o e-mail mudou.
        $this->outroNavegador()->login('diretora@escola.invalid', $temporaria)->assertOk();

        $corpo = $this->assertErroApi($this->corrigir($this->nova, 'admin-a@teste.invalid'), 422, 'validacao_falhou');
        $this->assertObjectHasProperty('email', $corpo->erro->detalhes);

        $nome = $this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$this->nova->id}/administrador-inicial", ['email' => 'y@escola.invalid', 'name' => 'Outro Nome']);
        $this->assertErroApi($nome, 422, 'validacao_falhou');
    }

    public function test_reemitir_ou_corrigir_sem_administrador_designado_responde_409(): void
    {
        $this->assertErroApiSemDetalhes($this->reemitir($this->nova), 409, 'sem_administrador_inicial');
        $this->assertErroApiSemDetalhes($this->corrigir($this->nova, 'x@escola.invalid'), 409, 'sem_administrador_inicial');
    }

    public function test_reemitir_ou_corrigir_com_organizacao_desativada_responde_409(): void
    {
        $this->designar($this->nova)->assertCreated();
        $this->nova->forceFill(['ativo' => false])->save();

        $this->assertErroApiSemDetalhes($this->reemitir($this->nova), 409, 'organizacao_inativa');
        $this->assertErroApiSemDetalhes($this->corrigir($this->nova, 'x@escola.invalid'), 409, 'organizacao_inativa');
    }

    // ---- depois da ativação: o superadmin perde as permissões ---------------------------------------------

    public function test_depois_da_ativacao_o_superadmin_perde_reemissao_e_correcao_de_vez(): void
    {
        $temporaria = $this->designar($this->nova)->json('senha_temporaria');
        $this->ativar('diretora@escola.invalid', $temporaria);

        $this->como($this->superadmin)->getJson("/api/v1/organizacoes/{$this->nova->id}")->assertOk()
            ->assertJsonPath('organizacao.administracao.situacao', 'ativa')
            ->assertJsonPath('organizacao.administracao.administrador_inicial.senha_pendente', false);

        $hash = Usuario::where('email', 'diretora@escola.invalid')->value('password');
        $this->assertErroApiSemDetalhes($this->reemitir($this->nova), 409, 'administracao_ativada');
        $this->assertErroApiSemDetalhes($this->corrigir($this->nova, 'outra@escola.invalid'), 409, 'administracao_ativada');
        $this->assertErroApiSemDetalhes($this->designar($this->nova, ['email' => 'segundo@escola.invalid']), 409, 'administrador_ja_designado');
        $this->assertSame($hash, Usuario::where('email', 'diretora@escola.invalid')->value('password'));

        // Mesmo que o admin, depois, redefina a senha de um OUTRO admin (que volta a ficar pendente),
        // a organização continua "ativa": o superadmin não recupera o poder.
        $admin = Usuario::where('email', 'diretora@escola.invalid')->sole();
        $segundo = $this->como($admin)->postJson('/api/v1/usuarios', ['name' => 'Vice', 'email' => 'vice@escola.invalid', 'papel' => 'admin'])->assertCreated();
        $this->assertTrue($segundo->json('usuario.precisa_trocar_senha'));
        $this->assertErroApiSemDetalhes($this->reemitir($this->nova), 409, 'administracao_ativada');
    }

    /** As organizações que já operavam (contas anteriores à Etapa 24, backfill) nascem "ativa". */
    public function test_organizacoes_existentes_ja_estao_ativas(): void
    {
        $lista = collect($this->como($this->superadmin)->getJson('/api/v1/organizacoes')->assertOk()->json('organizacoes'))->keyBy('id');

        $this->assertSame('ativa', $lista[$this->orgA->id]['administracao']['situacao']);
        $this->assertSame('admin-a@teste.invalid', $lista[$this->orgA->id]['administracao']['administrador_inicial']['email']);
        $this->assertSame('sem_administrador', $lista[$this->nova->id]['administracao']['situacao']);
        $this->assertErroApiSemDetalhes($this->reemitir($this->orgA), 409, 'administracao_ativada');
    }

    // ---- o administrador inicial assume a organização ---------------------------------------------------

    public function test_o_administrador_inicial_ativado_administra_a_propria_organizacao(): void
    {
        $temporaria = $this->designar($this->nova)->json('senha_temporaria');
        $admin = Usuario::where('email', 'diretora@escola.invalid')->sole();

        // Pendente: nada além do primeiro acesso.
        $login = $this->outroNavegador()->login('diretora@escola.invalid', $temporaria)->assertOk();
        $this->assertErroApiSemDetalhes($this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/usuarios'), 403, 'senha_pendente');

        $this->ativar('diretora@escola.invalid', $temporaria);

        $this->como($admin->fresh())->postJson('/api/v1/usuarios', ['name' => 'Operador', 'email' => 'op@escola.invalid', 'papel' => 'operador'])
            ->assertCreated()->assertJsonPath('usuario.organizacao.id', $this->nova->id);
        $this->assertSame(['diretora@escola.invalid', 'op@escola.invalid'], $this->como($admin->fresh())->getJson('/api/v1/usuarios')->assertOk()->json('usuarios.*.email'));
        // Isolamento preservado: não vê a organização A.
        $this->assertErroApiSemDetalhes($this->como($admin->fresh())->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}"), 404, 'recurso_nao_encontrado');

        // O superadmin não vê nada disso.
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson('/api/v1/usuarios'), 403, 'acesso_negado');
        $this->assertStringNotContainsString('op@escola.invalid', $this->como($this->superadmin)->getJson("/api/v1/organizacoes/{$this->nova->id}")->getContent());
    }
}
