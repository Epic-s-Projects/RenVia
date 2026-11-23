<?php

namespace Tests\Unit;

use App\Models\Lixeira;
use App\Services\AlertaService;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Lógica dos alertas de nível (CLAUDE.md §12) sem banco e sem HTTP: Lixeira::limiaresDeNivel()
 * e AlertaService::transicoes(). As leituras são só {id, ocupacao_pct}; o id é a posição no
 * lote, começando em 1, para que "@3" signifique "na 3ª leitura".
 *
 * Etapa 34: UMA leitura abre e UMA leitura fecha (a regra antiga exigia 3 seguidas). A histerese
 * continua: entre "fecha" e "abre" o estado não muda. A fronteira temporal (leituras retroativas e
 * coletas) NÃO é desta função: está em AlertaService::avaliar(), testada em Feature/AlertaServiceTest.
 *
 * Cada operação é resumida como [tipo, id da abertura, id do fechamento]; null na abertura =
 * fecha um alerta que já estava aberto antes do lote; null no fechamento = continua aberto.
 */
class AlertaTransicoesTest extends TestCase
{
    private const AMBOS = ['nivel_atencao' => true, 'nivel_critico' => true];

    private const SO_ATENCAO = ['nivel_atencao' => true];

    private static function limiares(int $atencao = 70, int $critico = 90, int $histerese = 5): array
    {
        return (new Lixeira([
            'limiar_atencao' => $atencao,
            'limiar_critico' => $critico,
            'histerese_pct' => $histerese,
        ]))->limiaresDeNivel();
    }

    /** @return list<array{id: int, ocupacao_pct: int}> */
    private static function leituras(array $ocupacoes, int $primeiroId = 1): array
    {
        $leituras = [];

        foreach (array_values($ocupacoes) as $i => $ocupacao) {
            $leituras[] = ['id' => $primeiroId + $i, 'ocupacao_pct' => $ocupacao];
        }

        return $leituras;
    }

    private static function resumo(array $operacoes): array
    {
        return array_map(fn (array $op) => [$op['tipo'], $op['abertura']['id'] ?? null, $op['fechamento']['id'] ?? null], $operacoes);
    }

    private static function rodar(array $ocupacoes, array $abertos = [], ?array $limiares = null): array
    {
        return self::resumo(AlertaService::transicoes($limiares ?? self::limiares(), $abertos, self::leituras($ocupacoes)));
    }

    // ---------------------------------------------------------------- limiaresDeNivel

    public function test_limiares_da_lixeira_padrao(): void
    {
        $this->assertSame([
            'nivel_atencao' => ['severidade' => 'atencao', 'abre' => 70, 'fecha' => 65],
            'nivel_critico' => ['severidade' => 'critico', 'abre' => 90, 'fecha' => 85],
        ], self::limiares());
    }

    public function test_limiares_vem_da_configuracao_da_lixeira(): void
    {
        $this->assertSame([
            'nivel_atencao' => ['severidade' => 'atencao', 'abre' => 60, 'fecha' => 50],
            'nivel_critico' => ['severidade' => 'critico', 'abre' => 80, 'fecha' => 70],
        ], self::limiares(60, 80, 10));
    }

    // ---------------------------------------------------------------- fronteiras (UMA leitura decide)

    public static function fronteirasDeAbertura(): array
    {
        return [
            '69 não abre' => [[69], []],
            '70 abre só a atenção' => [[70], [['nivel_atencao', 1, null]]],
            '89 abre só a atenção' => [[89], [['nivel_atencao', 1, null]]],
            '90 abre os dois' => [[90], [['nivel_atencao', 1, null], ['nivel_critico', 1, null]]],
            '100 abre os dois' => [[100], [['nivel_atencao', 1, null], ['nivel_critico', 1, null]]],
        ];
    }

    #[DataProvider('fronteirasDeAbertura')]
    public function test_fronteiras_de_abertura(array $ocupacoes, array $esperado): void
    {
        $this->assertSame($esperado, self::rodar($ocupacoes));
    }

