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
 * (PUT /api/v1/auth/senha). Regras de papel do CLAUDE.md §8.
 *
 * Etapa 24:
 * - o admin NÃO escolhe a senha de outra pessoa: o Laravel gera uma senha temporária, devolvida uma
 *   vez (200 + senha_temporaria), e o alvo volta a ficar com senha_definida_em NULL (troca obrigatória);
 * - o superadmin não redefine a senha de NINGUÉM (403). Antes, redefinia admin e operador de qualquer
 *   organização;
 * - as sessões antigas do alvo caem: o AuthenticateSession do Sanctum (config/sanctum.php,
 *   middleware.authenticate_session) guarda o hash da senha na sessão e encerra a que não confere.
 *   Provado abaixo com cookie de sessão real, não presumido.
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

        return $this->outroNavegador()->actingAs($ator, 'web')->putJson("/api/v1/usuarios/{$id}/senha", $corpo);
    }

    private function assertSenha(Usuario $usuario, string $senha): void
    {
        $this->assertTrue(Hash::check($senha, $usuario->fresh()->password), "A senha de {$usuario->email} deveria ser {$senha}.");
    }

    // ---- quem pode redefinir a senha de quem ------------------------------------------------------

    public function test_admin_redefine_a_senha_de_operador_e_de_outro_admin_da_propria_organizacao(): void
    {
        $outroAdminA = $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid');

        foreach ([$this->operadorA, $outroAdminA] as $alvo) {
            $resposta = $this->redefinir($this->adminA, $alvo)->assertOk()
                ->assertJsonPath('usuario.id', $alvo->id)
                ->assertJsonPath('usuario.precisa_trocar_senha', true);
            $this->assertStringContainsString('no-store', $resposta->headers->get('Cache-Control'));

            $temporaria = $resposta->json('senha_temporaria');
            $this->assertSenha($alvo, $temporaria);
            $this->assertFalse(Hash::check(self::SENHA, $alvo->fresh()->password), 'a senha antiga devia deixar de valer');
            $this->assertNull($alvo->fresh()->senha_definida_em, 'a redefinição devolve a conta ao primeiro acesso');
        }
    }

    public function test_cada_redefinicao_gera_uma_senha_nova(): void
    {
        $primeira = $this->redefinir($this->adminA, $this->operadorA)->json('senha_temporaria');
        $segunda = $this->redefinir($this->adminA, $this->operadorA)->json('senha_temporaria');

        $this->assertNotSame($primeira, $segunda);
        $this->assertSenha($this->operadorA, $segunda);
        $this->assertFalse(Hash::check($primeira, $this->operadorA->fresh()->password));
    }

    /** Etapa 24: o admin não escolhe a senha de terceiros (nem forte, nem fraca). */
    public function test_admin_nao_escolhe_a_senha_do_outro(): void
    {
        foreach ([
            ['password' => self::NOVA, 'password_confirmation' => self::NOVA],
            ['password' => '123'],
            ['password_confirmation' => self::NOVA],
        ] as $corpo) {
            $this->assertErroApi($this->redefinir($this->adminA, $this->operadorA, $corpo), 422, 'validacao_falhou');
        }
        $this->assertSenha($this->operadorA, self::SENHA);
        $this->assertNotNull($this->operadorA->fresh()->senha_definida_em);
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

    /** Etapa 24 (invertido): antes, o superadmin redefinia admin e operador de qualquer organização. */
    public function test_superadmin_nao_redefine_a_senha_de_ninguem(): void
    {
        $outroSuper = $this->criarUsuario('superadmin', null, 'super2@teste.invalid');

        foreach ([$this->adminB, $this->operadorA, $outroSuper, 999999] as $alvo) {
            $resposta = $this->redefinir($this->superadmin, $alvo);
            $this->assertErroApiSemDetalhes($resposta, 403, 'acesso_negado');
            $resposta->assertJsonMissingPath('senha_temporaria');
        }

        $this->assertSenha($this->adminB, self::SENHA);
        $this->assertSenha($this->operadorA, self::SENHA);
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

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->putJson("/api/v1/usuarios/{$this->operadorA->id}/senha"), 401, 'nao_autenticado');
    }

    // ---- efeito nas sessões abertas -----------------------------------------------------------------

    public function test_redefinicao_encerra_as_sessoes_abertas_do_alvo(): void
    {
        $sessaoDoOperador = $this->login('operador-a@teste.invalid');
        $this->novaRequisicao()->usarCookieDeSessaoDe($sessaoDoOperador)->daSpa()->getJson('/api/v1/lixeiras')->assertOk();

        $temporaria = $this->redefinir($this->adminA, $this->operadorA)->assertOk()->json('senha_temporaria');

        // A sessão antiga não acessa NADA, nem /auth/me (não vira "sessão pendente": cai).
        foreach (['/api/v1/auth/me', '/api/v1/lixeiras'] as $rota) {
            $this->assertErroApiSemDetalhes(
                $this->outroNavegador()->usarCookieDeSessaoDe($sessaoDoOperador)->daSpa()->getJson($rota),
                401, 'nao_autenticado'
            );
        }

        // O login seguinte, com a senha temporária, entra no primeiro acesso.
        $this->outroNavegador();
        $this->login('operador-a@teste.invalid', $temporaria)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);
        $this->outroNavegador();
        $this->assertErroApiSemDetalhes($this->login('operador-a@teste.invalid'), 401, 'credenciais_invalidas');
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

        $this->redefinir($this->adminA, $this->operadorA)->assertOk();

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
        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me')->assertOk()
            ->assertJsonPath('usuario.precisa_trocar_senha', false);
    }

    /** A troca encerra as OUTRAS sessões do mesmo usuário (outro navegador). */
    public function test_troca_da_propria_senha_encerra_as_outras_sessoes(): void
    {
        $outroNavegador = $this->login('operador-a@teste.invalid');
        $this->outroNavegador();
        $esteNavegador = $this->login('operador-a@teste.invalid');

        $this->novaRequisicao()->usarCookieDeSessaoDe($esteNavegador)->daSpa()->putJson('/api/v1/auth/senha', [
            'senha_atual' => self::SENHA, 'password' => self::NOVA, 'password_confirmation' => self::NOVA,
        ])->assertNoContent();

        $this->assertErroApiSemDetalhes(
            $this->outroNavegador()->usarCookieDeSessaoDe($outroNavegador)->daSpa()->getJson('/api/v1/auth/me'),
            401, 'nao_autenticado'
        );
        $this->outroNavegador()->usarCookieDeSessaoDe($esteNavegador)->daSpa()->getJson('/api/v1/auth/me')->assertOk();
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
