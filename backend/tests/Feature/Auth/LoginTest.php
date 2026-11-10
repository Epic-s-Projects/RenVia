<?php

namespace Tests\Feature\Auth;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Login, logout e /auth/me (Sanctum em modo SPA, Etapa 18; docs/api/contrato-usuarios.md).
 *
 * Limite conhecido: o PHPUnit desliga a verificação de CSRF (PreventRequestForgery::runningUnitTests),
 * então o 419 é conferido no teste manual de fumaça, não aqui (CLAUDE.md §9).
 */
class LoginTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    public function test_login_valido_devolve_o_usuario_e_autentica(): void
    {
        $resposta = $this->login('admin-a@teste.invalid');

        $resposta->assertOk()->assertExactJson(['usuario' => [
            'id' => $this->adminA->id,
            'name' => $this->adminA->name,
            'email' => 'admin-a@teste.invalid',
            'papel' => 'admin',
            // Etapa 24: false para conta com senha já definida (o primeiro acesso está em PrimeiroAcessoTest).
            'precisa_trocar_senha' => false,
            'organizacao' => ['id' => $this->orgA->id, 'nome' => $this->orgA->nome],
        ]]);
        $this->assertAuthenticatedAs($this->adminA, 'web');
        $this->assertStringNotContainsString('password', $resposta->getContent());
    }

    public function test_superadmin_tem_organizacao_null(): void
    {
        $this->login('super@teste.invalid')
            ->assertOk()
            ->assertJsonPath('usuario.papel', 'superadmin')
            ->assertJsonPath('usuario.organizacao', null);
    }

    public function test_todas_as_falhas_de_login_tem_a_mesma_resposta(): void
    {
        $this->criarUsuario('operador', $this->orgA, 'inativo@teste.invalid', ativo: false);
        $this->criarUsuario('operador', $this->orgB, 'org-inativa@teste.invalid');
        $this->orgB->forceFill(['ativo' => false])->save();

        $tentativas = [
            'senha errada' => ['admin-a@teste.invalid', 'senha-errada-123'],
            'e-mail inexistente' => ['ninguem@teste.invalid', self::SENHA],
            'usuário inativo' => ['inativo@teste.invalid', self::SENHA],
            'organização inativa' => ['org-inativa@teste.invalid', self::SENHA],
        ];

        $corpos = [];
        foreach ($tentativas as $caso => [$email, $senha]) {
            $resposta = $this->login($email, $senha);
            $this->assertErroApiSemDetalhes($resposta, 401, 'credenciais_invalidas');
            $corpos[$caso] = $resposta->getContent();
        }

        $this->assertCount(1, array_unique($corpos), 'As respostas de falha não podem revelar a causa.');
        $this->assertGuest('web');
    }

    public function test_login_valida_o_formato_do_corpo(): void
    {
        $resposta = $this->daSpa()->postJson('/api/v1/auth/login', ['password' => self::SENHA]);

        $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $resposta->assertJsonStructure(['erro' => ['detalhes' => ['email']]]);
    }

    /** Sem origem stateful o Sanctum não inicia sessão: o login seria um 200 sem cookie nenhum. */
    public function test_login_fora_da_origem_do_frontend_e_recusado_com_aviso(): void
    {
        $semOrigem = $this->postJson('/api/v1/auth/login', ['email' => 'admin-a@teste.invalid', 'password' => self::SENHA]);
        $this->assertErroApiSemDetalhes($semOrigem, 403, 'acesso_negado');

        // A armadilha localhost × 127.0.0.1: 127.0.0.1:5173 NÃO está em SANCTUM_STATEFUL_DOMAINS.
        $outroHost = $this->withHeaders(['Origin' => 'http://127.0.0.1:5173'])
            ->postJson('/api/v1/auth/login', ['email' => 'admin-a@teste.invalid', 'password' => self::SENHA]);
        $this->assertErroApiSemDetalhes($outroHost, 403, 'acesso_negado');
        $this->assertStringContainsString('127.0.0.1', $outroHost->json('erro.mensagem'));

        $this->assertGuest('web');
    }

    public function test_sexta_tentativa_no_mesmo_minuto_da_429(): void
    {
        for ($i = 1; $i <= 5; $i++) {
            $this->login('admin-a@teste.invalid', 'senha-errada-123')->assertStatus(401);
        }

        $resposta = $this->login('admin-a@teste.invalid', 'senha-errada-123');

        $this->assertErroApiSemDetalhes($resposta, 429, 'limite_excedido');
        $resposta->assertHeader('Retry-After');
    }

    public function test_login_troca_a_identificacao_da_sessao(): void
    {
        // Sessão anônima criada pelo /sanctum/csrf-cookie, como o React faz antes do login.
        $anonima = $this->daSpa()->get('/sanctum/csrf-cookie');
        $anonima->assertNoContent();
        $idAnonimo = $anonima->getCookie(config('session.cookie'))->getValue();

        $logado = $this->usarCookieDeSessaoDe($anonima)->login('admin-a@teste.invalid');

        $logado->assertOk();
        $this->assertNotSame($idAnonimo, $logado->getCookie(config('session.cookie'))->getValue());
    }

    public function test_a_sessao_vale_nas_requisicoes_seguintes_e_o_logout_a_encerra(): void
    {
        $login = $this->login('operador-a@teste.invalid');
        $login->assertOk();

        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('usuario.email', 'operador-a@teste.invalid');

        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()
            ->postJson('/api/v1/auth/logout')
            ->assertNoContent();

        // O mesmo cookie de antes do logout não vale mais.
        $depois = $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me');
        $this->assertErroApiSemDetalhes($depois, 401, 'nao_autenticado');
    }

    public function test_me_sem_sessao_responde_401(): void
    {
        $resposta = $this->daSpa()->getJson('/api/v1/auth/me');

        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');
        $this->assertSame('Sessão ausente ou expirada. Faça login.', $resposta->json('erro.mensagem'));
    }

    /** O padrão do Laravel redirecionaria para route('login'), que não existe: seria 500. */
    public function test_me_sem_accept_json_responde_401_e_nao_500(): void
    {
        $resposta = $this->get('/api/v1/auth/me');

        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');
    }

    /** Sem desligar a busca de token, o Sanctum consultaria personal_access_tokens (inexistente): 500. */
    public function test_token_bearer_do_dispositivo_numa_rota_de_usuario_responde_401_e_nao_500(): void
    {
        $resposta = $this->withHeader('Authorization', 'Bearer 1.segredoDeTesteFicticio_0123456789abcdefghij')
            ->getJson('/api/v1/auth/me');

        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');

        $comBarra = $this->withHeader('Authorization', 'Bearer 1|qualquercoisa')->getJson('/api/v1/auth/me');
        $this->assertErroApiSemDetalhes($comBarra, 401, 'nao_autenticado');
    }

    public function test_usuario_desativado_durante_a_sessao_perde_o_acesso_na_proxima_requisicao(): void
    {
        // Sessão real (login + cookie), não actingAs: prova que a cada requisição o usuário é relido
        // do banco a partir da sessão, e não aproveitado de um objeto em memória.
        $login = $this->login('operador-a@teste.invalid');
        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me')->assertOk();

        // Desativado direto no banco, sem tocar em nenhum objeto do teste.
        Usuario::whereKey($this->operadorA->id)->update(['ativo' => false]);

        $resposta = $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me');
        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');

        // A sessão foi encerrada: reativar o usuário não ressuscita o cookie antigo.
        Usuario::whereKey($this->operadorA->id)->update(['ativo' => true]);
        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me'), 401, 'nao_autenticado'
        );
    }

    public function test_organizacao_desativada_durante_a_sessao_tira_o_acesso_dos_usuarios_dela(): void
    {
        $this->orgA->forceFill(['ativo' => false])->save();

        $this->assertErroApiSemDetalhes(
            $this->actingAs($this->adminA->fresh(), 'web')->getJson('/api/v1/auth/me'), 401, 'nao_autenticado'
        );
        // O superadmin não pertence a organização: continua com acesso. novaRequisicao(): sem ela o
        // guard "sanctum" reaproveitaria o admin da requisição anterior (artefato do PHPUnit).
        $this->novaRequisicao()->actingAs($this->superadmin, 'web')->getJson('/api/v1/auth/me')->assertOk();
    }
}