    public static function fronteirasDeFechamento(): array
    {
        return [
            'crítico em 85 continua aberto' => [self::AMBOS, [85], []],
            'crítico em 88 continua aberto' => [self::AMBOS, [88], []],
            'crítico em 84 fecha (atenção fica)' => [self::AMBOS, [84], [['nivel_critico', null, 1]]],
            'atenção em 65 continua aberta' => [self::SO_ATENCAO, [65], []],
            'atenção em 64 fecha' => [self::SO_ATENCAO, [64], [['nivel_atencao', null, 1]]],
        ];
    }

    #[DataProvider('fronteirasDeFechamento')]
    public function test_fronteiras_de_fechamento(array $abertos, array $ocupacoes, array $esperado): void
    {
        $this->assertSame($esperado, self::rodar($ocupacoes, $abertos));
    }

    // ---------------------------------------------------------------- sem debounce (Etapa 34)

    public function test_uma_unica_leitura_abre_e_uma_unica_leitura_fecha(): void
    {
        $this->assertSame([['nivel_atencao', 1, null], ['nivel_critico', 1, null]], self::rodar([95]));
        $this->assertSame([['nivel_atencao', null, 1], ['nivel_critico', null, 1]], self::rodar([50], self::AMBOS));
    }

    public function test_um_eco_isolado_agora_abre_e_fecha_e_a_histerese_so_protege_a_faixa_entre_os_limites(): void
    {
        // O custo assumido da regra de uma leitura (decisão da Etapa 34): 95 isolado abre, 50 isolado fecha.
        $this->assertSame(
            [['nivel_atencao', 2, 3], ['nivel_critico', 2, 3]],
            self::rodar([50, 95, 50])
        );
        // Mas dentro da faixa de histerese (65 a 69 para a atenção; 85 a 89 para o crítico) nada oscila.
        $this->assertSame([['nivel_atencao', 1, null]], self::rodar([70, 66, 69, 67, 70]));
        $this->assertSame([['nivel_atencao', 1, null], ['nivel_critico', 1, null]], self::rodar([90, 86, 89, 87, 90]));
    }

    /**
     * Sequências de UMA leitura por vez, com o estado carregado entre elas, como o AlertaService faz.
     * Cada passo: [ocupação, tipos abertos depois dela, operações geradas por ela].
     *
     * @return array<string, array{0: list<int>}>
     */
    public static function transicoesDeReferencia(): array
    {
        return [
            '50 → 75: abre a atenção' => [[[50, [], []], [75, ['nivel_atencao'], [['nivel_atencao', 1, null]]]]],
            '75 → 95: mantém a atenção e abre o crítico' => [[[75, ['nivel_atencao'], [['nivel_atencao', 1, null]]], [95, ['nivel_atencao', 'nivel_critico'], [['nivel_critico', 1, null]]]]],
            '95 → 87: o crítico continua (histerese)' => [[[95, ['nivel_atencao', 'nivel_critico'], [['nivel_atencao', 1, null], ['nivel_critico', 1, null]]], [87, ['nivel_atencao', 'nivel_critico'], []]]],
            '95 → 80: fecha o crítico e mantém a atenção' => [[[95, ['nivel_atencao', 'nivel_critico'], [['nivel_atencao', 1, null], ['nivel_critico', 1, null]]], [80, ['nivel_atencao'], [['nivel_critico', null, 1]]]]],
            '80 → 60: fecha a atenção' => [[[80, ['nivel_atencao'], [['nivel_atencao', 1, null]]], [60, [], [['nivel_atencao', null, 1]]]]],
            '75 → 30: fecha a atenção' => [[[75, ['nivel_atencao'], [['nivel_atencao', 1, null]]], [30, [], [['nivel_atencao', null, 1]]]]],
            '30 → 95: abre atenção e crítico juntos' => [[[30, [], []], [95, ['nivel_atencao', 'nivel_critico'], [['nivel_atencao', 1, null], ['nivel_critico', 1, null]]]]],
            '95 → 60: fecha os dois na mesma leitura' => [[[95, ['nivel_atencao', 'nivel_critico'], [['nivel_atencao', 1, null], ['nivel_critico', 1, null]]], [60, [], [['nivel_atencao', null, 1], ['nivel_critico', null, 1]]]]],
        ];
    }

