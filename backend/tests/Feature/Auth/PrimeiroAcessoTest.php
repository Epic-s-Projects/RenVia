<?php

namespace Tests\Feature\Auth;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Primeiro acesso (Etapa 24): conta criada (ou senha redefinida) por OUTRA pessoa nasce com
 * senha_definida_em NULL. Até o titular definir a própria senha, o backend só libera /auth/me,
 * /auth/senha, /auth/primeiro-acesso e /auth/logout; o resto é 403 senha_pendente. Aqui a troca é
 * feita por PUT /auth/senha, com a temporária como senha atual; o PUT /auth/primeiro-acesso (Etapa 27,
 * sem redigitá-la) está em PrimeiroAcessoSemTemporariaTest.
 *
 * Tudo com login de verdade e cookie de sessão enviado ao servidor (usarCookieDeSessaoDe), como o
 * navegador faz, e contas criadas PELA API (como nascem de verdade).
 */
class PrimeiroAcessoTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private const PESSOAL = 'minha-senha-pessoal-1';

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    /** O admin A cadastra um operador pela API; devolve a senha temporária. */
    private function cadastrarOperador(string $email = 'novo@teste.invalid'): string
    {
        return $this->outroNavegador()->actingAs($this->adminA, 'web')
            ->postJson('/api/v1/usuarios', ['name' => 'Operador Novo', 'email' => $email, 'papel' => 'operador'])
            ->assertCreated()->json('senha_temporaria');
    }

    private function naSessao(TestResponse $login): static
    {
        return $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa();
    }

    private function definirSenha(TestResponse $login, string $atual, string $nova = self::PESSOAL): TestResponse
    {
        return $this->naSessao($login)->putJson('/api/v1/auth/senha', [
            'senha_atual' => $atual, 'password' => $nova, 'password_confirmation' => $nova,
        ]);
    }

    public function test_conta_nova_entra_com_a_senha_temporaria_e_ve_a_pendencia(): void
    {
        $temporaria = $this->cadastrarOperador();
        $this->assertNull(Usuario::where('email', 'novo@teste.invalid')->value('senha_definida_em'));

        $login = $this->outroNavegador()->login('novo@teste.invalid', $temporaria)->assertOk()
            ->assertJsonPath('usuario.precisa_trocar_senha', true);

        $this->naSessao($login)->getJson('/api/v1/auth/me')->assertOk()
            ->assertJsonPath('usuario.email', 'novo@teste.invalid')
            ->assertJsonPath('usuario.papel', 'operador')
            ->assertJsonPath('usuario.precisa_trocar_senha', true)
            ->assertJsonPath('usuario.organizacao.id', $this->orgA->id);
    }

    /** O bloqueio é do BACKEND: toda rota protegida de usuário, fora as quatro do primeiro acesso. */
    public function test_rotas_protegidas_ficam_bloqueadas_ate_a_troca(): void
    {
        $login = $this->outroNavegador()->login('novo@teste.invalid', $this->cadastrarOperador())->assertOk();

        foreach ([
            ['GET', '/api/v1/lixeiras'],
            ['GET', "/api/v1/lixeiras/{$this->lixeiraA->id}"],
            ['GET', '/api/v1/alertas'],
            ['GET', '/api/v1/dispositivos'],
            ['POST', "/api/v1/lixeiras/{$this->lixeiraA->id}/coletas"],
            ['GET', '/api/v1/usuarios'],
            ['GET', '/api/v1/organizacoes'],
        ] as [$metodo, $caminho]) {
            $this->assertErroApiSemDetalhes($this->naSessao($login)->json($metodo, $caminho), 403, 'senha_pendente');
        }
    }

    /** Todas as rotas de usuário, sem lista mantida à mão: qualquer uma fora de $livres (rotas da própria sessão, login e health) recusa. */
    public function test_nenhuma_rota_de_usuario_alem_das_tres_atende_a_conta_pendente(): void
    {
        $this->cadastrarOperador();
        $pendente = Usuario::where('email', 'novo@teste.invalid')->sole();

        $livres = ['POST api/v1/auth/logout', 'GET api/v1/auth/me', 'PUT api/v1/auth/senha', 'PUT api/v1/auth/primeiro-acesso', 'POST api/v1/auth/login', 'GET api/v1/health'];
        $verificadas = 0;

        foreach (Route::getRoutes()->getRoutes() as $rota) {
            $metodo = collect($rota->methods())->reject(fn ($m) => $m === 'HEAD')->first();
            if (! str_starts_with($rota->uri(), 'api/v1/') || in_array('dispositivo', $rota->gatherMiddleware(), true) || in_array("{$metodo} {$rota->uri()}", $livres, true)) {
                continue;
            }

            $caminho = '/'.str_replace('{id}', (string) $this->lixeiraA->id, $rota->uri());
            $resposta = $this->outroNavegador()->actingAs($pendente, 'web')->json($metodo, $caminho);
            $this->assertErroApiSemDetalhes($resposta, 403, 'senha_pendente');
            $verificadas++;
        }

        // Piso do inventário atual: só garante que o laço acima não ficou vazio.
        $this->assertGreaterThanOrEqual(38, $verificadas);
    }

    public function test_senha_atual_errada_e_recusada_e_nada_muda(): void
    {
        $temporaria = $this->cadastrarOperador();
        $login = $this->outroNavegador()->login('novo@teste.invalid', $temporaria)->assertOk();

        $resposta = $this->definirSenha($login, 'nao-e-a-temporaria');

        $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $resposta->assertJsonStructure(['erro' => ['detalhes' => ['senha_atual']]]);
        $this->assertNull(Usuario::where('email', 'novo@teste.invalid')->value('senha_definida_em'));
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 403, 'senha_pendente');
    }

    public function test_senha_nova_precisa_ser_valida_e_diferente_da_temporaria(): void
    {
        $temporaria = $this->cadastrarOperador();
        $login = $this->outroNavegador()->login('novo@teste.invalid', $temporaria)->assertOk();

        $this->assertErroApi($this->definirSenha($login, $temporaria, 'curta'), 422, 'validacao_falhou');
        $this->assertErroApi($this->definirSenha($login, $temporaria, $temporaria), 422, 'validacao_falhou');
        $this->assertErroApi($this->naSessao($login)->putJson('/api/v1/auth/senha', [
            'senha_atual' => $temporaria, 'password' => self::PESSOAL, 'password_confirmation' => 'outra-coisa-1',
        ]), 422, 'validacao_falhou');

        $this->assertNull(Usuario::where('email', 'novo@teste.invalid')->value('senha_definida_em'));
    }

    public function test_definir_a_senha_conclui_o_fluxo_e_libera_o_acesso(): void
    {
        $this->travelTo('2026-11-10T12:00:00Z');
        $temporaria = $this->cadastrarOperador();
        $login = $this->outroNavegador()->login('novo@teste.invalid', $temporaria)->assertOk();

        $this->travelTo('2026-11-10T12:05:00Z');
        $this->definirSenha($login, $temporaria)->assertNoContent();

        $usuario = Usuario::where('email', 'novo@teste.invalid')->sole();
        $this->assertSame('2026-11-10T12:05:00Z', $usuario->senha_definida_em->utc()->format('Y-m-d\TH:i:s\Z'));
        $this->assertTrue(Hash::check(self::PESSOAL, $usuario->password));

        // A MESMA sessão segue, agora liberada.
        $this->naSessao($login)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false);
        $this->naSessao($login)->getJson('/api/v1/lixeiras')->assertOk()->assertJsonPath('lixeiras.0.codigo', 'REN-001');
    }

    public function test_novo_login_usa_a_senha_pessoal_e_a_temporaria_deixa_de_valer(): void
    {
        $temporaria = $this->cadastrarOperador();
        $login = $this->outroNavegador()->login('novo@teste.invalid', $temporaria)->assertOk();
        $this->definirSenha($login, $temporaria)->assertNoContent();

        $this->naSessao($login)->postJson('/api/v1/auth/logout')->assertNoContent();

        $this->assertErroApiSemDetalhes($this->outroNavegador()->login('novo@teste.invalid', $temporaria), 401, 'credenciais_invalidas');
        $this->outroNavegador()->login('novo@teste.invalid', self::PESSOAL)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false);
    }

    public function test_logout_funciona_com_a_senha_pendente(): void
    {
        $login = $this->outroNavegador()->login('novo@teste.invalid', $this->cadastrarOperador())->assertOk();

        $this->naSessao($login)->postJson('/api/v1/auth/logout')->assertNoContent();
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/auth/me'), 401, 'nao_autenticado');
    }

    public function test_troca_voluntaria_posterior_nao_reativa_o_bloqueio(): void
    {
        $temporaria = $this->cadastrarOperador();
        $login = $this->outroNavegador()->login('novo@teste.invalid', $temporaria)->assertOk();
        $this->definirSenha($login, $temporaria)->assertNoContent();
        $primeira = Usuario::where('email', 'novo@teste.invalid')->value('senha_definida_em');

        // (Dentro da vida útil da sessão, 120 min: o objetivo é só um instante posterior.)
        $this->travel(10)->minutes();
        $this->definirSenha($login, self::PESSOAL, 'outra-senha-pessoal-2')->assertNoContent();

        $depois = Usuario::where('email', 'novo@teste.invalid')->sole();
        $this->assertNotNull($depois->senha_definida_em);
        $this->assertTrue($depois->senha_definida_em->greaterThan($primeira));
        $this->naSessao($login)->getJson('/api/v1/lixeiras')->assertOk();
    }

    /** Redefinição administrativa: a conta volta ao primeiro acesso, com a nova temporária. */
    public function test_redefinicao_administrativa_exige_nova_troca(): void
    {
        $temporaria = $this->outroNavegador()->actingAs($this->adminA, 'web')
            ->putJson("/api/v1/usuarios/{$this->operadorA->id}/senha")->assertOk()->json('senha_temporaria');
        $this->assertNull($this->operadorA->fresh()->senha_definida_em);

        $login = $this->outroNavegador()->login('operador-a@teste.invalid', $temporaria)->assertOk()
            ->assertJsonPath('usuario.precisa_trocar_senha', true);
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 403, 'senha_pendente');

        $this->definirSenha($login, $temporaria)->assertNoContent();
        $this->naSessao($login)->getJson('/api/v1/lixeiras')->assertOk();
    }

    /** Admin pendente também não administra nada antes de definir a própria senha. */
    public function test_admin_pendente_nao_cria_usuarios_antes_da_troca(): void
    {
        $temporaria = $this->outroNavegador()->actingAs($this->adminA, 'web')
            ->postJson('/api/v1/usuarios', ['name' => 'Admin Novo', 'email' => 'admin-novo@teste.invalid', 'papel' => 'admin'])
            ->assertCreated()->json('senha_temporaria');
        $login = $this->outroNavegador()->login('admin-novo@teste.invalid', $temporaria)->assertOk();

        $this->assertErroApiSemDetalhes(
            $this->naSessao($login)->postJson('/api/v1/usuarios', ['name' => 'X', 'email' => 'x@teste.invalid', 'papel' => 'operador']),
            403, 'senha_pendente'
        );
        $this->assertSame(0, Usuario::where('email', 'x@teste.invalid')->count());
    }

    /** Um 401 continua 401 (sem sessão), e um desativado continua perdendo a sessão: a ordem dos middlewares. */
    public function test_ordem_dos_middlewares_preserva_401(): void
    {
        $this->assertErroApiSemDetalhes($this->outroNavegador()->daSpa()->getJson('/api/v1/lixeiras'), 401, 'nao_autenticado');

        $login = $this->outroNavegador()->login('novo@teste.invalid', $this->cadastrarOperador())->assertOk();
        Usuario::where('email', 'novo@teste.invalid')->update(['ativo' => false]);
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 401, 'nao_autenticado');
    }

    /** As contas do cenário (como as anteriores à Etapa 24 e as dos seeders) não ficam pendentes. */
    public function test_contas_com_senha_ja_definida_nao_sao_bloqueadas(): void
    {
        foreach (['admin-a@teste.invalid', 'operador-b@teste.invalid'] as $email) {
            $login = $this->outroNavegador()->login($email)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false);
            $this->naSessao($login)->getJson('/api/v1/lixeiras')->assertOk();
        }
    }
}
