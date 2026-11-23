<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * `ultima_coleta_em` em GET /lixeiras e GET /lixeiras/{id} (Etapa 33, docs/api/contrato-consultas.md §3 e §4).
 *
 * É um campo ADITIVO e informativo: o instante (ocorrida_em) da última coleta. Quem decide se a última
 * medição ficou antes de uma coleta é o cliente. O backend não muda estado, alertas, leituras nem coletas.
 */
class UltimaColetaTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();
    }

    private function coleta(int $lixeiraId, string $ocorridaEm, int $usuarioId): void
    {
        DB::table('coletas')->insert([
            'lixeira_id' => $lixeiraId,
            'usuario_id' => $usuarioId,
            'ocorrida_em' => $ocorridaEm,
            'origem' => 'manual',
            'ocupacao_antes' => 98,
            'created_at' => $ocorridaEm,
            'updated_at' => $ocorridaEm,
        ]);
    }

    private function lista(): array
    {
        return $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras?por_pagina=100')->assertOk()->json();
    }

    private function detalhe(int $id): array
    {
        return $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$id}")->assertOk()->json('lixeira');
    }

    public function test_lixeira_sem_coleta_devolve_null_na_lista_e_no_detalhe(): void
    {
        $this->assertNull($this->itemDaLista($this->lista(), 'REN-001')['ultima_coleta_em']);
        $this->assertNull($this->detalhe($this->lixeiraA->id)['ultima_coleta_em']);
    }

    public function test_devolve_o_instante_da_coleta_em_utc_com_milissegundos(): void
    {
        $this->coleta($this->lixeiraA->id, '2026-11-02 19:30:25.903064+00', $this->adminA->id);

        $this->assertSame('2026-11-02T19:30:25.903Z', $this->itemDaLista($this->lista(), 'REN-001')['ultima_coleta_em']);
        $this->assertSame('2026-11-02T19:30:25.903Z', $this->detalhe($this->lixeiraA->id)['ultima_coleta_em']);
    }

    public function test_com_varias_coletas_vale_a_de_maior_ocorrida_em_nao_a_ultima_gravada(): void
    {
        // Gravada por último, mas ocorrida ANTES: não é a "última coleta".
        $this->coleta($this->lixeiraA->id, '2026-11-02 18:00:00+00', $this->adminA->id);
        $this->coleta($this->lixeiraA->id, '2026-11-02 21:00:00+00', $this->adminA->id);
        $this->coleta($this->lixeiraA->id, '2026-11-02 12:00:00+00', $this->adminA->id);

        $this->assertSame('2026-11-02T21:00:00.000Z', $this->detalhe($this->lixeiraA->id)['ultima_coleta_em']);
        $this->assertSame('2026-11-02T21:00:00.000Z', $this->itemDaLista($this->lista(), 'REN-001')['ultima_coleta_em']);
    }

    public function test_coleta_de_uma_lixeira_nao_aparece_em_outra(): void
    {
        $outra = $this->novaLixeira($this->orgA, 'LXA-002');
        $this->coleta($outra->id, '2026-11-02 21:00:00+00', $this->adminA->id);

        $lista = $this->lista();
        $this->assertNull($this->itemDaLista($lista, 'REN-001')['ultima_coleta_em']);
        $this->assertSame('2026-11-02T21:00:00.000Z', $this->itemDaLista($lista, 'LXA-002')['ultima_coleta_em']);
    }

    public function test_coleta_de_outra_organizacao_nao_vaza_nem_aparece_na_lista(): void
    {
        $this->coleta($this->lixeiraB->id, '2026-11-02 21:00:00+00', $this->adminB->id);

        $lista = $this->lista();
        $this->assertNull($this->itemDaLista($lista, 'REN-001')['ultima_coleta_em']);
        $this->assertNotContains('LXB-001', array_column($lista['lixeiras'], 'codigo'));
    }

    /** O campo é informativo: nem o estado nem os alertas abertos mudam por existir uma coleta. */
    public function test_a_coleta_nao_muda_estado_alertas_nem_ultima_leitura(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', $this->antes('-5 minutes'));
        $this->leitura($instalacao, $this->antes('-1 hour'), 98);
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'));
        $antes = $this->detalhe($this->lixeiraA->id);

        $this->coleta($this->lixeiraA->id, '2026-11-03 13:30:00+00', $this->adminA->id);
        $depois = $this->detalhe($this->lixeiraA->id);

        $this->assertSame('2026-11-03T13:30:00.000Z', $depois['ultima_coleta_em']);
        // Etapa 35: a ocupação OPERACIONAL passa a refletir a coleta (lixeira REAL: não confirmada); o resto não muda.
        $this->assertSame('medicao', $antes['ocupacao_operacional']['base']);
        $this->assertSame(['valor_pct' => null, 'base' => 'anterior_a_coleta', 'referencia_em' => '2026-11-03T13:30:00.000Z'], $depois['ocupacao_operacional']);
        unset($depois['ultima_coleta_em'], $antes['ultima_coleta_em'], $depois['ocupacao_operacional'], $antes['ocupacao_operacional']);
        $this->assertSame($antes, $depois);
        $this->assertSame('atencao', $depois['estado']);
        $this->assertSame(98, $depois['ultima_leitura']['derivado']['ocupacao_pct']);
        $this->assertSame(1, DB::table('alertas')->whereNull('resolvido_em')->count());
    }
}
