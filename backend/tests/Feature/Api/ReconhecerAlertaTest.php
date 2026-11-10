<?php

namespace Tests\Feature\Api;

use App\Models\Alerta;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * POST /api/v1/alertas/{id}/reconhecer (Etapa 20). Relógio congelado em 2026-11-03T14:00:00Z.
 * A interação com a resolução por histerese está em tests/Feature/ReconhecimentoEResolucaoTest.
 */
class ReconhecerAlertaTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();
    }

    private function reconhecer(Usuario $usuario, Alerta|int $alerta): TestResponse
    {
        $id = $alerta instanceof Alerta ? $alerta->id : $alerta;

        return $this->outroNavegador()->actingAs($usuario, 'web')->postJson("/api/v1/alertas/{$id}/reconhecer");
    }

    /** reconhecido_em gravado, como texto ISO UTC com microssegundos. */
    private function reconhecidoEm(Alerta $alerta): ?string
    {
        return DB::selectOne(
            "SELECT to_char(reconhecido_em AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS r FROM alertas WHERE id = ?",
            [$alerta->id],
        )->r;
    }

    public function test_operador_reconhece_alerta_aberto_da_propria_organizacao_e_ele_continua_aberto(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $alerta = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));

        $resposta = $this->reconhecer($this->operadorA, $alerta)->assertOk();

        $resposta->assertJsonPath('alerta.id', $alerta->id)
            ->assertJsonPath('alerta.estado', 'aberto')
            ->assertJsonPath('alerta.reconhecido_em', '2026-11-03T14:00:00.000Z')
            ->assertJsonPath('alerta.resolvido_em', null)
            ->assertJsonPath('alerta.lixeira.codigo', $this->lixeiraA->codigo)
            ->assertJsonPath('alerta.lixeira.origem', 'real');

        // Reconhecer não resolve: o estado da lixeira continua derivado do alerta aberto.
        $this->assertNull($alerta->fresh()->resolvido_em);
        $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}")
            ->assertOk()->assertJsonPath('lixeira.estado', 'atencao');
    }

    /** Etapa 24 (invertido): o admin reconhece; o superadmin NÃO (403, e o alerta fica intacto). */
    public function test_admin_reconhece_e_superadmin_nao(): void
    {
        $a = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));
        $b = $this->alerta($this->lixeiraB, 'nivel_critico', $this->antes('-1 hour'));

        $this->reconhecer($this->adminA, $a)->assertOk();
        $this->reconhecer($this->superadmin, $b)->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado');

        $this->assertNotNull($this->reconhecidoEm($a));
        $this->assertNull($this->reconhecidoEm($b));
    }

    public function test_reconhecimento_repetido_mantem_o_primeiro_reconhecido_em(): void
    {
        $alerta = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));

        $this->reconhecer($this->operadorA, $alerta)->assertOk();
        $this->travel(10)->minutes();
        $this->reconhecer($this->adminA, $alerta)->assertOk()->assertJsonPath('alerta.reconhecido_em', '2026-11-03T14:00:00.000Z');

        $this->assertSame('2026-11-03T14:00:00.000000Z', $this->reconhecidoEm($alerta));
    }

    public function test_alerta_ja_resolvido_responde_409_e_nao_e_alterado(): void
    {
        $alerta = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-5 hours'), $this->antes('-4 hours'));

        $this->assertErroApiSemDetalhes($this->reconhecer($this->operadorA, $alerta), 409, 'alerta_resolvido');
        $this->assertNull($this->reconhecidoEm($alerta));
    }

    public function test_aberto_em_no_futuro_usa_greatest_e_nao_viola_o_check(): void
    {
        // aberto_em pode estar até 5 min à frente (§11.6): o relógio do dispositivo adiantado.
        $alerta = $this->alerta($this->lixeiraA, 'nivel_critico', '2026-11-03T14:03:00Z');
        // Pelo query builder: o Eloquent truncaria a fração de segundo (CLAUDE.md §6.6).
        DB::table('alertas')->where('id', $alerta->id)->update(['aberto_em' => '2026-11-03T14:03:00.250000Z']);

        $this->reconhecer($this->operadorA, $alerta)->assertOk();

        $this->assertSame('2026-11-03T14:03:00.250000Z', $this->reconhecidoEm($alerta));
    }

    public function test_alerta_de_outra_organizacao_responde_404_identico_a_inexistente(): void
    {
        $alertaB = $this->alerta($this->lixeiraB, 'nivel_atencao', $this->antes('-1 hour'));

        $outra = $this->reconhecer($this->operadorA, $alertaB);
        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->reconhecer($this->operadorA, 999999)->getContent(), $outra->getContent());
        $this->assertNull($this->reconhecidoEm($alertaB));
    }

    public function test_sem_sessao_responde_401(): void
    {
        $alerta = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));

        $this->assertErroApiSemDetalhes($this->daSpa()->postJson("/api/v1/alertas/{$alerta->id}/reconhecer"), 401, 'nao_autenticado');
    }
}
