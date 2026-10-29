<?php

namespace Tests\Feature;

use App\Models\Leitura;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Regras de negócio da telemetria chamando o TelemetriaService direto, sem rota
 * (contrato §5, §7, §8 e §9). O formato HTTP fica em Api/TelemetriaApiTest.
 *
 * Instantes gravados são conferidos contra literais ISO com "Z" interpretados pelo
 * PostgreSQL (mesmo método do FusoHorarioTest), e não contra a serialização do Laravel.
 */
class TelemetriaServiceTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
    }

    private function gravadaEm(string $coluna, int $sequencia, string $instanteIso): bool
    {
        return Leitura::where('instalacao_id', $this->instalacao->id)
            ->where('sequencia', $sequencia)
            ->whereRaw("{$coluna} = ?::timestamptz", [$instanteIso])
            ->exists();
    }

    private function erroDo(array $resultado, int $indice): array
    {
        $erro = $resultado['resultados'][$indice]['erro'];

        return ['codigo' => $erro['codigo'], 'campos' => array_keys((array) $erro['detalhes'])];
    }

    private function linhaCompleta(int $sequencia, int $distancia): array
    {
        return [
            'instalacao_id' => $this->instalacao->id,
            'medido_em' => '2026-10-10T14:30:00Z',
            'recebido_em' => self::AGORA,
            'boot_count' => 1,
            'sequencia' => $sequencia,
            'distancia_mm' => $distancia,
            'rssi' => -67,
            'ocupacao_pct' => 50,
        ];
    }

    // ---------------------------------------------------------------- insertOrIgnoreReturning

    /**
     * Toda a distinção aceita × duplicada depende disto: se o RETURNING devolvesse também
     * a linha em conflito, a resposta diria "aceita" para uma duplicata sem gerar erro.
     */
    public function test_insert_or_ignore_returning_nao_devolve_linha_duplicada(): void
    {
        DB::table('leituras')->insert($this->linhaCompleta(0, 100));

        $retorno = DB::table('leituras')->insertOrIgnoreReturning(
            [$this->linhaCompleta(0, 999), $this->linhaCompleta(1, 100)],
            ['boot_count', 'sequencia'],
            ['instalacao_id', 'boot_count', 'sequencia'],
        );

        $this->assertSame([[1, 1]], $retorno->map(fn ($l) => [$l->boot_count, $l->sequencia])->all());
        $this->assertSame(100, Leitura::where('sequencia', 0)->value('distancia_mm'));
    }

    public function test_insert_or_ignore_returning_com_a_mesma_chave_duas_vezes_devolve_uma_linha(): void
    {
        $retorno = DB::table('leituras')->insertOrIgnoreReturning(
            [$this->linhaCompleta(0, 100), $this->linhaCompleta(0, 999)],
            ['distancia_mm'],
            ['instalacao_id', 'boot_count', 'sequencia'],
        );

        $this->assertSame([100], $retorno->pluck('distancia_mm')->all());
        $this->assertSame(1, Leitura::count());
    }

    // ---------------------------------------------------------------- validação dos itens

    public static function camposObrigatorios(): array
    {
        return [
            'boot_count' => ['boot_count'],
            'sequencia' => ['sequencia'],
            'distancia_mm' => ['distancia_mm'],
            'rssi' => ['rssi'],
        ];
    }

    #[DataProvider('camposObrigatorios')]
    public function test_item_sem_campo_obrigatorio_e_rejeitado(string $campo): void
    {
        $resultado = $this->processar([Arr::except($this->leitura(), $campo)]);

        $this->assertSame(['rejeitada'], $this->statusDos($resultado));
        $this->assertSame(['codigo' => 'validacao_falhou', 'campos' => [$campo]], $this->erroDo($resultado, 0));
        $this->assertSame(0, Leitura::count());
    }

    public static function valoresInvalidos(): array
    {
        return [
            'distancia como texto' => ['distancia_mm', '412'],
            'distancia negativa' => ['distancia_mm', -1],
            'distancia acima de 10000' => ['distancia_mm', 10001],
            'distancia decimal' => ['distancia_mm', 41.5],
            'rssi positivo' => ['rssi', 1],
            'rssi abaixo de -127' => ['rssi', -128],
            'boot_count zero' => ['boot_count', 0],
            'boot_count acima de INTEGER' => ['boot_count', 2147483648],
            'boot_count booleano' => ['boot_count', true],
            'sequencia negativa' => ['sequencia', -1],
            'sequencia acima de INTEGER' => ['sequencia', 2147483648],
            'desvio acima de SMALLINT' => ['distancia_desvio_mm', 32768],
            'rejeitadas negativo' => ['leituras_rejeitadas', -1],
            'peso_raw acima de INTEGER' => ['peso_raw', 2147483648],
            'peso_raw nulo' => ['peso_raw', null],
            'temperatura acima de 125' => ['temperatura_c', 125.1],
            'temperatura como texto' => ['temperatura_c', '27.4'],
        ];
    }

    #[DataProvider('valoresInvalidos')]
    public function test_valor_fora_da_faixa_ou_do_tipo_e_rejeitado(string $campo, mixed $valor): void
    {
        $resultado = $this->processar([$this->leitura([$campo => $valor])]);

        $this->assertSame(['codigo' => 'validacao_falhou', 'campos' => [$campo]], $this->erroDo($resultado, 0));
    }

    public function test_item_que_nao_e_objeto_e_rejeitado_sem_derrubar_o_lote(): void
    {
        $resultado = $this->processar([42, [1, 2], $this->leitura()]);

        $this->assertSame(['rejeitada', 'rejeitada', 'aceita'], $this->statusDos($resultado));
        $this->assertSame(['codigo' => 'validacao_falhou', 'campos' => ['leitura']], $this->erroDo($resultado, 0));
    }

    public function test_item_rejeitado_ecoa_boot_count_e_sequencia_so_quando_sao_inteiros(): void
    {
        $resultado = $this->processar([
            Arr::except($this->leitura(['sequencia' => 7]), 'boot_count'),
            $this->leitura(['boot_count' => '3', 'distancia_mm' => -1]),
        ]);

        $this->assertNull($resultado['resultados'][0]['boot_count']);
        $this->assertSame(7, $resultado['resultados'][0]['sequencia']);
        $this->assertNull($resultado['resultados'][1]['boot_count']);
        $this->assertSame(0, $resultado['resultados'][1]['sequencia']);
    }

    public function test_mensagens_de_validacao_em_portugues_com_o_nome_real_do_campo(): void
    {
        $resultado = $this->processar([$this->leitura(['distancia_mm' => -1])]);

        $this->assertSame(
            ['O campo distancia_mm deve estar entre 0 e 10000.'],
            $resultado['resultados'][0]['erro']['detalhes']->distancia_mm
        );
    }

    // ---------------------------------------------------------------- idempotência

    public function test_reenvio_do_lote_inteiro_devolve_duplicada_e_nao_grava_de_novo(): void
    {
        $lote = [
            $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:00:00Z']),
            $this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:15:00Z']),
            $this->leitura(['sequencia' => 2, 'medido_em' => '2026-10-10T14:30:00Z']),
        ];

        $this->assertSame(['aceita', 'aceita', 'aceita'], $this->statusDos($this->processar($lote)));

        $reenvio = $this->processar($lote);

        $this->assertSame(['duplicada', 'duplicada', 'duplicada'], $this->statusDos($reenvio));
        $this->assertSame(['recebidas' => 3, 'aceitas' => 0, 'duplicadas' => 3, 'rejeitadas' => 0], $reenvio['resumo']);
        $this->assertSame(3, Leitura::count());
    }

    public function test_duplicata_com_valores_diferentes_preserva_o_primeiro_registro(): void
    {
        $this->processar([$this->leitura(['distancia_mm' => 140])]);

        $resultado = $this->processar([$this->leitura(['distancia_mm' => 20, 'rssi' => -90])]);

        $this->assertSame(['duplicada'], $this->statusDos($resultado));
        $leitura = Leitura::sole();
        $this->assertSame(140, $leitura->distancia_mm);
        $this->assertSame(50, $leitura->ocupacao_pct);
        $this->assertSame(-67, $leitura->rssi);
    }

    public function test_duplicata_preserva_o_recebido_em_original(): void
    {
        $this->processar([$this->leitura()]);

        $this->travelTo(now()->addMinutes(9));
        $this->assertSame(['duplicada'], $this->statusDos($this->processar([$this->leitura()])));

        $this->assertTrue($this->gravadaEm('recebido_em', 0, self::AGORA));
    }

    public function test_mesma_chave_duas_vezes_no_lote_a_primeira_do_envio_vence(): void
    {
        $resultado = $this->processar([
            $this->leitura(['distancia_mm' => 140, 'medido_em' => '2026-10-10T14:30:00Z']),
            $this->leitura(['distancia_mm' => 20, 'medido_em' => '2026-10-10T14:00:00Z']),
        ]);

        $this->assertSame(['aceita', 'duplicada'], $this->statusDos($resultado));
        $this->assertSame(140, Leitura::sole()->distancia_mm);
    }

    public function test_duplicata_no_lote_de_um_item_rejeitado_nao_conta(): void
    {
        $resultado = $this->processar([
            $this->leitura(['distancia_mm' => -1]),
            $this->leitura(['distancia_mm' => 140]),
        ]);

        $this->assertSame(['rejeitada', 'aceita'], $this->statusDos($resultado));
    }

    // ---------------------------------------------------------------- derivados

    public static function ocupacoes(): array
    {
        // Lixeira do seeder: altura_util_mm = 260, zona_morta_mm = 20 (denominador 240).
        return [
            'vazia (distância = altura útil)' => [260, 0],
            'intermediária' => [140, 50],
            'cheia (distância = zona morta)' => [20, 100],
            'abaixo da zona morta' => [5, 100],
            'zero mm' => [0, 100],
            'acima da altura útil' => [9000, 0],
        ];
    }

    #[DataProvider('ocupacoes')]
    public function test_ocupacao_e_calculada_e_distancia_gravada_sem_alteracao(int $distancia, int $ocupacao): void
    {
        $this->processar([$this->leitura(['distancia_mm' => $distancia])]);

        $leitura = Leitura::sole();
        $this->assertSame($ocupacao, $leitura->ocupacao_pct);
        $this->assertSame($distancia, $leitura->distancia_mm);
    }

    public function test_ocupacao_e_peso_do_payload_sao_ignorados(): void
    {
        $this->processar([$this->leitura(['ocupacao_pct' => 99, 'peso_kg' => 5.5])]);

        $leitura = Leitura::sole();
        $this->assertSame(50, $leitura->ocupacao_pct);
        $this->assertNull($leitura->peso_kg);
    }

    public static function pesos(): array
    {
        $calibrada = ['peso_offset' => 1000, 'peso_escala' => 2000];

        return [
            'cálculo válido' => [$calibrada, 5000, '2.000'],
            'meio-ponto sobe' => [$calibrada, 1001, '0.001'],
            'negativo vira 0' => [$calibrada, 0, '0.000'],
            'escala negativa vira 0' => [['peso_offset' => 0, 'peso_escala' => -2000], 5000, '0.000'],
            'acima de 999,999 vira NULL' => [$calibrada, 1000 + 2000 * 1000, null],
            'sem peso_raw' => [$calibrada, null, null],
            'sem offset' => [['peso_escala' => 2000], 5000, null],
            'sem escala' => [['peso_offset' => 1000], 5000, null],
            'sem calibração' => [[], 5000, null],
        ];
    }

    #[DataProvider('pesos')]
    public function test_peso_calculado_e_peso_raw_preservado(array $calibracao, ?int $pesoRaw, ?string $pesoKg): void
    {
        $this->instalacao->update($calibracao);
        $item = $pesoRaw === null ? $this->leitura() : $this->leitura(['peso_raw' => $pesoRaw]);

        $this->assertSame(['aceita'], $this->statusDos($this->processar([$item])));

        $leitura = Leitura::sole();
        $this->assertSame($pesoKg, $leitura->peso_kg);
        $this->assertSame($pesoRaw, $leitura->peso_raw);
    }

    public function test_temperatura_e_arredondada_para_uma_casa_e_opcionais_sao_gravados(): void
    {
        $this->processar([$this->leitura([
            'temperatura_c' => 27.45,
            'distancia_desvio_mm' => 4,
            'leituras_rejeitadas' => 2,
        ])]);

        $leitura = Leitura::sole();
        $this->assertSame('27.5', $leitura->temperatura_c);
        $this->assertSame(4, $leitura->distancia_desvio_mm);
        $this->assertSame(2, $leitura->leituras_rejeitadas);
    }

    public function test_opcionais_omitidos_usam_null_e_o_default_zero(): void
    {
        $this->processar([$this->leitura()]);

        $leitura = Leitura::sole();
        $this->assertNull($leitura->temperatura_c);
        $this->assertNull($leitura->distancia_desvio_mm);
        $this->assertNull($leitura->peso_raw);
        $this->assertSame(0, $leitura->leituras_rejeitadas);
    }

    // ---------------------------------------------------------------- tempo

    public function test_modo_a_grava_o_instante_absoluto_e_o_recebido_em_do_servidor(): void
    {
        $this->processar([$this->leitura(['medido_em' => '2026-10-10T14:30:00Z'])]);

        $this->assertTrue($this->gravadaEm('medido_em', 0, '2026-10-10T14:30:00Z'));
        $this->assertTrue($this->gravadaEm('recebido_em', 0, self::AGORA));
    }

    public function test_modo_a_preserva_fracoes_de_segundo(): void
    {
        $this->processar([$this->leitura(['medido_em' => '2026-10-10T14:30:00.123456Z'])]);

        $this->assertTrue($this->gravadaEm('medido_em', 0, '2026-10-10T14:30:00.123456Z'));
    }

    public function test_modo_b_calcula_medido_em_a_partir_do_uptime(): void
    {
        // recebido_em 14:31:00; medido 60 s e 60,5 s antes do envio.
        $this->processar([
            Arr::except($this->leitura(['sequencia' => 0, 'uptime_ms' => 540000]), 'medido_em'),
            Arr::except($this->leitura(['sequencia' => 1, 'uptime_ms' => 539500]), 'medido_em'),
        ], ['uptime_envio_ms' => 600000]);

        $this->assertTrue($this->gravadaEm('medido_em', 0, '2026-10-10T14:30:00Z'));
        $this->assertTrue($this->gravadaEm('medido_em', 1, '2026-10-10T14:29:59.5Z'));
    }

    public static function temposEstruturalmenteInvalidos(): array
    {
        return [
            'nenhum dos dois' => [['medido_em' => null], [], 'medido_em'],
            'os dois' => [['uptime_ms' => 1000], ['uptime_envio_ms' => 2000], 'medido_em'],
            'uptime sem uptime_envio_ms' => [['medido_em' => null, 'uptime_ms' => 1000], [], 'uptime_ms'],
            'uptime maior que o envio' => [['medido_em' => null, 'uptime_ms' => 2001], ['uptime_envio_ms' => 2000], 'uptime_ms'],
            'uptime negativo' => [['medido_em' => null, 'uptime_ms' => -1], ['uptime_envio_ms' => 2000], 'uptime_ms'],
            'offset -03:00' => [['medido_em' => '2026-10-10T11:30:00-03:00'], [], 'medido_em'],
            'offset +00:00' => [['medido_em' => '2026-10-10T14:30:00+00:00'], [], 'medido_em'],
            'sem fuso' => [['medido_em' => '2026-10-10T14:30:00'], [], 'medido_em'],
            'só a data' => [['medido_em' => '2026-10-10'], [], 'medido_em'],
            'mais de 6 casas' => [['medido_em' => '2026-10-10T14:30:00.1234567Z'], [], 'medido_em'],
            'data inexistente' => [['medido_em' => '2026-02-30T14:30:00Z'], [], 'medido_em'],
            'hora inexistente' => [['medido_em' => '2026-10-10T24:00:00Z'], [], 'medido_em'],
            'medido_em numérico' => [['medido_em' => 1760106600], [], 'medido_em'],
        ];
    }

    /** null em $campos significa "remover o campo do item". */
    #[DataProvider('temposEstruturalmenteInvalidos')]
    public function test_tempo_estruturalmente_invalido_e_rejeitado_com_validacao_falhou(array $campos, array $envelope, string $campoDoErro): void
    {
        $item = $this->leitura();

        foreach ($campos as $campo => $valor) {
            if ($valor === null) {
                unset($item[$campo]);
            } else {
                $item[$campo] = $valor;
            }
        }

        $resultado = $this->processar([$item], $envelope);

        $this->assertSame(['codigo' => 'validacao_falhou', 'campos' => [$campoDoErro]], $this->erroDo($resultado, 0));
    }

    public static function plausibilidadeReal(): array
    {
        // AGORA = 2026-10-10T14:31:00Z. Limites inclusivos: [AGORA − 30 dias, AGORA + 5 min].
        return [
            'exatamente 30 dias antes' => ['2026-09-10T14:31:00Z', 'aceita'],
            '1 µs antes do limite retroativo' => ['2026-09-10T14:30:59.999999Z', 'rejeitada'],
            'exatamente 5 min depois' => ['2026-10-10T14:36:00Z', 'aceita'],
            '1 µs depois do limite futuro' => ['2026-10-10T14:36:00.000001Z', 'rejeitada'],
            '70 dias antes' => ['2026-08-01T00:00:00Z', 'rejeitada'],
            'relógio de 1970' => ['1970-01-01T00:00:10Z', 'rejeitada'],
        ];
    }

    #[DataProvider('plausibilidadeReal')]
    public function test_limites_temporais_do_dispositivo_real(string $medidoEm, string $status): void
    {
        $resultado = $this->processar([$this->leitura(['medido_em' => $medidoEm])]);

        $this->assertSame([$status], $this->statusDos($resultado));

        if ($status === 'rejeitada') {
            $this->assertSame(['codigo' => 'tempo_invalido', 'campos' => ['medido_em']], $this->erroDo($resultado, 0));
        }
    }

    public function test_limite_retroativo_do_modo_b_e_inclusivo(): void
    {
        $trintaDiasMs = 30 * 24 * 3600 * 1000;
        $item = fn (int $sequencia) => Arr::except($this->leitura(['sequencia' => $sequencia, 'uptime_ms' => 0]), 'medido_em');

        $noLimite = $this->processar([$item(0)], ['uptime_envio_ms' => $trintaDiasMs]);
        $alem = $this->processar([$item(1)], ['uptime_envio_ms' => $trintaDiasMs + 1]);
        $absurdo = $this->processar([$item(2)], ['uptime_envio_ms' => PHP_INT_MAX]);

        $this->assertSame(['aceita'], $this->statusDos($noLimite));
        $this->assertTrue($this->gravadaEm('medido_em', 0, '2026-09-10T14:31:00Z'));
        $this->assertSame(['codigo' => 'tempo_invalido', 'campos' => ['uptime_ms']], $this->erroDo($alem, 0));
        $this->assertSame(['codigo' => 'tempo_invalido', 'campos' => ['uptime_ms']], $this->erroDo($absurdo, 0));
    }

    public static function plausibilidadeSimulado(): array
    {
        return [
            'exatamente 2025-01-01' => ['2025-01-01T00:00:00Z', 'aceita'],
            '1 µs antes de 2025' => ['2024-12-31T23:59:59.999999Z', 'rejeitada'],
            '70 dias antes (rejeitado para real)' => ['2026-08-01T00:00:00Z', 'aceita'],
            'exatamente 5 min depois' => ['2026-10-10T14:36:00Z', 'aceita'],
            '1 µs depois do limite futuro' => ['2026-10-10T14:36:00.000001Z', 'rejeitada'],
        ];
    }

    #[DataProvider('plausibilidadeSimulado')]
    public function test_limites_temporais_do_dispositivo_simulado(string $medidoEm, string $status): void
    {
        $this->dispositivo->update(['tipo' => 'simulado']);

        $resultado = $this->processar([$this->leitura(['medido_em' => $medidoEm])]);

        $this->assertSame([$status], $this->statusDos($resultado));

        if ($status === 'rejeitada') {
            $this->assertSame(['codigo' => 'tempo_invalido', 'campos' => ['medido_em']], $this->erroDo($resultado, 0));
        }
    }

    public function test_itens_sao_gravados_em_ordem_crescente_de_medido_em(): void
    {
        $this->processar([
            $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z']),
            $this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:10:00Z']),
            $this->leitura(['sequencia' => 2, 'medido_em' => '2026-10-10T14:20:00Z']),
        ]);

        $this->assertSame([1, 2, 0], Leitura::orderBy('id')->pluck('sequencia')->all());
    }

    // ---------------------------------------------------------------- dispositivo: rssi e firmware

    private function rssiAtual(): ?int
    {
        return $this->dispositivo->fresh()->rssi;
    }

    public function test_primeira_leitura_aceita_preenche_o_rssi(): void
    {
        $this->assertNull($this->rssiAtual());

        $this->processar([$this->leitura(['rssi' => -67])]);

        $this->assertSame(-67, $this->rssiAtual());
    }

    public function test_rssi_atualiza_com_leitura_mais_recente(): void
    {
        $this->processar([$this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:00:00Z', 'rssi' => -70])]);
        $this->processar([$this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:30:00Z', 'rssi' => -60])]);

        $this->assertSame(-60, $this->rssiAtual());
    }

    public function test_rssi_nao_atualiza_com_leitura_retroativa_nem_com_o_mesmo_instante(): void
    {
        $this->processar([$this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z', 'rssi' => -60])]);
        $this->processar([$this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:00:00Z', 'rssi' => -80])]);
        $this->processar([$this->leitura(['sequencia' => 2, 'medido_em' => '2026-10-10T14:30:00Z', 'rssi' => -90])]);

        $this->assertSame(-60, $this->rssiAtual());
        $this->assertSame(3, Leitura::count());
    }

    public function test_rssi_nao_atualiza_com_duplicada_nem_rejeitada(): void
    {
        $this->processar([$this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:00:00Z', 'rssi' => -70])]);

        // Mais recentes que 14:00, mas uma é duplicada e as outras rejeitadas.
        $resultado = $this->processar([
            $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z', 'rssi' => -50]),
            $this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:30:00Z', 'rssi' => -51, 'distancia_mm' => -1]),
            $this->leitura(['sequencia' => 2, 'medido_em' => '2026-10-10T15:00:00Z', 'rssi' => -52]),
        ]);

        $this->assertSame(['duplicada', 'rejeitada', 'rejeitada'], $this->statusDos($resultado));
        $this->assertSame(-70, $this->rssiAtual());
    }

    public function test_rssi_do_lote_vem_da_aceita_de_maior_medido_em(): void
    {
        $this->processar([
            $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z', 'rssi' => -50]),
            $this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:10:00Z', 'rssi' => -80]),
        ]);

        $this->assertSame(-50, $this->rssiAtual());
    }

    public function test_rssi_compara_com_leituras_de_todas_as_instalacoes_do_dispositivo(): void
    {
        // Instalação anterior (encerrada) do MESMO dispositivo, com leitura às 14:20.
        $antiga = $this->instalacao;
        $antiga->update(['encerrada_em' => now()->subDay()]);
        DB::table('leituras')->insert(array_merge($this->linhaCompleta(0, 140), ['medido_em' => '2026-10-10T14:20:00Z']));
        $this->instalacao = $this->instalar($this->dispositivo);
        $this->dispositivo->update(['rssi' => -70]);

        $resultado = $this->processar([$this->leitura(['medido_em' => '2026-10-10T14:10:00Z', 'rssi' => -40])]);

        $this->assertSame(['aceita'], $this->statusDos($resultado));
        $this->assertSame(-70, $this->rssiAtual());
    }

    public function test_firmware_do_envelope_atualiza_o_dispositivo_sem_mexer_em_updated_at(): void
    {
        $updatedAntes = $this->dispositivo->fresh()->updated_at;
        $this->travelTo(now()->addMinute());

        $this->processar([$this->leitura()], ['firmware' => '0.3.1']);

        $depois = $this->dispositivo->fresh();
        $this->assertSame('0.3.1', $depois->firmware);
        $this->assertSame(-67, $depois->rssi);
        $this->assertTrue($depois->updated_at->equalTo($updatedAntes));
    }

    public function test_firmware_atualiza_mesmo_com_todos_os_itens_rejeitados(): void
    {
        $this->processar([$this->leitura(['distancia_mm' => -1])], ['firmware' => '0.3.1']);

        $this->assertSame('0.3.1', $this->dispositivo->fresh()->firmware);
        $this->assertNull($this->rssiAtual());
    }

    public function test_sem_firmware_no_envelope_o_firmware_nao_muda(): void
    {
        $this->processar([$this->leitura()]);

        $this->assertSame('teste', $this->dispositivo->fresh()->firmware);
    }

    // ---------------------------------------------------------------- fallback de persistência

    /**
     * Simula um bug do backend: um CHECK que a validação em PHP não conhece. É criado dentro
     * da transação do teste (RefreshDatabase) e desfeito no rollback; o schema real não muda.
     */
    public function test_falha_do_banco_cai_para_item_a_item_e_rejeita_so_o_item_problematico(): void
    {
        DB::statement('ALTER TABLE leituras ADD CONSTRAINT chk_teste_fallback CHECK (distancia_mm <> 777)');
        Log::spy();

        $resultado = $this->processar([
            $this->leitura(['sequencia' => 0]),
            $this->leitura(['sequencia' => 1, 'distancia_mm' => 777]),
            $this->leitura(['sequencia' => 2]),
        ]);

        $this->assertSame(['aceita', 'rejeitada', 'aceita'], $this->statusDos($resultado));
        $this->assertSame(['codigo' => 'erro_persistencia', 'campos' => []], $this->erroDo($resultado, 1));
        $this->assertSame([0, 2], Leitura::orderBy('sequencia')->pluck('sequencia')->all());
        $this->assertSame(-67, $this->rssiAtual());
        // Um registro do lote recusado e um do item problemático.
        Log::shouldHaveReceived('error')->twice();
    }
}
