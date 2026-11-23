<?php

namespace Tests\Unit;

use App\Models\Lixeira;
use App\Services\AlertaService;
use App\Services\SimulacaoManual;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Funções PURAS do simulador manual (Etapa 30), sem banco: a conversão ocupação → distância (a inversa de
 * Lixeira::ocupacaoPara), o passo mínimo e a contagem de leituras seguidas do debounce.
 */
class SimulacaoConversaoTest extends TestCase
{
    private function lixeira(int $altura, int $zona): Lixeira
    {
        return (new Lixeira)->forceFill(['altura_util_mm' => $altura, 'zona_morta_mm' => $zona]);
    }

    /** @return array<string, array{0: int, 1: int, 2: array<int, int>}> altura, zona, ocupação => distância esperada */
    public static function geometriasDeReferencia(): array
    {
        return [
            'Pequeno 260/20' => [260, 20, [0 => 260, 50 => 140, 70 => 92, 90 => 44, 95 => 32, 100 => 20]],
            'Médio 380/20' => [380, 20, [0 => 380, 50 => 200, 70 => 128, 90 => 56, 95 => 38, 100 => 20]],
            'Grande 520/20' => [520, 20, [0 => 520, 50 => 270, 70 => 170, 90 => 70, 95 => 45, 100 => 20]],
        ];
    }

    /** @param array<int, int> $esperadas */
    #[DataProvider('geometriasDeReferencia')]
    public function test_distancias_das_geometrias_de_referencia(int $altura, int $zona, array $esperadas): void
    {
        $lixeira = $this->lixeira($altura, $zona);

        foreach ($esperadas as $ocupacao => $distancia) {
            $this->assertSame($distancia, $lixeira->distanciaPara($ocupacao), "{$ocupacao} %");
            $this->assertSame($ocupacao, $lixeira->ocupacaoPara($distancia), "ida e volta de {$ocupacao} %");
        }
    }

    /** Com curso útil (altura − zona morta) >= 100 mm, TODO percentual inteiro volta exato. */
    public function test_ida_e_volta_e_exata_para_todo_percentual_quando_o_curso_util_tem_100_mm_ou_mais(): void
    {
        foreach ([20, 0] as $zona) {
            for ($curso = 100; $curso <= 1000; $curso++) {
                $lixeira = $this->lixeira($curso + $zona, $zona);

                for ($p = 0; $p <= 100; $p++) {
                    if ($lixeira->ocupacaoPara($lixeira->distanciaPara($p)) !== $p || ! $lixeira->ocupacaoExataPara($p)) {
                        $this->fail("curso {$curso}, zona {$zona}: {$p} % não volta exato.");
                    }
                }
            }
        }
        $this->assertTrue(true);
    }

    /**
     * Abaixo de 100 mm de curso alguns percentuais NÃO EXISTEM (cada milímetro vale mais de 1 ponto): a volta
     * só falha quando nenhuma distância inteira dá o percentual, e a interface precisa dizer "aproximada".
     */
    public function test_com_menos_de_100_mm_de_curso_so_falha_quando_o_percentual_e_inalcancavel(): void
    {
        for ($curso = 1; $curso <= 99; $curso++) {
            $lixeira = $this->lixeira($curso + 20, 20);

            for ($p = 0; $p <= 100; $p++) {
                $alcancavel = false;
                for ($d = 20; $d <= $curso + 20 && ! $alcancavel; $d++) {
                    $alcancavel = $lixeira->ocupacaoPara($d) === $p;
                }

                if ($alcancavel !== $lixeira->ocupacaoExataPara($p)) {
                    $this->fail("curso {$curso}, {$p} %: alcançável={$alcancavel}, exata=".var_export($lixeira->ocupacaoExataPara($p), true));
                }
            }
        }
        $this->assertTrue(true); // só falha dentro dos laços
    }

