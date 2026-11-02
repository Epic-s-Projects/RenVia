<?php

namespace Tests\Feature\Auth;

use App\Models\Dispositivo;
use App\Models\Lixeira;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;
use LogicException;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Critério de aprovação da Etapa 18: um usuário da Organização A não acessa uma lixeira da
 * Organização B MESMO CONHECENDO O ID; o superadmin consulta as duas.
 *
 * ROTA SÓ DE TESTE (decisão 6): os endpoints de lixeiras são da Etapa 19. Aqui a rota é registrada
 * dentro do teste, com o MESMO grupo de middleware das rotas de usuário reais e o MESMO caminho de
 * código que um controller real deve seguir (scope visivelPara + LixeiraPolicy).
 * A ETAPA 19 DEVE SUBSTITUIR esta rota pela rota real de lixeiras e repetir estas asserções contra
 * ela; senão a prova fica, para sempre, sobre uma rota artificial (CLAUDE.md §15).
 */
class IsolamentoOrganizacaoTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private const MIDDLEWARE_DE_USUARIO = ['api', EnsureFrontendRequestsAreStateful::class, 'auth:sanctum', 'usuario.ativo'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();

        Route::middleware(self::MIDDLEWARE_DE_USUARIO)->prefix('api/v1/_teste')->group(function () {
            Route::get('/lixeiras', fn (Request $request) => Lixeira::visivelPara($request->user())
                ->orderBy('codigo')->pluck('codigo'));

            Route::get('/lixeiras/{id}', function (Request $request, int $id) {
                $lixeira = Lixeira::visivelPara($request->user())->findOrFail($id);
                Gate::authorize('view', $lixeira);

                return ['id' => $lixeira->id, 'codigo' => $lixeira->codigo];
            });
        });
    }

    // ---- listagem ------------------------------------------------------------------------------

    public function test_cada_admin_lista_so_as_lixeiras_da_propria_organizacao(): void
    {
        $this->actingAs($this->adminA, 'web')->getJson('/api/v1/_teste/lixeiras')->assertExactJson(['REN-001']);
        $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson('/api/v1/_teste/lixeiras')->assertExactJson(['LXB-001']);
        $this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson('/api/v1/_teste/lixeiras')->assertExactJson(['REN-001']);
    }

    public function test_superadmin_lista_as_lixeiras_das_duas_organizacoes(): void
    {
        $this->actingAs($this->superadmin, 'web')->getJson('/api/v1/_teste/lixeiras')
            ->assertExactJson(['LXB-001', 'REN-001']);
    }

    // ---- acesso por ID direto -------------------------------------------------------------------

    public function test_usuario_de_a_nao_acessa_lixeira_de_b_mesmo_conhecendo_o_id(): void
    {
        $deOutraOrganizacao = $this->actingAs($this->adminA, 'web')->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraB->id}");
        $this->assertErroApiSemDetalhes($deOutraOrganizacao, 404, 'recurso_nao_encontrado');

        // Mesma resposta de um id que não existe: não revela que a lixeira existe em outra organização.
        $inexistente = $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/_teste/lixeiras/999999');
        $this->assertSame($inexistente->getContent(), $deOutraOrganizacao->getContent());

        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraB->id}"),
            404, 'recurso_nao_encontrado'
        );
        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraA->id}"),
            404, 'recurso_nao_encontrado'
        );
    }

    public function test_usuario_acessa_a_lixeira_da_propria_organizacao(): void
    {
        $this->actingAs($this->operadorA, 'web')->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraA->id}")
            ->assertOk()->assertJsonPath('codigo', 'REN-001');
    }

    public function test_superadmin_acessa_as_lixeiras_das_duas_organizacoes_por_id(): void
    {
        $this->actingAs($this->superadmin, 'web')->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraA->id}")
            ->assertOk()->assertJsonPath('codigo', 'REN-001');
        $this->novaRequisicao()->actingAs($this->superadmin, 'web')->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraB->id}")
            ->assertOk()->assertJsonPath('codigo', 'LXB-001');
    }

    public function test_sem_sessao_nada_e_acessivel(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/_teste/lixeiras'), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes(
            $this->daSpa()->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraA->id}"), 401, 'nao_autenticado'
        );
    }

    /** Fluxo completo, com login de verdade e cookie de sessão (sem actingAs). */
    public function test_isolamento_com_sessao_real(): void
    {
        $login = $this->login('admin-b@teste.invalid');

        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()
            ->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraB->id}")->assertOk();
        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson("/api/v1/_teste/lixeiras/{$this->lixeiraA->id}"),
            404, 'recurso_nao_encontrado'
        );
    }

    // ---- o scope, sem HTTP ------------------------------------------------------------------------

    /**
     * A ARMADILHA, registrada como teste: organizacao_id NULL do superadmin num where() do Eloquent
     * vira "IS NULL" e devolve EXATAMENTE os superadmins. Uma tela de usuários do superadmin
     * pareceria funcionar, com os dados errados. Por isso o scope decide pelo papel (CLAUDE.md §7).
     */
    public function test_armadilha_where_com_organizacao_null_devolve_so_os_superadmins(): void
    {
        $ingenuo = Usuario::where('organizacao_id', $this->superadmin->organizacao_id);

        $this->assertStringContainsString('"organizacao_id" is null', $ingenuo->toSql());
        $this->assertSame(['superadmin'], $ingenuo->pluck('papel')->unique()->values()->all());
    }

    public function test_superadmin_ve_os_usuarios_de_todas_as_organizacoes(): void
    {
        $emails = Usuario::visivelPara($this->superadmin)->orderBy('email')->pluck('email')->all();

        $this->assertSame([
            'admin-a@teste.invalid', 'admin-b@teste.invalid', 'operador-a@teste.invalid',
            'operador-b@teste.invalid', 'super@teste.invalid',
        ], $emails);
    }

    public function test_scope_do_superadmin_nao_filtra_organizacao(): void
    {
        $this->assertStringNotContainsString('organizacao_id', Lixeira::visivelPara($this->superadmin)->toSql());
        $this->assertSame(Lixeira::count(), Lixeira::visivelPara($this->superadmin)->count());
    }

    public function test_admin_ve_so_os_usuarios_da_propria_organizacao_e_nenhum_superadmin(): void
    {
        $emails = Usuario::visivelPara($this->adminA)->orderBy('email')->pluck('email')->all();

        $this->assertSame(['admin-a@teste.invalid', 'operador-a@teste.invalid'], $emails);
    }

    public function test_dispositivos_tambem_sao_isolados(): void
    {
        foreach ([[$this->orgA, 'DISP-A'], [$this->orgB, 'DISP-B']] as [$organizacao, $codigo]) {
            Dispositivo::create([
                'organizacao_id' => $organizacao->id, 'codigo' => $codigo, 'tipo' => 'real',
                'token_hash' => Hash::make('segredo-ficticio'), 'firmware' => 'teste',
            ]);
        }

        $this->assertSame(['DISP-A'], Dispositivo::visivelPara($this->adminA)->pluck('codigo')->all());
        $this->assertSame(['DISP-B'], Dispositivo::visivelPara($this->operadorB)->pluck('codigo')->all());
        $this->assertCount(2, Dispositivo::visivelPara($this->superadmin)->get());
    }

    /** Admin ou operador sem organização é impossível pelo CHECK; se acontecer, falha alto. */
    public function test_usuario_nao_superadmin_sem_organizacao_lanca_excecao_em_vez_de_filtrar_por_null(): void
    {
        $inconsistente = new Usuario(['papel' => 'admin', 'organizacao_id' => null]);

        $this->expectException(LogicException::class);
        Lixeira::visivelPara($inconsistente);
    }

    // ---- a Policy como segunda camada ------------------------------------------------------------

    /** Se um controller esquecer o scope, a Policy ainda nega (403 em vez de vazar). */
    public function test_policy_nega_lixeira_de_outra_organizacao_mesmo_sem_o_scope(): void
    {
        $this->assertFalse(Gate::forUser($this->adminA)->allows('view', $this->lixeiraB));
        $this->assertFalse(Gate::forUser($this->operadorB)->allows('view', $this->lixeiraA));
        $this->assertTrue(Gate::forUser($this->adminA)->allows('view', $this->lixeiraA));
        $this->assertTrue(Gate::forUser($this->superadmin)->allows('view', $this->lixeiraB));
    }
}
