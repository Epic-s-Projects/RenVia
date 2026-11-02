<?php

namespace Tests\Feature\Auth;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Redefinição ADMINISTRATIVA (PUT /api/v1/usuarios/{id}/senha) e troca da própria senha
 * (PUT /api/v1/auth/senha). Regras de papel do CLAUDE.md §8 e decisão 8 da Etapa 18.
 */
class RedefinirSenhaTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private const NOVA = 'senha-nova-456';

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    private function redefinir(Usuario $ator, Usuario|int $alvo, array $corpo = []): TestResponse
    {
        $id = $alvo instanceof Usuario ? $alvo->id : $alvo;

        return $this->outroNavegador()->actingAs($ator, 'web')->putJson(
            "/api/v1/usuarios/{$id}/senha",
            $corpo + ['password' => self::NOVA, 'password_confirmation' => self::NOVA],
        );
    }

    private function assertSenha(Usuario $usuario, string $senha): void
    {
        $this->assertTrue(Hash::check($senha, $usuario->fresh()->password), "A senha de {$usuario->email} deveria ser {$senha}.");
    }

    // ---- quem pode redefinir a senha de quem ------------------------------------------------------

    public function test_admin_redefine_a_senha_de_operador_e_de_outro_admin_da_propria_organizacao(): void
    {
        $outroAdminA = $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid');

        $this->redefinir($this->adminA, $this->operadorA)->assertNoContent();
        $this->redefinir($this->adminA, $outroAdminA)->assertNoContent();

        $this->assertSenha($this->operadorA, self::NOVA);
        $this->assertSenha($outroAdminA, self::NOVA);
        $this->assertFalse(Hash::check(self::SENHA, $this->operadorA->fresh()->password));
    }

    public function test_admin_nao_alcanca_usuario_de_outra_organizacao_nem_conhecendo_o_id(): void
    {
        $resposta = $this->redefinir($this->adminA, $this->operadorB);

        $this->assertErroApiSemDetalhes($resposta, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->redefinir($this->adminA, 999999)->getContent(), $resposta->getContent());
        $this->assertSenha($this->operadorB, self::SENHA);
    }

    public function test_admin_nao_redefine_a_senha_do_superadmin(): void
    {
        // O superadmin não pertence à organização do admin: o scope já o esconde (404).
        $this->assertErroApiSemDetalhes($this->redefinir($this->adminA, $this->superadmin), 404, 'recurso_nao_encontrado');
        $this->assertSenha($this->superadmin, self::SENHA);
    }

    public function test_operador_nao_redefine_senha_de_ninguem(): void
    {
        $this->assertErroApiSemDetalhes($this->redefinir($this->operadorA, $this->adminA), 403, 'acesso_negado');
        $outroOperadorA = $this->criarUsuario('operador', $this->orgA, 'operador-a2@teste.invalid');
        $this->assertErroApiSemDetalhes($this->redefinir($this->operadorA, $outroOperadorA), 403, 'acesso_negado');

        $this->assertSenha($this->adminA, self::SENHA);
    }

    public function test_ninguem_redefine_a_propria_senha_por_esta_rota(): void
    {
        $this->assertErroApiSemDetalhes($this->redefinir($this->adminA, $this->adminA), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->redefinir($this->superadmin, $this->superadmin), 403, 'acesso_negado');
    }

    public function test_superadmin_redefine_admin_e_operador_de_qualquer_organizacao(): void
    {
        $this->redefinir($this->superadmin, $this->adminB)->assertNoContent();
        $this->redefinir($this->superadmin, $this->operadorA)->assertNoContent();

        $this->assertSenha($this->adminB, self::NOVA);
        $this->assertSenha($this->operadorA, self::NOVA);
    }

    public function test_superadmin_nao_redefine_a_senha_de_outro_superadmin(): void
    {
        $outroSuper = $this->criarUsuario('superadmin', null, 'super2@teste.invalid');

        $this->assertErroApiSemDetalhes($this->redefinir($this->superadmin, $outroSuper), 403, 'acesso_negado');
        $this->assertSenha($outroSuper, self::SENHA);
    }

    // ---- o corpo nunca muda papel nem organização ---------------------------------------------------

    public function test_corpo_com_papel_ou_organizacao_e_recusado_e_nada_muda(): void
    {
        $papel = $this->redefinir($this->adminA, $this->operadorA, ['papel' => 'superadmin']);
        $this->assertErroApi($papel, 422, 'validacao_falhou');
        $papel->assertJsonStructure(['erro' => ['detalhes' => ['papel']]]);

        $organizacao = $this->redefinir($this->adminA, $this->operadorA, ['organizacao_id' => $this->orgB->id]);
        $this->assertErroApi($organizacao, 422, 'validacao_falhou');

        $operador = $this->operadorA->fresh();
        $this->assertSame('operador', $operador->papel);
        $this->assertSame((int) $this->orgA->id, (int) $operador->organizacao_id);
        $this->assertSenha($this->operadorA, self::SENHA);
    }

    public function test_senha_nova_precisa_de_confirmacao_e_tamanho_minimo(): void
    {
        $this->assertErroApi($this->redefinir($this->adminA, $this->operadorA, ['password_confirmation' => 'outra-coisa']), 422, 'validacao_falhou');
        $this->assertErroApi($this->redefinir($this->adminA, $this->operadorA, ['password' => 'curta', 'password_confirmation' => 'curta']), 422, 'validacao_falhou');
        $this->assertSenha($this->operadorA, self::SENHA);
    }

    public function test_sem_sessao_responde_401(): void
    {
        $resposta = $this->daSpa()->putJson("/api/v1/usuarios/{$this->operadorA->id}/senha", [
            'password' => self::NOVA, 'password_confirmation' => self::NOVA,
        ]);

        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');
    }

    // ---- efeito nas sessões abertas -----------------------------------------------------------------

    public function test_redefinicao_encerra_as_sessoes_abertas_do_alvo(): void
    {
        $sessaoDoOperador = $this->login('operador-a@teste.invalid');
        $this->novaRequisicao()->usarCookieDeSessaoDe($sessaoDoOperador)->daSpa()->getJson('/api/v1/auth/me')->assertOk();

        $this->redefinir($this->adminA, $this->operadorA)->assertNoContent();

        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->usarCookieDeSessaoDe($sessaoDoOperador)->daSpa()->getJson('/api/v1/auth/me'),
            401, 'nao_autenticado'
        );
    }

    /**
     * Caso de borda: senha redefinida ANTES de a sessão fazer qualquer requisição depois do login.
     * O AuthenticateSession do Sanctum só grava o hash da senha na sessão a partir da primeira
     * requisição autenticada; quem cobre este intervalo é o próprio SessionGuard::login(), que no
     * Laravel 13 já grava "password_hash_web" no login. Este teste protege contra uma mudança desse
     * comportamento numa atualização do framework.
     */
    public function test_redefinicao_logo_apos_o_login_tambem_encerra_a_sessao(): void
    {
        $sessaoDoOperador = $this->login('operador-a@teste.invalid');

        $this->redefinir($this->adminA, $this->operadorA)->assertNoContent();

        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->usarCookieDeSessaoDe($sessaoDoOperador)->daSpa()->getJson('/api/v1/auth/me'),
            401, 'nao_autenticado'
        );
    }

    // ---- troca da própria senha ---------------------------------------------------------------------

    public function test_usuario_troca_a_propria_senha_informando_a_atual_e_a_sessao_continua(): void
    {
        $login = $this->login('operador-a@teste.invalid');

        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->putJson('/api/v1/auth/senha', [
            'senha_atual' => self::SENHA, 'password' => self::NOVA, 'password_confirmation' => self::NOVA,
        ])->assertNoContent();

        $this->assertSenha($this->operadorA, self::NOVA);
        // A sessão em que a troca foi feita continua válida.
        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me')->assertOk();
    }

    public function test_troca_da_propria_senha_exige_a_senha_atual_correta(): void
    {
        $resposta = $this->actingAs($this->operadorA, 'web')->putJson('/api/v1/auth/senha', [
            'senha_atual' => 'errada-errada', 'password' => self::NOVA, 'password_confirmation' => self::NOVA,
        ]);

        $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $resposta->assertJsonStructure(['erro' => ['detalhes' => ['senha_atual']]]);
        $this->assertSenha($this->operadorA, self::SENHA);
    }

    public function test_troca_da_propria_senha_nao_aceita_papel(): void
    {
        $resposta = $this->actingAs($this->operadorA, 'web')->putJson('/api/v1/auth/senha', [
            'senha_atual' => self::SENHA, 'password' => self::NOVA, 'password_confirmation' => self::NOVA, 'papel' => 'admin',
        ]);

        $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $this->assertSame('operador', $this->operadorA->fresh()->papel);
    }
}
