<?php

namespace Tests\Feature\Auth;

use App\Models\Dispositivo;
use App\Models\Lixeira;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use LogicException;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Critério de aprovação da Etapa 18: um usuário da Organização A não acessa uma lixeira da
 * Organização B MESMO CONHECENDO O ID.
 *
 * ETAPA 24 (regra nova, testes invertidos de propósito): o superadmin é ADMINISTRADOR INSTITUCIONAL.
 * Ele não lista nem acessa por ID lixeiras, dispositivos ou usuários de nenhuma organização: as rotas
 * respondem 403 acesso_negado (middleware usuario.organizacional), os scopes não devolvem nada a ele
 * e as Policies negam. Antes da Etapa 24 estes testes afirmavam o contrário (superadmin global).
 *
 * ETAPA 19: as asserções abaixo rodam contra as rotas REAIS de lixeiras (GET /api/v1/lixeiras e
 * GET /api/v1/lixeiras/{id}). Na Etapa 18 elas foram provadas sobre uma rota registrada só dentro
 * do teste (/api/v1/lixeiras), porque os endpoints ainda não existiam; essa rota foi
 * removida e ArquiteturaRotasTest falha se alguma rota "_teste" voltar a existir. Os testes que
 * exercitam o scope e a Policy diretamente (sem HTTP) continuam como estavam.
 */
class IsolamentoOrganizacaoTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    /** Os códigos das lixeiras que a resposta de GET /lixeiras trouxe, na ordem da resposta. */
    private function codigos(\Illuminate\Testing\TestResponse $resposta): array
    {
        return $resposta->assertOk()->json('lixeiras.*.codigo');
    }

    // ---- listagem ------------------------------------------------------------------------------

    public function test_cada_admin_lista_so_as_lixeiras_da_propria_organizacao(): void
    {
        $this->assertSame(['REN-001'], $this->codigos($this->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras')));
        $this->assertSame(['LXB-001'], $this->codigos($this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson('/api/v1/lixeiras')));
        $this->assertSame(['REN-001'], $this->codigos($this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson('/api/v1/lixeiras')));
    }

    /** Etapa 24: 403 explícito, nunca uma lista vazia que pareça "não há lixeiras". */
    public function test_superadmin_nao_lista_lixeiras_de_nenhuma_organizacao(): void
    {
        $this->assertErroApiSemDetalhes($this->actingAs($this->superadmin, 'web')->getJson('/api/v1/lixeiras'), 403, 'acesso_negado');
    }

    // ---- acesso por ID direto -------------------------------------------------------------------

    public function test_usuario_de_a_nao_acessa_lixeira_de_b_mesmo_conhecendo_o_id(): void
    {
        $deOutraOrganizacao = $this->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}");
        $this->assertErroApiSemDetalhes($deOutraOrganizacao, 404, 'recurso_nao_encontrado');

        // Mesma resposta de um id que não existe: não revela que a lixeira existe em outra organização.
        $inexistente = $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras/999999');
        $this->assertSame($inexistente->getContent(), $deOutraOrganizacao->getContent());

        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}"),
            404, 'recurso_nao_encontrado'
        );
        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}"),
            404, 'recurso_nao_encontrado'
        );
    }

    public function test_usuario_acessa_a_lixeira_da_propria_organizacao(): void
    {
        $this->actingAs($this->operadorA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}")
            ->assertOk()->assertJsonPath('lixeira.codigo', 'REN-001');
    }

    /**
     * Etapa 24: nem por ID. A resposta é a MESMA para lixeira de A, de B e inexistente: o 403 vem antes
     * de qualquer busca, então também não revela quais ids existem.
     */
    public function test_superadmin_nao_acessa_lixeira_de_nenhuma_organizacao_por_id(): void
    {
        $deA = $this->actingAs($this->superadmin, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}");
        $this->assertErroApiSemDetalhes($deA, 403, 'acesso_negado');

        foreach ([$this->lixeiraB->id, 999999] as $id) {
            $resposta = $this->novaRequisicao()->actingAs($this->superadmin, 'web')->getJson("/api/v1/lixeiras/{$id}");
            $this->assertSame($deA->getContent(), $resposta->getContent());
        }
    }

    public function test_sem_sessao_nada_e_acessivel(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/lixeiras'), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes(
            $this->daSpa()->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}"), 401, 'nao_autenticado'
        );
    }

    /** Fluxo completo, com login de verdade e cookie de sessão (sem actingAs). */
    public function test_isolamento_com_sessao_real(): void
    {
        $login = $this->login('admin-b@teste.invalid');

        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()
            ->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}")->assertOk();
        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}"),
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

    /**
     * Etapa 24: o scope genérico de usuários NÃO é um caminho para o superadmin ver usuários internos.
     * Os administradores responsáveis vêm de uma consulta institucional própria (AdministracaoInicial).
     */
    public function test_scope_de_usuarios_nao_devolve_nenhum_usuario_ao_superadmin(): void
    {
        $this->assertSame([], Usuario::visivelPara($this->superadmin)->pluck('email')->all());
    }

    /**
     * Etapa 24: o scope do superadmin não devolve NENHUMA lixeira (antes: todas) e não lança exceção
     * (a negação normal é do middleware, 403). Também não cai na armadilha do "IS NULL".
     */
    public function test_scope_do_superadmin_nao_devolve_nenhuma_lixeira(): void
    {
        $this->assertGreaterThan(0, Lixeira::count());
        $this->assertSame(0, Lixeira::visivelPara($this->superadmin)->count());
        $this->assertStringNotContainsString('is null', Lixeira::visivelPara($this->superadmin)->toSql());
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
        // Etapa 24: o superadmin não vê dispositivos de nenhuma organização (antes: os dois).
        $this->assertCount(0, Dispositivo::visivelPara($this->superadmin)->get());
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
        // Etapa 24: a Policy também nega ao superadmin (segunda camada, se o middleware faltar).
        $this->assertFalse(Gate::forUser($this->superadmin)->allows('view', $this->lixeiraA));
        $this->assertFalse(Gate::forUser($this->superadmin)->allows('view', $this->lixeiraB));
    }
}
