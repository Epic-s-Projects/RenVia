<?php

namespace Tests\Feature\Admin;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Gestão de usuários (Etapa 20, CLAUDE.md §8).
 *
 * A regra "a organização nunca fica sem admin ativo" é testada só na forma SEQUENCIAL: o PHPUnit usa
 * uma conexão, então duas rebaixas simultâneas não são reproduzíveis aqui (limitação declarada, como
 * nas Etapas 14 e 17). O lock (SELECT ... FOR UPDATE) está no GestaoDeUsuarios.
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
            'password' => 'senha-inicial-1',
            'password_confirmation' => 'senha-inicial-1',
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

    public function test_admin_cria_operador_na_propria_organizacao_e_ele_faz_login(): void
    {
        $resposta = $this->criar($this->adminA, $this->novo())->assertCreated();

        $resposta->assertJsonPath('usuario.email', 'nova@teste.invalid')
            ->assertJsonPath('usuario.papel', 'operador')
            ->assertJsonPath('usuario.ativo', true)
            ->assertJsonPath('usuario.organizacao.id', $this->orgA->id);
        $this->assertStringNotContainsString('senha-inicial-1', $resposta->getContent());
        $this->assertStringNotContainsString('password', $resposta->getContent());

        $criado = Usuario::where('email', 'nova@teste.invalid')->sole();
        $this->assertTrue(Hash::check('senha-inicial-1', $criado->password));

        $this->outroNavegador();
        $this->login('nova@teste.invalid', 'senha-inicial-1')->assertOk()->assertJsonPath('usuario.papel', 'operador');
    }

    public function test_ninguem_cria_superadmin_e_admin_nao_escolhe_organizacao(): void
    {
        foreach ([$this->adminA, $this->superadmin] as $ator) {
            $corpo = $this->assertErroApi($this->criar($ator, $this->novo(['papel' => 'superadmin', 'organizacao_id' => $this->orgA->id])), 422, 'validacao_falhou');
            $this->assertObjectHasProperty('papel', $corpo->erro->detalhes);
        }

        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->novo(['organizacao_id' => $this->orgB->id])), 422, 'validacao_falhou');
        $this->assertObjectHasProperty('organizacao_id', $corpo->erro->detalhes);
        $this->assertSame(0, Usuario::where('email', 'nova@teste.invalid')->count());
    }

    public function test_superadmin_cria_admin_em_qualquer_organizacao_informando_qual(): void
    {
        $this->assertErroApi($this->criar($this->superadmin, $this->novo()), 422, 'validacao_falhou');

        $this->criar($this->superadmin, $this->novo(['papel' => 'admin', 'organizacao_id' => $this->orgB->id]))
            ->assertCreated()->assertJsonPath('usuario.organizacao.id', $this->orgB->id)->assertJsonPath('usuario.papel', 'admin');
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function corposInvalidos(): array
    {
        return [
            'senha curta' => [['password' => 'curta', 'password_confirmation' => 'curta'], 'password'],
            'confirmação diferente' => [['password_confirmation' => 'outra-senha-1'], 'password'],
            'e-mail inválido' => [['email' => 'nao-e-email'], 'email'],
            'e-mail já usado' => [['email' => 'operador-b@teste.invalid'], 'email'],
            'papel inexistente' => [['papel' => 'gerente'], 'papel'],
            'tag rfid' => [['tag_rfid_uid' => 'ABC'], 'tag_rfid_uid'],
            'ativo' => [['ativo' => false], 'ativo'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_responde_422(array $campos, string $campo): void
    {
        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->novo($campos)), 422, 'validacao_falhou');

        $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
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

    public function test_admin_lista_so_a_propria_organizacao_e_superadmin_lista_todas(): void
    {
        $this->adminA->forceFill(['tag_rfid_uid' => 'TAG-SECRETA'])->save();

        $lista = $this->como($this->adminA)->getJson('/api/v1/usuarios')->assertOk();
        $this->assertEqualsCanonicalizing(['admin-a@teste.invalid', 'operador-a@teste.invalid'], $lista->json('usuarios.*.email'));
        foreach (['TAG-SECRETA', 'tag_rfid_uid', 'password', '$2y$'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $lista->getContent());
        }

        $this->assertSame(5, $this->como($this->superadmin)->getJson('/api/v1/usuarios')->json('paginacao.total'));
        $this->assertSame(['admin'], array_unique($this->como($this->superadmin)->getJson('/api/v1/usuarios?papel=admin')->json('usuarios.*.papel')));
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
        ] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->editar($this->superadmin, $this->operadorA, [$campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        }

        $atual = $this->operadorA->fresh();
        $this->assertSame('operador', $atual->papel);
        $this->assertSame($this->orgA->id, $atual->organizacao_id);
        $this->assertTrue(Hash::check(self::SENHA, $atual->password));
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

    public function test_superadmin_edita_a_si_mesmo_mas_nao_outro_superadmin(): void
    {
        $outroSuper = $this->criarUsuario('superadmin', null, 'super2@teste.invalid');

        $this->editar($this->superadmin, $this->superadmin, ['name' => 'Super Renomeado'])->assertOk();
        $this->assertErroApiSemDetalhes($this->editar($this->superadmin, $outroSuper, ['name' => 'x']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->situacao($this->superadmin, $outroSuper, 'desativar'), 403, 'acesso_negado');
        $this->assertTrue($outroSuper->fresh()->ativo);
    }

    // ---- último admin ativo (regra sequencial) ---------------------------------------------------------------

    public function test_ultimo_admin_ativo_nao_e_rebaixado_nem_desativado(): void
    {
        $this->assertErroApiSemDetalhes($this->editar($this->superadmin, $this->adminA, ['papel' => 'operador']), 409, 'ultimo_admin');
        $this->assertErroApiSemDetalhes($this->situacao($this->superadmin, $this->adminA, 'desativar'), 409, 'ultimo_admin');

        $atual = $this->adminA->fresh();
        $this->assertSame('admin', $atual->papel);
        $this->assertTrue($atual->ativo);
    }

    public function test_admin_inativo_nao_conta_como_o_admin_que_sobra(): void
    {
        $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid', false);

        $this->assertErroApiSemDetalhes($this->situacao($this->superadmin, $this->adminA, 'desativar'), 409, 'ultimo_admin');
    }

    public function test_com_dois_admins_um_sai_e_o_que_sobra_fica_protegido(): void
    {
        $outroAdmin = $this->criarUsuario('admin', $this->orgA, 'admin-a2@teste.invalid');

        $this->situacao($this->superadmin, $this->adminA, 'desativar')->assertOk()->assertJsonPath('usuario.ativo', false);
        $this->assertErroApiSemDetalhes($this->situacao($this->superadmin, $outroAdmin, 'desativar'), 409, 'ultimo_admin');
        $this->assertErroApiSemDetalhes($this->editar($this->superadmin, $outroAdmin, ['papel' => 'operador']), 409, 'ultimo_admin');

        // Reativar o primeiro libera a saída do segundo.
        $this->situacao($this->superadmin, $this->adminA, 'ativar')->assertOk();
        $this->situacao($this->superadmin, $outroAdmin, 'desativar')->assertOk();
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