    #[DataProvider('transicoesDeReferencia')]
    public function test_transicoes_de_referencia_uma_leitura_por_vez(array $passos): void
    {
        $abertos = [];

        foreach ($passos as [$ocupacao, $abertosDepois, $operacoes]) {
            $feitas = AlertaService::transicoes(self::limiares(), $abertos, self::leituras([$ocupacao]));

            $this->assertSame($operacoes, self::resumo($feitas), "operações em {$ocupacao} %");

            foreach ($feitas as $op) {
                $abertos[$op['tipo']] = $op['fechamento'] === null;
            }

            $this->assertSame($abertosDepois, array_keys(array_filter($abertos)), "abertos depois de {$ocupacao} %");
        }
    }

    public function test_um_alerta_aberto_nunca_gera_outro_igual_enquanto_a_ocupacao_continua_acima(): void
    {
        $this->assertSame([], self::rodar([95, 99, 92, 100], self::AMBOS));
        $this->assertSame([['nivel_atencao', 1, null], ['nivel_critico', 1, null]], self::rodar([95, 99, 92, 100]));
    }

    // ---------------------------------------------------------------- saltos

    public function test_de_normal_direto_para_critico_abre_os_dois(): void
    {
        $this->assertSame([['nivel_atencao', 1, null], ['nivel_critico', 1, null]], self::rodar([91]));
    }

    public function test_de_critico_direto_para_normal_fecha_os_dois(): void
    {
        $this->assertSame([['nivel_atencao', null, 1], ['nivel_critico', null, 1]], self::rodar([10], self::AMBOS));
    }

    // ---------------------------------------------------------------- episódios dentro do lote

    public function test_abre_e_fecha_no_mesmo_lote_e_uma_unica_operacao_por_tipo(): void
    {
        $this->assertSame(
            [['nivel_atencao', 1, 3], ['nivel_critico', 1, 3]],
            self::rodar([95, 95, 0])
        );
    }

    public function test_fecha_e_reabre_no_mesmo_lote_em_ordem_cronologica(): void
    {
        $this->assertSame(
            [['nivel_atencao', null, 1], ['nivel_atencao', 2, null]],
            self::rodar([0, 75], self::SO_ATENCAO)
        );
    }

    public function test_lote_com_a_subida_e_a_descida_inteiras_gera_um_episodio_de_cada_tipo(): void
    {
        // 50, 75, 95, 87, 80, 60: o exemplo completo do pedido da Etapa 34 em um único lote.
        $this->assertSame(
            [['nivel_atencao', 2, 6], ['nivel_critico', 3, 5]],
            self::rodar([50, 75, 95, 87, 80, 60])
        );
    }

    public function test_alerta_ja_aberto_que_continua_aberto_nao_gera_operacao(): void
    {
        $this->assertSame([], self::rodar([95, 99, 88, 90], self::AMBOS));
        $this->assertSame([], self::rodar([75, 70, 66, 68], self::SO_ATENCAO));
    }

    // ---------------------------------------------------------------- limiares não fixos

    public function test_limiares_configuraveis_60_80_10(): void
    {
        $limiares = self::limiares(60, 80, 10);

        $this->assertSame([['nivel_atencao', 1, null]], self::rodar([60], [], $limiares));
        $this->assertSame([], self::rodar([59], [], $limiares));
        $this->assertSame([], self::rodar([70], self::AMBOS, $limiares));
        $this->assertSame([['nivel_critico', null, 1]], self::rodar([69], self::AMBOS, $limiares));
        // 50 não é < 50: a atenção fica aberta.
        $this->assertSame([['nivel_critico', null, 1]], self::rodar([50], self::AMBOS, $limiares));
        $this->assertSame([['nivel_atencao', null, 1], ['nivel_critico', null, 1]], self::rodar([49], self::AMBOS, $limiares));
    }

    public function test_histerese_zero_abre_e_fecha_no_mesmo_limiar(): void
    {
        $limiares = self::limiares(70, 90, 0);

        $this->assertSame([['nivel_atencao', 1, null]], self::rodar([70], [], $limiares));
        $this->assertSame([['nivel_atencao', null, 1]], self::rodar([69], self::SO_ATENCAO, $limiares));
        $this->assertSame([], self::rodar([70], self::SO_ATENCAO, $limiares));
    }