    public function test_exemplo_de_percentual_inalcancavel(): void
    {
        $lixeira = $this->lixeira(119, 20); // curso de 99 mm

        $this->assertSame(70, $lixeira->distanciaPara(50)); // 119 − 49,5 = 69,5 → 70 (meio-ponto sobe)
        $this->assertSame(49, $lixeira->ocupacaoPara(70));  // pediu 50, grava 49 (69 mm daria 51: nenhum dá 50)
        $this->assertSame(51, $lixeira->ocupacaoPara(69));
        $this->assertFalse($lixeira->ocupacaoExataPara(50));
        $this->assertTrue($lixeira->ocupacaoExataPara(49));
    }

    public function test_resolucao_e_o_passo_minimo_em_pontos_por_milimetro(): void
    {
        $this->assertSame(0.42, $this->lixeira(260, 20)->resolucaoPct());  // 100 / 240
        $this->assertSame(1.01, $this->lixeira(119, 20)->resolucaoPct());  // 100 / 99
        $this->assertSame(1.0, $this->lixeira(120, 20)->resolucaoPct());   // 100 / 100
    }

    /** A extremidade 0 % vai ao nível da altura útil (vazia) e 100 % à zona morta (cheia): nunca fora da faixa física. */
    public function test_extremidades_ficam_dentro_da_faixa_fisica(): void
    {
        $lixeira = $this->lixeira(260, 20);

        $this->assertSame(260, $lixeira->distanciaPara(0));
        $this->assertSame(20, $lixeira->distanciaPara(100));
    }

    /** O namespace da simulação manual não se encontra com o boot_count do histórico simulado anterior (derivado do relógio, simulador Python removido). */
    public function test_namespace_de_boot_count_fica_acima_de_qualquer_boot_count_historico_por_decadas(): void
    {
        $epoca = CarbonImmutable::parse('2026-01-01T00:00:00Z')->getTimestamp();

        foreach (['2026-11-16', '2030-01-01', '2050-01-01', '2080-01-01'] as $dia) {
            $historico = CarbonImmutable::parse("{$dia}T00:00:00Z")->getTimestamp() - $epoca;

            $this->assertLessThan(SimulacaoManual::BOOT_COUNT, $historico, "Histórico em {$dia}");
        }

        $this->assertLessThanOrEqual(2_147_483_647, SimulacaoManual::BOOT_COUNT); // cabe no INTEGER da coluna
    }

    /** @return array<string, array{0: list<int>, 1: array{acima: int, abaixo: int}}> */
    public static function sequencias(): array
    {
        // limiares 90 (abre) e 85 (fecha); ocupações da MAIS RECENTE para a mais antiga.
        return [
            'nenhuma leitura' => [[], ['acima' => 0, 'abaixo' => 0]],
            'uma acima' => [[95], ['acima' => 1, 'abaixo' => 0]],
            'duas acima seguidas' => [[95, 92], ['acima' => 2, 'abaixo' => 0]],
            'três acima' => [[91, 99, 90], ['acima' => 3, 'abaixo' => 0]],
            'uma abaixo quebra a sequência' => [[95, 50, 95], ['acima' => 1, 'abaixo' => 0]],
            'abaixo do fechamento seguidas' => [[10, 20, 30], ['acima' => 0, 'abaixo' => 3]],
            'entre fechamento e abertura não conta para nenhum' => [[87, 88, 89], ['acima' => 0, 'abaixo' => 0]],
            'exatamente no limiar de abertura conta (>=)' => [[90, 90, 90], ['acima' => 3, 'abaixo' => 0]],
            'exatamente no limiar de fechamento NÃO conta como abaixo (<)' => [[85, 10, 10], ['acima' => 0, 'abaixo' => 0]],
            'nunca passa de N' => [[95, 95, 95, 95], ['acima' => 3, 'abaixo' => 0]],
        ];
    }

    /** @param list<int> $recentesPrimeiro @param array{acima: int, abaixo: int} $esperado */
    #[DataProvider('sequencias')]
    public function test_contagem_de_leituras_seguidas_usa_os_mesmos_predicados_do_debounce(array $recentesPrimeiro, array $esperado): void
    {
        $this->assertSame($esperado, AlertaService::seguidas($recentesPrimeiro, 90, 85));
    }
}
