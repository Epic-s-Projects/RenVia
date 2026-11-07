<?php

namespace Tests\Feature;

use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * Interação entre o reconhecimento de um alerta (Etapa 20) e a resolução por histerese
 * (AlertaService, Etapa 17), contra o CHECK chk_alertas_ordem_ciclo
 * (resolvido_em >= reconhecido_em quando os dois existem).
 *
 * O AlertaService grava resolvido_em = medido_em da leitura que confirma o fechamento. Uma fila
 * retroativa (store-and-forward) descarregada DEPOIS do reconhecimento traz leituras medidas ANTES
 * dele, mas posteriores à fronteira: elas avaliam alertas (regra c) e podem fechá-lo com um
 * resolvido_em anterior ao reconhecido_em.
 */
class ReconhecimentoEResolucaoTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
    }

    private function serie(array $ocupacoes, string $inicio, int $sequencia): array
    {
        $instante = CarbonImmutable::parse($inicio);

        return array_map(fn (int $i) => $this->leitura([
            'sequencia' => $sequencia + $i,
            'medido_em' => $instante->addMinutes(15 * $i)->format('Y-m-d\TH:i:s\Z'),
            'distancia_mm' => (int) round(260 - $ocupacoes[$i] * 2.4),
        ]), array_keys($ocupacoes));
    }

    public function test_fila_retroativa_depois_do_reconhecimento_fecha_o_alerta_sem_violar_o_check(): void
    {
        // Abre atenção às 13:30 (3ª leitura >= 70).
        $this->processar($this->serie([72, 72, 72], '2026-10-10T13:00:00Z', 0));
        $alerta = DB::table('alertas')->where('tipo', 'nivel_atencao')->sole();

        // Reconhecido às 14:20, com o dispositivo sem rede desde 13:30.
        DB::table('alertas')->where('id', $alerta->id)->update(['reconhecido_em' => '2026-10-10T14:20:00Z']);

        Log::spy();

        // A fila chega depois: 13:45, 14:00 e 14:15, todas abaixo de 65 e posteriores à fronteira.
        $this->processar($this->serie([60, 60, 60], '2026-10-10T13:45:00Z', 3));

        Log::shouldNotHaveReceived('error');

        $depois = DB::selectOne(
            "SELECT resolvido_em = '2026-10-10T14:20:00Z'::timestamptz AS no_reconhecimento, motivo_resolucao FROM alertas WHERE id = ?",
            [$alerta->id],
        );

        // Fecha (o episódio terminou), com resolvido_em = reconhecido_em: nunca antes dele.
        $this->assertSame('histerese', $depois->motivo_resolucao);
        $this->assertTrue($depois->no_reconhecimento);
    }

    public function test_sem_reconhecimento_resolvido_em_continua_sendo_o_medido_em_da_leitura(): void
    {
        $this->processar($this->serie([72, 72, 72], '2026-10-10T13:00:00Z', 0));
        $this->processar($this->serie([60, 60, 60], '2026-10-10T13:45:00Z', 3));

        $this->assertTrue(DB::selectOne(
            "SELECT resolvido_em = '2026-10-10T14:15:00Z'::timestamptz AS ok FROM alertas WHERE tipo = 'nivel_atencao'"
        )->ok);
    }
}
