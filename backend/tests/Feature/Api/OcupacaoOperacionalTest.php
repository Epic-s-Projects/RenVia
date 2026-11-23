<?php

namespace Tests\Feature\Api;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Usuario;
use App\Services\TelemetriaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Ocupação operacional (Etapa 35, docs/api/contrato-consultas.md): a ocupação VÁLIDA agora, derivada da última
 * medição e da última coleta, sem coluna, sem leitura nova e sem consulta extra. Os cenários A a F do pedido
 * da etapa estão aqui, pela API real (coleta por POST, medição pelo TelemetriaService), em renvia_test.
 *
 * Relógio congelado em AGORA_CONSULTA (2026-11-03T14:00:00Z). A coleta nasce "agora" quando o corpo é vazio.
 */
class OcupacaoOperacionalTest extends TestCase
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

    // ---- montagem ---------------------------------------------------------------------------------------

    /** @return array{0: Lixeira, 1: Instalacao} lixeira com dispositivo do tipo dado, que falou há 3 h (offline). */
    private function lixeiraDoTipo(string $codigo, string $tipo, ?string $ultimoContato = null): array
    {
        $lixeira = $this->novaLixeira($this->orgA, $codigo);
        $instalacao = $this->dispositivoInstaladoEm($lixeira, 'DSP-'.$codigo, $tipo, $ultimoContato ?? $this->antes('-3 hours'));

        return [$lixeira, $instalacao];
    }

    private function coleta(Lixeira $lixeira, array $corpo = [], ?Usuario $ator = null): TestResponse
    {
        return $this->outroNavegador()->actingAs($ator ?? $this->operadorA, 'web')->postJson("/api/v1/lixeiras/{$lixeira->id}/coletas", $corpo);
    }

    /** Uma medição pelo MESMO serviço da telemetria (avalia alertas). A distância sai da ocupação (260 mm, zona morta 20). */
    private function medir(Instalacao $instalacao, string $medidoEm, int $ocupacao, int $sequencia, int $boot = 7): void
    {
        $resultado = app(TelemetriaService::class)->processar(
            Dispositivo::findOrFail($instalacao->dispositivo_id),
            $instalacao,
            ['leituras' => [['boot_count' => $boot, 'sequencia' => $sequencia, 'medido_em' => $medidoEm, 'distancia_mm' => (int) round(260 - $ocupacao * 2.4), 'rssi' => -60]]],
        );

        $this->assertSame('aceita', $resultado['resultados'][0]['status']);
    }

    /** @return array<string, mixed> */
    private function detalhe(Lixeira $lixeira, ?Usuario $ator = null): array
    {
        return $this->novaRequisicao()->actingAs($ator ?? $this->adminA, 'web')->getJson("/api/v1/lixeiras/{$lixeira->id}")->assertOk()->json('lixeira');
    }

    /** @return array<string, mixed> o item da listagem */
    private function item(string $codigo): array
    {
        return $this->itemDaLista($this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras?por_pagina=100')->assertOk()->json(), $codigo);
    }

    private function operacional(Lixeira $lixeira): array
    {
        $deDetalhe = $this->detalhe($lixeira)['ocupacao_operacional'];
        // Listagem e detalhe NUNCA divergem: o cálculo é um só.
        $this->assertSame($deDetalhe, $this->item($lixeira->codigo)['ocupacao_operacional'], 'listagem e detalhe divergiram');

        return $deDetalhe;
    }

    // ---- lixeira SIMULADA ---------------------------------------------------------------------------------

    public function test_cenario_a_simulada_95_coleta_vira_0_operacional_e_nova_leitura_de_40_volta_a_medir(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-A', 'simulado');
        $this->medir($instalacao, $this->antes('-1 hour'), 95, 0);
        $this->assertSame(['valor_pct' => 95, 'base' => 'medicao', 'referencia_em' => '2026-11-03T13:00:00.000Z'], $this->operacional($lixeira));

        $this->coleta($lixeira)->assertCreated();

        $depois = $this->operacional($lixeira);
        $this->assertSame(['valor_pct' => 0, 'base' => 'coleta_simulada', 'referencia_em' => '2026-11-03T14:00:00.000Z'], $depois);

        // A medição continua intacta e acessível, com a distância bruta: o 0 % NÃO é uma leitura.
        $ultima = $this->detalhe($lixeira)['ultima_leitura'];
        $this->assertSame(95, $ultima['derivado']['ocupacao_pct']);
        $this->assertSame(32, $ultima['bruto']['distancia_mm']);
        $this->assertSame(1, DB::table('leituras')->count(), 'nenhuma leitura criada pela coleta');

        // Nova leitura válida DEPOIS da coleta volta a determinar a ocupação.
        $this->medir($instalacao, '2026-11-03T14:02:00Z', 40, 1);
        $this->assertSame(['valor_pct' => 40, 'base' => 'medicao', 'referencia_em' => '2026-11-03T14:02:00.000Z'], $this->operacional($lixeira));
    }

    public function test_cenario_b_real_95_coleta_fica_nao_confirmada_e_a_medicao_seguinte_define(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('REAL-B', 'real');
        $this->medir($instalacao, $this->antes('-1 hour'), 98, 0);

        $this->coleta($lixeira)->assertCreated();

        $this->assertSame(['valor_pct' => null, 'base' => 'anterior_a_coleta', 'referencia_em' => '2026-11-03T14:00:00.000Z'], $this->operacional($lixeira));
        $this->assertSame(98, $this->detalhe($lixeira)['ultima_leitura']['derivado']['ocupacao_pct'], 'a última medição fica visível como histórico');
        $this->assertSame(1, DB::table('leituras')->count());

        $this->medir($instalacao, '2026-11-03T14:02:00Z', 15, 1);
        $this->assertSame(['valor_pct' => 15, 'base' => 'medicao', 'referencia_em' => '2026-11-03T14:02:00.000Z'], $this->operacional($lixeira));
    }

    public function test_cenario_c_real_coleta_ineficaz_leitura_de_95_reabre_o_critico_em_episodio_novo(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('REAL-C', 'real');
        $this->medir($instalacao, $this->antes('-1 hour'), 95, 0);
        $this->assertSame(['nivel_atencao', 'nivel_critico'], DB::table('alertas')->whereNull('resolvido_em')->orderBy('tipo')->pluck('tipo')->all());

        $this->coleta($lixeira)->assertCreated();
        $this->assertSame(0, DB::table('alertas')->whereNull('resolvido_em')->count(), 'a coleta encerra os alertas (regra existente)');
        $this->assertSame(['coleta', 'coleta'], DB::table('alertas')->orderBy('tipo')->pluck('motivo_resolucao')->all());
        $this->assertSame('normal', $this->detalhe($lixeira)['estado'], 'sem alertas = Normal, ainda que a ocupação não esteja confirmada');
        $this->assertNull($this->operacional($lixeira)['valor_pct']);

        $this->medir($instalacao, '2026-11-03T14:02:00Z', 95, 1);

        $this->assertSame(95, $this->operacional($lixeira)['valor_pct']);
        $this->assertSame('critico', $this->detalhe($lixeira)['estado']);
        $this->assertSame(2, DB::table('alertas')->where('tipo', 'nivel_critico')->count(), 'episódio novo, o antigo segue resolvido por coleta');
        $this->assertSame(1, DB::table('alertas')->where('tipo', 'nivel_critico')->whereNull('resolvido_em')->count());
    }

    public function test_o_estado_dos_alertas_e_a_confirmacao_da_ocupacao_sao_dimensoes_separadas(): void
    {
        [$real] = $this->lixeiraDoTipo('REAL-D1', 'real');
        $this->leitura(Instalacao::where('lixeira_id', $real->id)->firstOrFail(), $this->antes('-1 hour'), 98);
        $this->alerta($real, 'nivel_critico', $this->antes('-90 minutes'));
        $this->coleta($real, ['ocorrida_em' => '2026-11-03T13:30:00Z'])->assertCreated();

        $d = $this->detalhe($real);
        $this->assertSame('anterior_a_coleta', $d['ocupacao_operacional']['base']);
        $this->assertSame('normal', $d['estado']);
        $this->assertSame(0, $d['alertas_abertos'] === [] ? 0 : count($d['alertas_abertos']));
    }

    // ---- coleta retroativa, leitura atrasada, empate, futuro ---------------------------------------------

    public function test_cenario_d_coleta_retroativa_nao_zera_uma_medicao_mais_recente(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-D', 'simulado');
        $this->leitura($instalacao, $this->antes('-2 hours'), 80);
        $this->leitura($instalacao, $this->antes('-10 minutes'), 95);

        $this->coleta($lixeira, ['ocorrida_em' => '2026-11-03T12:30:00Z'])->assertCreated(); // ANTERIOR à última medição

        $this->assertSame(['valor_pct' => 95, 'base' => 'medicao', 'referencia_em' => '2026-11-03T13:50:00.000Z'], $this->operacional($lixeira));
        $this->assertSame(80, DB::table('coletas')->value('ocupacao_antes'), 'o snapshot é a última medição ATÉ o instante da coleta');
    }

    public function test_cenario_e_leitura_atrasada_nao_elimina_o_zeramento_nem_recria_alertas(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-E', 'simulado');
        $this->medir($instalacao, $this->antes('-1 hour'), 95, 0); // 13:00
        $this->coleta($lixeira, ['ocorrida_em' => '2026-11-03T13:50:00Z'])->assertCreated();
        $this->assertSame(0, DB::table('alertas')->whereNull('resolvido_em')->count());

        // Fila atrasada: leitura medida às 13:30 (80 %), ANTES da coleta, recebida agora.
        $this->medir($instalacao, '2026-11-03T13:30:00Z', 80, 1);

        $o = $this->operacional($lixeira);
        $this->assertSame(0, $o['valor_pct']);
        $this->assertSame('coleta_simulada', $o['base']);
        $this->assertSame(0, DB::table('alertas')->whereNull('resolvido_em')->count(), 'leitura anterior à coleta não recria alerta (fronteira da Etapa 34)');
        // A "última medição" passou a ser a de 13:30 (maior medido_em), e continua anterior à coleta.
        $this->assertSame(80, $this->detalhe($lixeira)['ultima_leitura']['derivado']['ocupacao_pct']);
    }

    public function test_timestamps_iguais_valem_a_medicao_a_coleta_nao_e_posterior(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-EQ', 'simulado');
        $this->leitura($instalacao, '2026-11-03T13:30:00.123456Z', 70);
        DB::table('coletas')->insert(['lixeira_id' => $lixeira->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => '2026-11-03T13:30:00.123456Z', 'origem' => 'manual', 'ocupacao_antes' => 70]);

        $this->assertSame(['valor_pct' => 70, 'base' => 'medicao', 'referencia_em' => '2026-11-03T13:30:00.123Z'], $this->operacional($lixeira));
    }

    public function test_a_comparacao_usa_microssegundos_nao_o_texto_truncado_da_saida(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-US', 'simulado');
        // Na saída (milissegundos) os dois instantes são iguais ("...30.123Z"); a coleta é 400 µs POSTERIOR.
        $this->leitura($instalacao, '2026-11-03T13:30:00.123100Z', 70);
        DB::table('coletas')->insert(['lixeira_id' => $lixeira->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => '2026-11-03T13:30:00.123500Z', 'origem' => 'manual', 'ocupacao_antes' => 70]);

        $d = $this->detalhe($lixeira);
        $this->assertSame('2026-11-03T13:30:00.123Z', $d['ultima_leitura']['medido_em']);
        $this->assertSame('2026-11-03T13:30:00.123Z', $d['ultima_coleta_em']);
        $this->assertSame('coleta_simulada', $d['ocupacao_operacional']['base'], 'a coleta é posterior em microssegundos');
    }

    public function test_coleta_alguns_minutos_a_frente_vale_como_posterior_ate_existir_medicao_depois_dela(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-FUT', 'simulado');
        $this->medir($instalacao, $this->antes('-1 hour'), 95, 0);

        $this->coleta($lixeira, ['ocorrida_em' => '2026-11-03T14:03:00Z'])->assertCreated(); // até 5 min à frente é aceito

        $this->assertSame('coleta_simulada', $this->operacional($lixeira)['base']);

        // Uma medição ANTES da coleta (14:01) não devolve a ocupação à medição.
        $this->medir($instalacao, '2026-11-03T14:01:00Z', 50, 1);
        $this->assertSame('coleta_simulada', $this->operacional($lixeira)['base']);

        // Só uma medição DEPOIS dela (14:04, dentro dos 5 min de tolerância) volta a valer.
        $this->medir($instalacao, '2026-11-03T14:04:00Z', 35, 2);
        $this->assertSame(['valor_pct' => 35, 'base' => 'medicao', 'referencia_em' => '2026-11-03T14:04:00.000Z'], $this->operacional($lixeira));
    }

    // ---- duas coletas sem medição no meio (cenário F) ---------------------------------------------------

    public function test_cenario_f_segunda_coleta_simulada_nao_registra_95_como_antes_mas_0_operacional(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-F', 'simulado');
        $this->leitura($instalacao, $this->antes('-1 hour'), 95, ['peso_kg' => '4.250']);

        $primeira = $this->coleta($lixeira)->assertCreated()->json('coleta');
        $this->assertSame(95, $primeira['ocupacao_antes']);
        $this->assertSame(4.25, $primeira['peso_antes_kg']);

        $this->travel(120)->seconds();
        $segunda = $this->coleta($lixeira)->assertCreated()->json('coleta');

        $this->assertSame(0, $segunda['ocupacao_antes'], 'a ocupação operacional antes da 2ª coleta já era 0 % (1ª coleta)');
        $this->assertNull($segunda['peso_antes_kg']);
        $this->assertSame(2, DB::table('coletas')->count());
        // A 1ª coleta (histórica) não foi reinterpretada.
        $this->assertSame(95, DB::table('coletas')->orderBy('id')->value('ocupacao_antes'));
        $this->assertSame(0, DB::table('alertas')->whereNull('resolvido_em')->count());
    }

    public function test_cenario_f_segunda_coleta_real_sem_medicao_e_recusada_e_nada_e_gravado(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('REAL-F', 'real');
        $this->leitura($instalacao, $this->antes('-1 hour'), 95);

        $this->coleta($lixeira)->assertCreated();
        $this->travel(120)->seconds();

        $erro = $this->coleta($lixeira)->assertStatus(422)->json('erro');
        $this->assertSame('sem_medicao_apos_coleta', $erro['codigo']);
        $this->assertSame(1, DB::table('coletas')->count());

        // Depois de UMA medição nova, a coleta é aceita e o snapshot é essa medição, não a antiga.
        $this->leitura($instalacao, '2026-11-03T14:01:00Z', 60);
        $this->travel(60)->seconds();
        $this->assertSame(60, $this->coleta($lixeira)->assertCreated()->json('coleta.ocupacao_antes'));
    }

    public function test_coleta_repetida_na_janela_e_idempotente_e_a_ocupacao_operacional_nao_muda(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-ID', 'simulado');
        $this->leitura($instalacao, $this->antes('-1 hour'), 95);

        $this->coleta($lixeira)->assertCreated();
        $antes = $this->operacional($lixeira);
        $this->coleta($lixeira, [], $this->adminA)->assertOk();

        $this->assertSame(1, DB::table('coletas')->count());
        $this->assertSame($antes, $this->operacional($lixeira));
    }

    // ---- sem leitura / sem coleta / REAL x SIMULADO / troca de dispositivo ------------------------------

    public function test_sem_leitura_e_sem_coleta(): void
    {
        $this->assertSame(['valor_pct' => null, 'base' => 'sem_leitura', 'referencia_em' => null], $this->operacional($this->lixeiraA));

        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-NC', 'simulado');
        $this->leitura($instalacao, $this->antes('-1 hour'), 42);
        $this->assertSame(['valor_pct' => 42, 'base' => 'medicao', 'referencia_em' => '2026-11-03T13:00:00.000Z'], $this->operacional($lixeira));
    }

    public function test_instalacao_substituida_so_zera_quando_os_dois_dispositivos_sao_simulados(): void
    {
        // (1) leitura do dispositivo REAL antigo; hoje há um simulado instalado: NÃO zera (fato físico).
        [$l1, $antigo] = $this->lixeiraDoTipo('TROCA-1', 'real');
        $this->leitura($antigo, $this->antes('-3 hours'), 90);
        $antigo->forceFill(['encerrada_em' => $this->antes('-2 hours')])->save();
        $this->dispositivoInstaladoEm($l1, 'DSP-TROCA-1-NOVO', 'simulado');
        DB::table('coletas')->insert(['lixeira_id' => $l1->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => $this->antes('-1 hour'), 'origem' => 'manual', 'ocupacao_antes' => 90]);
        $this->assertSame('anterior_a_coleta', $this->operacional($l1)['base']);

        // (2) leitura de dispositivo SIMULADO antigo; hoje há um REAL: também NÃO zera.
        [$l2, $antigo2] = $this->lixeiraDoTipo('TROCA-2', 'simulado');
        $this->leitura($antigo2, $this->antes('-3 hours'), 90);
        $antigo2->forceFill(['encerrada_em' => $this->antes('-2 hours')])->save();
        $this->dispositivoInstaladoEm($l2, 'DSP-TROCA-2-NOVO', 'real');
        DB::table('coletas')->insert(['lixeira_id' => $l2->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => $this->antes('-1 hour'), 'origem' => 'manual', 'ocupacao_antes' => 90]);
        $this->assertSame('anterior_a_coleta', $this->operacional($l2)['base']);

        // (3) os dois simulados (dispositivos diferentes): zera.
        [$l3, $antigo3] = $this->lixeiraDoTipo('TROCA-3', 'simulado');
        $this->leitura($antigo3, $this->antes('-3 hours'), 90);
        $antigo3->forceFill(['encerrada_em' => $this->antes('-2 hours')])->save();
        $this->dispositivoInstaladoEm($l3, 'DSP-TROCA-3-NOVO', 'simulado');
        DB::table('coletas')->insert(['lixeira_id' => $l3->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => $this->antes('-1 hour'), 'origem' => 'manual', 'ocupacao_antes' => 90]);
        $this->assertSame(['valor_pct' => 0, 'base' => 'coleta_simulada', 'referencia_em' => '2026-11-03T13:00:00.000Z'], $this->operacional($l3));

        // (4) sem dispositivo instalado: não confirmada.
        [$l4, $unico] = $this->lixeiraDoTipo('TROCA-4', 'simulado');
        $this->leitura($unico, $this->antes('-3 hours'), 90);
        $unico->forceFill(['encerrada_em' => $this->antes('-2 hours')])->save();
        DB::table('coletas')->insert(['lixeira_id' => $l4->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => $this->antes('-1 hour'), 'origem' => 'manual', 'ocupacao_antes' => 90]);
        $this->assertSame('anterior_a_coleta', $this->operacional($l4)['base']);
    }

    // ---- o que NÃO pode mudar -----------------------------------------------------------------------------

    public function test_a_coleta_simulada_nao_toca_a_conectividade_nem_o_ultimo_contato_nem_a_origem(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-CON', 'simulado', $this->antes('-3 hours'));
        $this->leitura($instalacao, $this->antes('-3 hours'), 95);
        $contatoAntes = DB::table('dispositivos')->where('id', $instalacao->dispositivo_id)->value('ultimo_contato_em');
        $dispositivosAntes = DB::table('dispositivos')->orderBy('id')->get()->all();

        $this->coleta($lixeira)->assertCreated();

        $d = $this->detalhe($lixeira);
        $this->assertSame('coleta_simulada', $d['ocupacao_operacional']['base']);
        $this->assertSame('offline', $d['instalacao_ativa']['dispositivo']['conectividade'], 'o zeramento NÃO é uma comunicação física');
        $this->assertSame('simulado', $d['origem']);
        $this->assertSame('2026-11-03T11:00:00.000Z', $d['instalacao_ativa']['dispositivo']['ultimo_contato_em']);
        $this->assertSame($contatoAntes, DB::table('dispositivos')->where('id', $instalacao->dispositivo_id)->value('ultimo_contato_em'));
        $this->assertEquals($dispositivosAntes, DB::table('dispositivos')->orderBy('id')->get()->all());
    }

    public function test_a_coleta_simulada_preserva_o_historico_de_leituras_e_alertas(): void
    {
        [$lixeira, $instalacao] = $this->lixeiraDoTipo('SIM-HIS', 'simulado');
        $this->medir($instalacao, $this->antes('-2 hours'), 50, 0);
        $this->medir($instalacao, $this->antes('-1 hour'), 95, 1);
        $leituras = DB::table('leituras')->orderBy('id')->get()->all();
        $abertosAntes = DB::table('alertas')->whereNull('resolvido_em')->count();
        $this->assertSame(2, $abertosAntes);

        $this->coleta($lixeira)->assertCreated();

        $this->assertEquals($leituras, DB::table('leituras')->orderBy('id')->get()->all(), 'nenhuma leitura criada, alterada ou apagada');
        $this->assertSame(['coleta', 'coleta'], DB::table('alertas')->orderBy('tipo')->pluck('motivo_resolucao')->all());
        $this->assertSame('normal', $this->detalhe($lixeira)['estado']);
    }

    public function test_outra_organizacao_nao_enxerga_nem_e_afetada(): void
    {
        [$lixeiraA, $instalacaoA] = $this->lixeiraDoTipo('ISO-A', 'simulado');
        $this->leitura($instalacaoA, $this->antes('-1 hour'), 95);
        $lixeiraB = $this->novaLixeira($this->orgB, 'ISO-B');
        $instalacaoB = $this->dispositivoInstaladoEm($lixeiraB, 'DSP-ISO-B', 'simulado', $this->antes('-3 hours'));
        $this->leitura($instalacaoB, $this->antes('-1 hour'), 60);

        $this->coleta($lixeiraA)->assertCreated();

        // O admin da B vê SÓ a lixeira dele, com a medição dele; a coleta da A não vaza nem altera a B.
        $daB = $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson('/api/v1/lixeiras?por_pagina=100')->assertOk()->json();
        $this->assertNotContains('ISO-A', array_column($daB['lixeiras'], 'codigo'));
        $this->assertSame(['valor_pct' => 60, 'base' => 'medicao', 'referencia_em' => '2026-11-03T13:00:00.000Z'], $this->itemDaLista($daB, 'ISO-B')['ocupacao_operacional']);
        $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson("/api/v1/lixeiras/{$lixeiraA->id}")->assertNotFound();
    }

    public function test_o_numero_de_consultas_da_listagem_nao_muda_com_coletas(): void
    {
        $this->adminA->loadMissing('organizacao');
        foreach (range(1, 6) as $i) {
            [$lixeira, $instalacao] = $this->lixeiraDoTipo(sprintf('QRY-%02d', $i), $i % 2 === 0 ? 'real' : 'simulado');
            $this->leitura($instalacao, $this->antes('-1 hour'), 10 * $i);
            DB::table('coletas')->insert(['lixeira_id' => $lixeira->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => $this->antes('-30 minutes'), 'origem' => 'manual', 'ocupacao_antes' => 10 * $i]);
        }

        DB::flushQueryLog();
        DB::enableQueryLog();
        $lista = $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras?por_pagina=100')->assertOk()->json();
        $consultas = count(DB::getQueryLog());
        DB::disableQueryLog();

        $bases = array_column(array_column($lista['lixeiras'], 'ocupacao_operacional'), 'base');
        $this->assertContains('coleta_simulada', $bases);
        $this->assertContains('anterior_a_coleta', $bases);
        $this->assertSame(7, $consultas, 'o campo novo não custa nenhuma consulta (mesmas 7 de antes)');
    }

    // ---- simulador manual -------------------------------------------------------------------------------

    public function test_o_simulador_mostra_a_ocupacao_operacional_e_continua_aceitando_leituras_depois_da_coleta(): void
    {
        [$lixeira] = $this->lixeiraDoTipo('SIM-MAN', 'simulado');

        $enviar = fn (int $pct) => $this->outroNavegador()->actingAs($this->adminA, 'web')->postJson("/api/v1/simulacao/lixeiras/{$lixeira->id}/leituras", ['ocupacao_pct' => $pct]);
        $item = fn () => collect($this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/simulacao/lixeiras')->assertOk()->json('lixeiras'))->firstWhere('id', $lixeira->id);

        $enviar(95)->assertCreated();
        $this->assertSame('medicao', $item()['ocupacao_operacional']['base']);

        $this->travel(5)->seconds();
        $this->coleta($lixeira, [], $this->adminA)->assertCreated();
        $this->assertSame(0, $item()['ocupacao_operacional']['valor_pct']);
        $this->assertSame('coleta_simulada', $item()['ocupacao_operacional']['base']);
        $this->assertSame(95, $item()['ultima_leitura']['ocupacao_pct'], 'a última leitura segue sendo a medição');

        // Proteção da Etapa 34 mantida: no mesmo instante da coleta a leitura seria retroativa.
        $enviar(40)->assertStatus(409);

        $this->travel(2)->seconds();
        $enviar(40)->assertCreated();
        $this->assertSame(['medicao', 40], [$item()['ocupacao_operacional']['base'], $item()['ocupacao_operacional']['valor_pct']]);
    }
}