    // ---------------------------------------------------------------- aninhamento e lotes

    /**
     * Séries com enchimento gradual, rondas (queda a 0), ecos isolados e oscilação em torno dos
     * limiares, geradas com semente fixa.
     */
    public static function series(): array
    {
        $series = [
            'oscila em torno de 70' => [[68, 71, 72, 69, 70, 71, 72, 66, 64, 63, 64, 70, 70, 70, 65, 64, 64, 64]],
            'oscila em torno de 90' => [[88, 91, 92, 89, 90, 91, 93, 86, 84, 86, 84, 84, 84, 95, 95, 95, 60, 60, 60]],
            'salto e queda' => [[10, 95, 96, 97, 3, 2, 1, 50, 99, 99, 99, 85, 85, 85, 84, 64, 84, 84, 64, 64, 64]],
        ];

        foreach ([7, 23, 41] as $semente) {
            mt_srand($semente);
            $nivel = mt_rand(0, 30);
            $serie = [];

            for ($i = 0; $i < 400; $i++) {
                $nivel = mt_rand(1, 40) === 1 ? mt_rand(0, 5) : min(100, $nivel + mt_rand(0, 3));
                $ruido = mt_rand(1, 60) === 1 ? mt_rand(-35, 35) : mt_rand(-3, 3);
                $serie[] = max(0, min(100, $nivel + $ruido));
            }

            $series["aleatória, semente {$semente}"] = [$serie];
        }

        return $series;
    }

    /**
     * Processa a série em lotes de $tamanho, como o AlertaService faria: o estado entre lotes é
     * só "quais tipos estão abertos" (sem contadores desde a Etapa 34). Depois de cada lote confere
     * o aninhamento (crítico aberto ⇒ atenção aberta) e devolve os episódios completos.
     *
     * @return list<array{0: string, 1: int, 2: ?int}>
     */
    private function episodiosEmLotes(array $serie, int $tamanho): array
    {
        $limiares = self::limiares();
        $abertos = [];
        $episodios = [];
        $ultimoEpisodio = [];

        foreach (array_chunk($serie, $tamanho) as $n => $lote) {
            $operacoes = AlertaService::transicoes($limiares, $abertos, self::leituras($lote, $n * $tamanho + 1));

            foreach ($operacoes as $op) {
                $tipo = $op['tipo'];

                if ($op['abertura'] !== null) {
                    $episodios[] = [$tipo, $op['abertura']['id'], null];
                    $ultimoEpisodio[$tipo] = array_key_last($episodios);
                }

                if ($op['fechamento'] !== null) {
                    $episodios[$ultimoEpisodio[$tipo]][2] = $op['fechamento']['id'];
                }

                $abertos[$tipo] = $op['fechamento'] === null;
            }

            $this->assertFalse(
                ($abertos['nivel_critico'] ?? false) && ! ($abertos['nivel_atencao'] ?? false),
                "crítico aberto sem atenção aberta depois do lote {$n}"
            );
        }

        sort($episodios);

        return $episodios;
    }

    #[DataProvider('series')]
    public function test_critico_aberto_implica_atencao_aberta_e_o_resultado_nao_depende_do_tamanho_do_lote(array $serie): void
    {
        $leituraALeitura = $this->episodiosEmLotes($serie, 1);

        $this->assertNotSame([], $leituraALeitura);
        $this->assertSame($leituraALeitura, $this->episodiosEmLotes($serie, 7));
        $this->assertSame($leituraALeitura, $this->episodiosEmLotes($serie, 50));
        $this->assertSame($leituraALeitura, $this->episodiosEmLotes($serie, count($serie)));

        // Todo crítico está contido num episódio de atenção.
        foreach ($leituraALeitura as [$tipo, $abre, $fecha]) {
            if ($tipo !== 'nivel_critico') {
                continue;
            }

            $contido = false;

            foreach ($leituraALeitura as [$outro, $abreA, $fechaA]) {
                $contido = $contido || ($outro === 'nivel_atencao' && $abreA <= $abre && ($fechaA === null || ($fecha !== null && $fecha <= $fechaA)));
            }

            $this->assertTrue($contido, "crítico aberto em {$abre} fora de um episódio de atenção");
        }
    }
}
