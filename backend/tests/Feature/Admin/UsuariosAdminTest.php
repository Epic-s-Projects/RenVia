<?php

namespace Tests\Feature\Admin;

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
 * Gestão de usuários (Etapa 20, CLAUDE.md §8), revista na Etapa 24:
 *
 * - SÓ o admin, na própria organização. O superadmin recebe 403 em todas as rotas de /usuarios (antes
 *   da Etapa 24 ele listava, criava, editava e desativava usuários de qualquer organização);
 * - quem cadastra NÃO escolhe a senha: o Laravel gera uma senha temporária, devolvida uma única vez,
 *   e a conta nasce com senha_definida_em NULL (primeiro acesso, tests/Feature/Auth/PrimeiroAcessoTest).
 *
 * A regra "a organização nunca fica sem admin ativo": sem o superadmin, o ator de toda mudança é um
 * admin ativo DA PRÓPRIA organização, que não pode agir sobre si mesmo. Então, em sequência, o alvo
 * nunca é o último admin ativo; a regra só é alcançada numa CORRIDA (dois admins rebaixando um ao outro
 * ao mesmo tempo, os dois passando pela Policy antes de qualquer UPDATE). O PHPUnit usa uma conexão só
 * (limitação declarada, como nas Etapas 14 e 17), então a corrida é reproduzida chamando o Service na
 * ordem em que as duas transações chegariam ao lock (SELECT ... FOR UPDATE do GestaoDeUsuarios).
 */
class UsuariosAdminTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function novo(array $campos = []): array
    {
        return array_merge([
            'name' => 'Operadora Nova',
            'email' => 'nova@teste.invalid',
            'papel' => 'operador',
        ], $campos);
    }

    private function criar(Usuario $ator, array $corpo): TestResponse
    {
        return $this->como($ator)->postJson('/api/v1/usuarios', $corpo);
    }

    private function editar(Usuario $ator, Usuario|int $alvo, array $corpo): TestResponse
    {
        $id = $alvo instanceof Usuario ? $alvo->id : $alvo;

        return $this->como($ator)->patchJson("/api/v1/usuarios/{$id}", $corpo);
    }

    private function situacao(Usuario $ator, Usuario|int $alvo, string $acao): TestResponse
    {
        $id = $alvo instanceof Usuario ? $alvo->id : $alvo;

        return $this->como($ator)->postJson("/api/v1/usuarios/{$id}/{$acao}");
    }

    // ---- criar -----------------------------------------------------------------------------------

    /** Etapa 24: a senha é GERADA pelo Laravel e devolvida uma vez; quem cadastra não a escolhe. */
    public function test_admin_cria_operador_com_senha_temporaria_gerada_e_ele_faz_login(): void
    {
        $resposta = $this->criar($this->adminA, $this->novo())->assertCreated();

        $resposta->assertJsonPath('usuario.email', 'nova@teste.invalid')
            ->assertJsonPath('usuario.papel', 'operador')
            ->assertJsonPath('usuario.ativo', true)
            ->assertJsonPath('usuario.precisa_trocar_senha', true)
            ->assertJsonPath('usuario.organizacao.id', $this->orgA->id);
        $this->assertStringContainsString('no-store', $resposta->headers->get('Cache-Control'));

        $temporaria = $resposta->json('senha_temporaria');
        $this->assertIsString($temporaria);
        $this->assertGreaterThanOrEqual(16, strlen($temporaria));
        $this->assertStringNotContainsString('password', $resposta->getContent());

        $criado = Usuario::where('email', 'nova@teste.invalid')->sole();
        $this->assertTrue(Hash::check($temporaria, $criado->password));
        $this->assertNotSame($temporaria, $criado->password);
        $this->assertNull($criado->senha_definida_em);

        $this->outroNavegador();
        $this->login('nova@teste.invalid', $temporaria)->assertOk()
            ->assertJsonPath('usuario.papel', 'operador')
            ->assertJsonPath('usuario.precisa_trocar_senha', true);
    }

    public function test_admin_cria_outro_admin_na_propria_organizacao(): void
    {
        $this->criar($this->adminA, $this->novo(['papel' => 'admin', 'email' => 'admin-novo@teste.invalid']))
            ->assertCreated()->assertJsonPath('usuario.papel', 'admin')->assertJsonPath('usuario.organizacao.id', $this->orgA->id);
    }

    public function test_cada_cadastro_gera_uma_senha_diferente(): void
    {
        $a = $this->criar($this->adminA, $this->novo(['email' => 'um@teste.invalid']))->json('senha_temporaria');
        $b = $this->criar($this->adminA, $this->novo(['email' => 'dois@teste.invalid']))->json('senha_temporaria');

        $this->assertNotSame($a, $b);
    }

    public function test_ninguem_cria_superadmin_e_admin_nao_escolhe_organizacao(): void
    {
        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->novo(['papel' => 'superadmin'])), 422, 'validacao_falhou');
        $this->assertObjectHasProperty('papel', $corpo->erro->detalhes);

        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->novo(['organizacao_id' => $this->orgB->id])), 422, 'validacao_falhou');
        $this->assertObjectHasProperty('organizacao_id', $corpo->erro->detalhes);
        $this->assertSame(0, Usuario::where('email', 'nova@teste.invalid')->count());
    }

    /**
     * Etapa 24 (invertido): antes, o superadmin criava admin em qualquer organização informando qual.
     * Agora recebe 403 em POST /usuarios com qualquer corpo; o administrador INICIAL tem rota
     * institucional própria (AdministradorInicialTest).
     */
    public function test_superadmin_nao_cria_usuario_em_nenhuma_organizacao(): void
    {
        foreach ([
            $this->novo(),
            $this->novo(['papel' => 'admin', 'organizacao_id' => $this->orgB->id]),
            $this->novo(['papel' => 'superadmin']),
        ] as $corpo) {
            $this->assertErroApiSemDetalhes($this->criar($this->superadmin, $corpo), 403, 'acesso_negado');
        }
        $this->assertSame(0, Usuario::where('email', 'nova@teste.invalid')->count());
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function corposInvalidos(): array
    {
        return [
            // Etapa 24: quem cadastra não escolhe a senha de outra pessoa.
            'senha escolhida por quem cadastra' => [['password' => 'senha-escolhida-1'], 'password'],
            'confirmação de senha' => [['password_confirmation' => 'senha-escolhida-1'], 'password_confirmation'],
            'e-mail inválido' => [['email' => 'nao-e-email'], 'email'],
            'e-mail já usado' => [['email' => 'operador-b@teste.invalid'], 'email'],
            'papel inexistente' => [['papel' => 'gerente'], 'papel'],
            'tag rfid' => [['tag_rfid_uid' => 'ABC'], 'tag_rfid_uid'],
            'ativo' => [['ativo' => false], 'ativo'],
            'senha_definida_em' => [['senha_definida_em' => '2026-11-10T00:00:00Z'], 'senha_definida_em'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_responde_422(array $campos, string $campo): void
    {
        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->novo($campos)), 422, 'validacao_falhou');

        $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        $this->assertSame(0, Usuario::where('email', 'nova@teste.invalid')->count());
    }

    // ---- operador ---------------------------------------------------------------------------------

    public function test_operador_nao_tem_nenhum_privilegio_administrativo(): void
    {
        $outro = $this->criarUsuario('operador', $this->orgA, 'operador-a2@teste.invalid');

        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->getJson('/api/v1/usuarios'), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->getJson("/api/v1/usuarios/{$outro->id}"), 403, 'acesso_negado');
        // 403 mesmo com corpo inválido: o papel é barrado antes da validação.
        $this->assertErroApiSemDetalhes($this->criar($this->operadorA, ['papel' => 'superadmin']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->editar($this->operadorA, $outro, ['name' => 'x']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->situacao($this->operadorA, $outro, 'desativar'), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->situacao($this->operadorA, 999999, 'desativar'), 403, 'acesso_negado');
        $this->assertTrue($outro->fresh()->ativo);
    }

    // ---- consultar e isolamento ------------------------------------------------------------------------

    public function test_admin_lista_so_a_propria_organizacao(): void
    {
        $this->adminA->forceFill(['tag_rfid_uid' => 'TAG-SECRETA'])->save();

        $lista = $this->como($this->adminA)->getJson('/api/v1/usuarios')->assertOk();
        $this->assertEqualsCanonicalizing(['admin-a@teste.invalid', 'operador-a@teste.invalid'], $lista->json('usuarios.*.email'));
        foreach (['TAG-SECRETA', 'tag_rfid_uid', 'password', '$2y$', 'senha_temporaria'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $lista->getContent());
        }
        $this->assertSame([false, false], $lista->json('usuarios.*.precisa_trocar_senha'));
    }

    /** Etapa 24 (invertido): antes, o superadmin listava os 5 usuários das duas organizações. */
    public function test_superadmin_nao_lista_nem_consulta_usuarios_de_nenhuma_organizacao(): void
    {
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson('/api/v1/usuarios'), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson('/api/v1/usuarios?papel=admin'), 403, 'acesso_negado');
        foreach ([$this->adminA, $this->operadorB, $this->superadmin] as $alvo) {
            $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson("/api/v1/usuarios/{$alvo->id}"), 403, 'acesso_negado');
        }
    }

    public function test_usuario_de_outra_organizacao_e_o_superadmin_sao_404_para_o_admin(): void
    {
        $outra = $this->como($this->adminA)->getJson("/api/v1/usuarios/{$this->operadorB->id}");
        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->como($this->adminA)->getJson('/api/v1/usuarios/999999')->getContent(), $outra->getContent());
        $this->assertErroApiSemDetalhes($this->como($this->adminA)->getJson("/api/v1/usuarios/{$this->superadmin->id}"), 404, 'recurso_nao_encontrado');
        $this->assertErroApiSemDetalhes($this->editar($this->adminA, $this->operadorB, ['name' => 'invadido']), 404, 'recurso_nao_encontrado');
        $this->assertErroApiSemDetalhes($this->situacao($this->adminA, $this->adminB, 'desativar'), 404, 'recurso_nao_encontrado');

        $this->assertNotSame('invadido', $this->operadorB->fresh()->name);
        $this->assertTrue($this->adminB->fresh()->ativo);
    }

    // ---- editar ------------------------------------------------------------------------------------------

    public function test_admin_edita_nome_email_e_papel_dos_usuarios_da_organizacao(): void
    {
        $this->editar($this->adminA, $this->operadorA, ['name' => 'Nome Novo', 'email' => 'novo-email@teste.invalid', 'papel' => 'admin'])
            ->assertOk()
            ->assertJsonPath('usuario.name', 'Nome Novo')
            ->assertJsonPath('usuario.email', 'novo-email@teste.invalid')
            ->assertJsonPath('usuario.papel', 'admin');

        // Admin também edita o próprio nome (só não muda o próprio papel nem se desativa).
        $this->editar($this->adminA, $this->adminA, ['name' => 'Eu Mesmo'])->assertOk();
    }

    public function test_campos_protegidos_nao_mudam_por_patch(): void
    {
        foreach ([
            'organizacao_id' => $this->orgB->id,
            'password' => 'outra-senha-123',
            'ativo' => false,
            'papel' => 'superadmin',
            'email' => 'admin-b@teste.invalid',
            // (null passaria pelo "prohibited", que aceita vazio, e é inofensivo: o campo nunca é
            // atribuído a partir do corpo; o teste usa um valor real.)
            'senha_definida_em' => '2026-01-01T00:00:00Z',
        ] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->editar($this->adminA, $this->operadorA, [$campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        }

        $atual = $this->operadorA->fresh();
        $this->assertSame('operador', $atual->papel);
        $this->assertSame($this->orgA->id, $atual->organizacao_id);
        $this->assertTrue(Hash::check(self::SENHA, $atual->password));
        $this->assertNotNull($atual->senha_definida_em);
    }

    public function test_ninguem_muda_o_proprio_papel_nem_se_desativa(): void
    {
        $outroAdmin = $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid');

        $this->assertErroApiSemDetalhes($this->editar($this->adminA, $this->adminA, ['papel' => 'operador']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->situacao($this->adminA, $this->adminA, 'desativar'), 403, 'acesso_negado');
        $this->assertSame('admin', $this->adminA->fresh()->papel);

        // Com outro admin ativo, o OUTRO pode rebaixá-lo.
        $this->editar($outroAdmin, $this->adminA, ['papel' => 'operador'])->assertOk();
    }

    /**
     * Etapa 24 (invertido): antes, o superadmin editava a si mesmo e os admins/operadores de qualquer
     * organização. Agora nenhuma rota de /usuarios o atende, nem sobre si mesmo.
     */
    public function test_superadmin_nao_edita_ativa_nem_desativa_ninguem(): void
    {
        $this->assertErroApiSemDetalhes($this->editar($this->superadmin, $this->superadmin, ['name' => 'Super Renomeado']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->editar($this->superadmin, $this->adminB, ['name' => 'x']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->editar($this->superadmin, $this->operadorA, ['papel' => 'admin']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->situacao($this->superadmin, $this->adminA, 'desativar'), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->situacao($this->superadmin, $this->operadorB, 'desativar'), 403, 'acesso_negado');

        $this->assertTrue($this->adminA->fresh()->ativo);
        $this->assertTrue($this->operadorB->fresh()->ativo);
        $this->assertSame('operador', $this->operadorA->fresh()->papel);
        $this->assertNotSame('Super Renomeado', $this->superadmin->fresh()->name);
    }

    // ---- último admin ativo ---------------------------------------------------------------------------------

    /** O Service é a barreira: com um único admin ativo, nem rebaixar nem desativar. */
    public function test_ultimo_admin_ativo_nao_e_rebaixado_nem_desativado(): void
    {
        $gestao = app(GestaoDeUsuarios::class);

        $this->assertSame(['erro' => 'ultimo_admin'], $gestao->atualizar($this->adminA, ['papel' => 'operador']));
        $this->assertSame(['erro' => 'ultimo_admin'], $gestao->mudarSituacao($this->adminA, false));

        $atual = $this->adminA->fresh();
        $this->assertSame('admin', $atual->papel);
        $this->assertTrue($atual->ativo);
    }

    public function test_admin_inativo_nao_conta_como_o_admin_que_sobra(): void
    {
        $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid', false);

        $this->assertSame(['erro' => 'ultimo_admin'], app(GestaoDeUsuarios::class)->mudarSituacao($this->adminA, false));
        $this->assertTrue($this->adminA->fresh()->ativo);
    }

    /**
     * A corrida que a regra existe para segurar: A e B são admins; A desativa B e B desativa A "ao mesmo
     * tempo". Pela API, os dois passariam pela Policy (cada um é admin ativo agindo sobre OUTRO). A
     * primeira transação a chegar ao lock vence; a segunda relê as linhas e vê que o alvo virou o último.
     */
    public function test_corrida_entre_dois_admins_deixa_um_ativo(): void
    {
        $outroAdmin = $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid');

        // Primeira requisição: pela API, de ponta a ponta.
        $this->situacao($outroAdmin, $this->adminA, 'desativar')->assertOk()->assertJsonPath('usuario.ativo', false);
        // Segunda: já autorizada antes do commit da primeira, chega ao Service depois dela.
        $this->assertSame(['erro' => 'ultimo_admin'], app(GestaoDeUsuarios::class)->mudarSituacao($outroAdmin, false));
        $this->assertSame(['erro' => 'ultimo_admin'], app(GestaoDeUsuarios::class)->atualizar($outroAdmin, ['papel' => 'operador']));
        $this->assertTrue($outroAdmin->fresh()->ativo);

        // Reativar o primeiro libera a saída do segundo.
        $this->situacao($outroAdmin, $this->adminA, 'ativar')->assertOk();
        $this->situacao($this->adminA, $outroAdmin, 'desativar')->assertOk();
    }

    /** Uma conta pendente de primeiro acesso (senha temporária) é admin ativo e conta para a regra. */
    public function test_admin_pendente_de_primeiro_acesso_conta_como_admin_ativo(): void
    {
        $this->criar($this->adminA, $this->novo(['papel' => 'admin', 'email' => 'admin-pendente@teste.invalid']))->assertCreated();
        $pendente = Usuario::where('email', 'admin-pendente@teste.invalid')->sole();

        $this->assertSame(['ok' => true], app(GestaoDeUsuarios::class)->mudarSituacao($this->adminA, false));
        $this->assertSame(['erro' => 'ultimo_admin'], app(GestaoDeUsuarios::class)->mudarSituacao($pendente, false));
    }

    public function test_operador_desativado_perde_o_acesso_e_reativado_volta(): void
    {
        $sessao = $this->login($this->operadorA->email)->assertOk();

        $this->situacao($this->adminA, $this->operadorA, 'desativar')->assertOk()->assertJsonPath('usuario.ativo', false);

        $this->outroNavegador()->usarCookieDeSessaoDe($sessao)->daSpa();
        $this->assertErroApiSemDetalhes($this->getJson('/api/v1/auth/me'), 401, 'nao_autenticado');

        $this->situacao($this->adminA, $this->operadorA, 'ativar')->assertOk();
        $this->outroNavegador();
        $this->login($this->operadorA->email)->assertOk();
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/usuarios'), 401, 'nao_autenticado');
    }
}
