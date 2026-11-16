<?php

namespace Tests\Feature\Auth;

use App\Models\Organizacao;
use App\Models\Usuario;
use App\Services\GestaoDeUsuarios;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Primeiro acesso SEM redigitar a senha temporária (Etapa 27): PUT /api/v1/auth/primeiro-acesso.
 *
 * A temporária é conferida UMA vez, no login (que cria a sessão). Aqui o corpo traz só a senha nova e a
 * confirmação, e a segurança é do Laravel: usuário só pela sessão, só conta ainda pendente (409 depois),
 * sem sessão 401, e o resto da API continua 403 senha_pendente até concluir.
 *
 * Tudo com login de verdade e o cookie de sessão enviado ao servidor, como o navegador faz. (O CSRF real,
 * que o PHPUnit desliga, é conferido por scripts/fumaca/fumaca_sanctum.sh.)
 */
class PrimeiroAcessoSemTemporariaTest extends TestCase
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

    /** Admin A cadastra pela API (como nasce de verdade): devolve [email, senha temporária]. */
    private function cadastrar(string $papel, string $email): array
    {
        $temporaria = $this->outroNavegador()->actingAs($this->adminA, 'web')
            ->postJson('/api/v1/usuarios', ['name' => ucfirst($papel).' Novo', 'email' => $email, 'papel' => $papel])
            ->assertCreated()->json('senha_temporaria');

        return [$email, $temporaria];
    }

    private function naSessao(TestResponse $login): static
    {
        return $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa();
    }

    private function concluir(TestResponse $login, array $corpo = []): TestResponse
    {
        return $this->naSessao($login)->putJson('/api/v1/auth/primeiro-acesso', $corpo + [
            'password' => self::PESSOAL, 'password_confirmation' => self::PESSOAL,
        ]);
    }

    private function pendente(string $email): bool
    {
        return Usuario::where('email', $email)->sole()->senha_definida_em === null;
    }

    // ---- o caminho feliz, em cada papel -------------------------------------------------------------

    /** @return array<string, array{0: string}> */
    public static function papeis(): array
    {
        return ['operador' => ['operador'], 'admin' => ['admin']];
    }

    #[DataProvider('papeis')]
    public function test_conta_nova_define_a_senha_so_com_nova_e_confirmacao(string $papel): void
    {
        $this->travelTo('2026-11-10T12:00:00Z');
        [$email, $temporaria] = $this->cadastrar($papel, "novo-{$papel}@teste.invalid");
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);

        $this->travelTo('2026-11-10T12:05:00Z');
        $this->concluir($login)->assertNoContent();

        $usuario = Usuario::where('email', $email)->sole();
        $this->assertSame('2026-11-10T12:05:00Z', $usuario->senha_definida_em->utc()->format('Y-m-d\TH:i:s\Z'));
        $this->assertTrue(Hash::check(self::PESSOAL, $usuario->password));
        $this->assertFalse(Hash::check($temporaria, $usuario->password));

        // A MESMA sessão segue, agora liberada, conforme o papel.
        $this->naSessao($login)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false)->assertJsonPath('usuario.papel', $papel);
        $this->naSessao($login)->getJson('/api/v1/lixeiras')->assertOk()->assertJsonPath('lixeiras.0.codigo', 'REN-001');
    }

    public function test_superadmin_pendente_tambem_conclui_e_entra_no_cadastro_institucional(): void
    {
        $this->criarUsuarioPendente('superadmin', null, 'super-novo@teste.invalid');
        $login = $this->outroNavegador()->login('super-novo@teste.invalid', self::SENHA)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/organizacoes'), 403, 'senha_pendente');

        $this->concluir($login)->assertNoContent();

        $this->naSessao($login)->getJson('/api/v1/organizacoes')->assertOk();
        // O superadmin continua institucional: sem acesso operacional (Etapa 24).
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 403, 'acesso_negado');
    }

    public function test_a_senha_temporaria_deixa_de_funcionar_depois(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $this->concluir($login)->assertNoContent();
        $this->naSessao($login)->postJson('/api/v1/auth/logout')->assertNoContent();

        $this->assertErroApiSemDetalhes($this->outroNavegador()->login($email, $temporaria), 401, 'credenciais_invalidas');
        $this->outroNavegador()->login($email, self::PESSOAL)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false);
    }

    // ---- redefinição administrativa ------------------------------------------------------------------

    public function test_depois_da_redefinicao_administrativa_o_primeiro_acesso_volta_a_valer(): void
    {
        // Operador A já configurado (senha do cenário): o endpoint NÃO o atende.
        $antigo = $this->outroNavegador()->login('operador-a@teste.invalid')->assertOk();
        $this->assertErroApiSemDetalhes($this->concluir($antigo), 409, 'primeiro_acesso_concluido');

        $temporaria = $this->outroNavegador()->actingAs($this->adminA, 'web')
            ->putJson("/api/v1/usuarios/{$this->operadorA->id}/senha")->assertOk()->json('senha_temporaria');
        $this->assertTrue($this->pendente('operador-a@teste.invalid'));

        // A senha antiga morreu; a nova temporária leva ao primeiro acesso, concluído sem redigitá-la.
        $this->assertErroApiSemDetalhes($this->outroNavegador()->login('operador-a@teste.invalid'), 401, 'credenciais_invalidas');
        $login = $this->outroNavegador()->login('operador-a@teste.invalid', $temporaria)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 403, 'senha_pendente');

        $this->concluir($login)->assertNoContent();
        $this->assertFalse($this->pendente('operador-a@teste.invalid'));
        $this->naSessao($login)->getJson('/api/v1/lixeiras')->assertOk();
        $this->assertErroApiSemDetalhes($this->outroNavegador()->login('operador-a@teste.invalid', $temporaria), 401, 'credenciais_invalidas');
    }

    // ---- validação: nada muda quando a nova senha é recusada -----------------------------------------

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function corposInvalidos(): array
    {
        return [
            'confirmação diferente' => [['password' => self::PESSOAL, 'password_confirmation' => 'outra-coisa-1'], 'password'],
            'sem confirmação' => [['password' => self::PESSOAL, 'password_confirmation' => null], 'password'],
            'muito curta' => [['password' => 'curta', 'password_confirmation' => 'curta'], 'password'],
            'vazia' => [['password' => '', 'password_confirmation' => ''], 'password'],
            'longa demais' => [['password' => str_repeat('a', 256), 'password_confirmation' => str_repeat('a', 256)], 'password'],
            'não é texto' => [['password' => ['x'], 'password_confirmation' => ['x']], 'password'],
            'senha_atual enviada (contrato errado)' => [['senha_atual' => 'qualquer'], 'senha_atual'],
            'papel' => [['papel' => 'admin'], 'papel'],
            'organizacao_id' => [['organizacao_id' => 2], 'organizacao_id'],
            'senha_definida_em' => [['senha_definida_em' => '2026-01-01T00:00:00Z'], 'senha_definida_em'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_da_422_e_a_conta_continua_pendente_e_bloqueada(array $corpo, string $campo): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $hash = Usuario::where('email', $email)->value('password');

        $resposta = $this->assertErroApi($this->concluir($login, $corpo), 422, 'validacao_falhou');

        $this->assertObjectHasProperty($campo, $resposta->erro->detalhes);
        $this->assertTrue($this->pendente($email));
        $this->assertSame($hash, Usuario::where('email', $email)->value('password'));
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 403, 'senha_pendente');
    }

    public function test_a_nova_senha_nao_pode_ser_a_temporaria(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();

        $resposta = $this->assertErroApi($this->concluir($login, ['password' => $temporaria, 'password_confirmation' => $temporaria]), 422, 'validacao_falhou');

        $this->assertStringContainsString('diferente', $resposta->erro->detalhes->password[0]);
        $this->assertTrue($this->pendente($email));
        // Ainda dá para concluir com uma senha de verdade, na mesma sessão.
        $this->concluir($login)->assertNoContent();
    }

    // ---- sessão: sem sessão, outra sessão, corpo que tenta apontar outra conta ------------------------

    public function test_sem_sessao_e_401_e_nada_muda(): void
    {
        [$email] = $this->cadastrar('operador', 'novo@teste.invalid');
        $hash = Usuario::where('email', $email)->value('password');

        // Sem cookie nenhum; e também com um corpo que "aponta" a conta.
        $corpo = ['password' => self::PESSOAL, 'password_confirmation' => self::PESSOAL, 'email' => $email, 'id' => Usuario::where('email', $email)->value('id')];
        $this->assertErroApiSemDetalhes($this->outroNavegador()->daSpa()->putJson('/api/v1/auth/primeiro-acesso', $corpo), 401, 'nao_autenticado');

        $this->assertTrue($this->pendente($email));
        $this->assertSame($hash, Usuario::where('email', $email)->value('password'));
    }

    public function test_a_conta_vem_so_da_sessao_nunca_do_corpo(): void
    {
        [$emailA, $temporariaA] = $this->cadastrar('operador', 'pendente-a@teste.invalid');
        [$emailB] = $this->cadastrar('operador', 'pendente-b@teste.invalid');
        $idB = Usuario::where('email', $emailB)->value('id');
        $hashB = Usuario::where('email', $emailB)->value('password');

        $loginA = $this->outroNavegador()->login($emailA, $temporariaA)->assertOk();
        // A sessão de A tenta "apontar" para B de todas as formas possíveis.
        $this->concluir($loginA, ['id' => $idB, 'usuario_id' => $idB, 'user_id' => $idB, 'email' => $emailB])->assertNoContent();

        $this->assertFalse($this->pendente($emailA));
        $this->assertTrue($this->pendente($emailB), 'a conta B não pode ser tocada pela sessão de A');
        $this->assertSame($hashB, Usuario::where('email', $emailB)->value('password'));
    }

    public function test_sessao_de_conta_ja_configurada_nao_mexe_na_senha_de_ninguem(): void
    {
        [$emailB] = $this->cadastrar('operador', 'pendente-b@teste.invalid');
        $hashB = Usuario::where('email', $emailB)->value('password');
        $idB = Usuario::where('email', $emailB)->value('id');

        // Admin A (configurado) tenta definir a senha pelo endpoint, apontando para B.
        $login = $this->outroNavegador()->login('admin-a@teste.invalid')->assertOk();
        $resposta = $this->concluir($login, ['id' => $idB, 'email' => $emailB]);

        $this->assertErroApiSemDetalhes($resposta, 409, 'primeiro_acesso_concluido');
        $this->assertTrue($this->pendente($emailB));
        $this->assertSame($hashB, Usuario::where('email', $emailB)->value('password'));
        $this->assertTrue(Hash::check(self::SENHA, $this->adminA->fresh()->password));
    }

    // ---- conta já configurada: o endpoint não serve de segunda via de troca ---------------------------

    /** @return array<string, array{0: string}> */
    public static function contasConfiguradas(): array
    {
        return [
            'admin' => ['admin-a@teste.invalid'],
            'operador' => ['operador-b@teste.invalid'],
            'superadmin' => ['super@teste.invalid'],
        ];
    }

    #[DataProvider('contasConfiguradas')]
    public function test_conta_ja_configurada_recebe_409_com_corpo_valido_ou_invalido(string $email): void
    {
        $login = $this->outroNavegador()->login($email)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false);
        $usuario = Usuario::where('email', $email)->sole();
        $hash = $usuario->password;
        $definida = $usuario->senha_definida_em;

        // 409 vem ANTES da validação: nem um corpo inválido revela algo, nem um válido troca a senha.
        foreach ([[], ['password' => self::PESSOAL, 'password_confirmation' => self::PESSOAL], ['password' => 'x']] as $corpo) {
            $this->assertErroApiSemDetalhes($this->naSessao($login)->putJson('/api/v1/auth/primeiro-acesso', $corpo), 409, 'primeiro_acesso_concluido');
        }

        $depois = Usuario::where('email', $email)->sole();
        $this->assertSame($hash, $depois->password);
        $this->assertTrue($definida->equalTo($depois->senha_definida_em));
        $this->outroNavegador()->login($email)->assertOk(); // a senha de antes continua valendo
    }

    public function test_depois_de_concluir_a_operacao_nao_pode_ser_repetida(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $this->concluir($login)->assertNoContent();
        $hash = Usuario::where('email', $email)->value('password');
        $definida = Usuario::where('email', $email)->value('senha_definida_em');

        $this->assertErroApiSemDetalhes($this->concluir($login, ['password' => 'outra-senha-pessoal-2', 'password_confirmation' => 'outra-senha-pessoal-2']), 409, 'primeiro_acesso_concluido');

        $this->assertSame($hash, Usuario::where('email', $email)->value('password'));
        $this->assertTrue($definida->equalTo(Usuario::where('email', $email)->value('senha_definida_em')));
        $this->outroNavegador()->login($email, self::PESSOAL)->assertOk();
    }

    /** Duas abas da mesma conta: a verificação "ainda pendente" é refeita no banco, com a linha travada. */
    public function test_o_service_conclui_uma_unica_vez_mesmo_com_o_objeto_desatualizado(): void
    {
        [$email] = $this->cadastrar('operador', 'novo@teste.invalid');
        $duasAbas = Usuario::where('email', $email)->sole();
        $outraAba = Usuario::where('email', $email)->sole(); // ambos ainda veem senha_definida_em = NULL
        $gestao = app(GestaoDeUsuarios::class);

        $this->assertTrue($gestao->concluirPrimeiroAcesso($duasAbas, 'primeira-senha-1'));
        $this->assertFalse($gestao->concluirPrimeiroAcesso($outraAba, 'segunda-senha-2'));

        $this->assertTrue(Hash::check('primeira-senha-1', Usuario::where('email', $email)->value('password')));
    }

    // ---- logout, recarregar a página, sessões ---------------------------------------------------------

    public function test_sair_sem_definir_a_senha_permite_entrar_de_novo_com_a_mesma_temporaria(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $hash = Usuario::where('email', $email)->value('password');

        $this->naSessao($login)->postJson('/api/v1/auth/logout')->assertNoContent();

        // A sessão acabou: o endpoint dá 401 e a conta segue pendente, com a MESMA senha.
        $this->assertErroApiSemDetalhes($this->concluir($login), 401, 'nao_autenticado');
        $this->assertTrue($this->pendente($email));
        $this->assertSame($hash, Usuario::where('email', $email)->value('password'));

        $outro = $this->outroNavegador()->login($email, $temporaria)->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true);
        $this->concluir($outro)->assertNoContent();
    }

    /** "Atualizar a página": o React relê /auth/me com o mesmo cookie; a pendência vem do servidor. */
    public function test_recarregar_a_pagina_durante_o_primeiro_acesso_mantem_a_pendencia(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();

        foreach (range(1, 2) as $_) {
            $this->naSessao($login)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', true)->assertJsonPath('usuario.email', $email);
        }
        $this->assertErroApiSemDetalhes($this->naSessao($login)->getJson('/api/v1/lixeiras'), 403, 'senha_pendente');
        $this->concluir($login)->assertNoContent();
    }

    /** Falhas de validação repetidas não desligam o bloqueio nem a possibilidade de concluir depois. */
    public function test_o_resto_da_api_segue_bloqueado_ate_concluir(): void
    {
        [$email, $temporaria] = $this->cadastrar('admin', 'admin-novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $this->concluir($login, ['password' => 'curta', 'password_confirmation' => 'curta'])->assertStatus(422);

        foreach ([['GET', '/api/v1/lixeiras'], ['GET', '/api/v1/alertas'], ['GET', '/api/v1/usuarios'], ['GET', '/api/v1/dispositivos']] as [$metodo, $caminho]) {
            $this->assertErroApiSemDetalhes($this->naSessao($login)->json($metodo, $caminho), 403, 'senha_pendente');
        }
        $this->assertErroApiSemDetalhes($this->naSessao($login)->postJson('/api/v1/usuarios', ['name' => 'X', 'email' => 'x@teste.invalid', 'papel' => 'operador']), 403, 'senha_pendente');
        $this->assertSame(0, Usuario::where('email', 'x@teste.invalid')->count());

        $this->concluir($login)->assertNoContent();
        $this->naSessao($login)->getJson('/api/v1/usuarios')->assertOk();
    }

    /** As outras sessões do usuário caem ao concluir (AuthenticateSession); a atual continua. */
    public function test_concluir_encerra_as_outras_sessoes_da_conta(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $primeira = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        $segunda = $this->outroNavegador()->login($email, $temporaria)->assertOk();

        $this->concluir($primeira)->assertNoContent();

        $this->naSessao($primeira)->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('usuario.precisa_trocar_senha', false);
        $this->assertErroApiSemDetalhes($this->naSessao($segunda)->getJson('/api/v1/auth/me'), 401, 'nao_autenticado');
    }

    public function test_conta_desativada_perde_a_sessao_antes_de_concluir(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        Usuario::where('email', $email)->update(['ativo' => false]);

        $this->assertErroApiSemDetalhes($this->concluir($login), 401, 'nao_autenticado');
        $this->assertTrue($this->pendente($email));
    }

    public function test_organizacao_desativada_tambem_impede_concluir(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();
        Organizacao::whereKey($this->orgA->id)->update(['ativo' => false]);

        $this->assertErroApiSemDetalhes($this->concluir($login), 401, 'nao_autenticado');
        $this->assertTrue($this->pendente($email));
    }

    // ---- a troca normal de senha continua separada ----------------------------------------------------

    public function test_a_troca_normal_de_conta_configurada_continua_exigindo_a_senha_atual(): void
    {
        $login = $this->outroNavegador()->login('operador-b@teste.invalid')->assertOk();
        $hash = $this->operadorB->fresh()->password;
        $nova = ['password' => self::PESSOAL, 'password_confirmation' => self::PESSOAL];

        // Sem a atual, ou com a atual errada: 422 e nada muda.
        $this->assertErroApi($this->naSessao($login)->putJson('/api/v1/auth/senha', $nova), 422, 'validacao_falhou');
        $this->assertErroApi($this->naSessao($login)->putJson('/api/v1/auth/senha', $nova + ['senha_atual' => 'errada-errada']), 422, 'validacao_falhou');
        $this->assertSame($hash, $this->operadorB->fresh()->password);

        $this->naSessao($login)->putJson('/api/v1/auth/senha', $nova + ['senha_atual' => self::SENHA])->assertNoContent();
        $this->assertTrue(Hash::check(self::PESSOAL, $this->operadorB->fresh()->password));
    }

    /** Compatibilidade: a rota antiga, com a temporária como senha atual, ainda conclui o primeiro acesso. */
    public function test_a_rota_antiga_com_a_temporaria_continua_funcionando(): void
    {
        [$email, $temporaria] = $this->cadastrar('operador', 'novo@teste.invalid');
        $login = $this->outroNavegador()->login($email, $temporaria)->assertOk();

        $this->naSessao($login)->putJson('/api/v1/auth/senha', [
            'senha_atual' => $temporaria, 'password' => self::PESSOAL, 'password_confirmation' => self::PESSOAL,
        ])->assertNoContent();

        $this->assertFalse($this->pendente($email));
    }
}
