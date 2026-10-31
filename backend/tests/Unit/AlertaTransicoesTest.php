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

    private static function rodar(array $ocupacoes, array $abertos = [], array $anteriores = [], ?array $limiares = null): array
    {
        return self::resumo(AlertaService::transicoes($limiares ?? self::limiares(), $abertos, $anteriores, self::leituras($ocupacoes)));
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

    // ---------------------------------------------------------------- fronteiras

    public static function fronteirasDeAbertura(): array
    {
        return [
            '69 não abre' => [[69, 69, 69], []],
            '70 abre só a atenção' => [[70, 70, 70], [['nivel_atencao', 3, null]]],
            '89 abre só a atenção' => [[89, 89, 89], [['nivel_atencao', 3, null]]],
            '90 abre os dois' => [[90, 90, 90], [['nivel_atencao', 3, null], ['nivel_critico', 3, null]]],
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
            'crítico em 85 continua aberto' => [self::AMBOS, [85, 85, 85], []],
            'crítico em 88 continua aberto' => [self::AMBOS, [88, 88, 88], []],
            'crítico em 84 fecha (atenção fica)' => [self::AMBOS, [84, 84, 84], [['nivel_critico', null, 3]]],
            'atenção em 65 continua aberta' => [self::SO_ATENCAO, [65, 65, 65], []],
            'atenção em 64 fecha' => [self::SO_ATENCAO, [64, 64, 64], [['nivel_atencao', null, 3]]],
        ];
    }

    #[DataProvider('fronteirasDeFechamento')]
    public function test_fronteiras_de_fechamento(array $abertos, array $ocupacoes, array $esperado): void
    {
        $this->assertSame($esperado, self::rodar($ocupacoes, $abertos));
    }

    // ---------------------------------------------------------------- debounce

    public function test_duas_leituras_acima_nao_abrem_e_tres_abrem(): void
    {
        $this->assertSame([], self::rodar([95, 95]));
        $this->assertSame([['nivel_atencao', 3, null], ['nivel_critico', 3, null]], self::rodar([95, 95, 95]));
    }

    public function test_uma_leitura_abaixo_zera_a_contagem_de_abertura(): void
    {
        $this->assertSame([], self::rodar([70, 70, 69, 70, 70]));
    }

    public function test_uma_leitura_baixa_isolada_nao_fecha_e_tres_seguidas_fecham(): void
    {
        $this->assertSame([], self::rodar([95, 50, 95, 95, 50, 50, 95], self::AMBOS));
        $this->assertSame([['nivel_atencao', null, 3], ['nivel_critico', null, 3]], self::rodar([50, 50, 50], self::AMBOS));
    }

    public function test_leituras_anteriores_ao_lote_contam_para_o_debounce(): void
    {
        $this->assertSame(
            [['nivel_atencao', 1, null], ['nivel_critico', 1, null]],
            self::rodar([95], [], [95, 95])
        );
        $this->assertSame(
            [['nivel_atencao', null, 1], ['nivel_critico', null, 1]],
            self::rodar([50], self::AMBOS, [50, 50])
        );
        // Anterior abaixo do limiar quebra a sequência.
        $this->assertSame([], self::rodar([95, 95], [], [95, 40]));
    }

    // ---------------------------------------------------------------- saltos

    public function test_de_normal_direto_para_critico_abre_os_dois(): void
    {
        $this->assertSame([['nivel_atencao', 3, null], ['nivel_critico', 3, null]], self::rodar([91, 92, 93]));
    }

    public function test_de_critico_direto_para_normal_fecha_os_dois(): void
    {
        $this->assertSame([['nivel_atencao', null, 3], ['nivel_critico', null, 3]], self::rodar([10, 20, 30], self::AMBOS));
    }

    // ---------------------------------------------------------------- episódios dentro do lote

    public function test_abre_e_fecha_no_mesmo_lote_e_uma_unica_operacao_por_tipo(): void
    {
        $this->assertSame(
            [['nivel_atencao', 3, 6], ['nivel_critico', 3, 6]],
            self::rodar([95, 95, 95, 0, 0, 0])
        );
    }

    public function test_fecha_e_reabre_no_mesmo_lote_em_ordem_cronologica(): void
    {
        $this->assertSame(
            [['nivel_atencao', null, 3], ['nivel_atencao', 6, null]],
            self::rodar([0, 0, 0, 75, 75, 75], self::SO_ATENCAO)
        );
    }

    public function test_alerta_ja_aberto_que_continua_aberto_nao_gera_operacao(): void
    {
        $this->assertSame([], self::rodar([75, 99, 75, 70], self::SO_ATENCAO + ['nivel_critico' => true]));
        $this->assertSame([], self::rodar([75, 75, 75], self::SO_ATENCAO));
    }

    // ---------------------------------------------------------------- limiares não fixos

    public function test_limiares_configuraveis_60_80_10(): void
    {
        $limiares = self::limiares(60, 80, 10);

        $this->assertSame([['nivel_atencao', 3, null]], self::rodar([60, 60, 60], [], [], $limiares));
        $this->assertSame([], self::rodar([59, 59, 59], [], [], $limiares));
        $this->assertSame([], self::rodar([70, 70, 70], self::AMBOS, [], $limiares));
        $this->assertSame([['nivel_critico', null, 3]], self::rodar([69, 69, 69], self::AMBOS, [], $limiares));
        // 50 não é < 50: a atenção fica aberta.
        $this->assertSame([['nivel_critico', null, 3]], self::rodar([50, 50, 50], self::AMBOS, [], $limiares));
        $this->assertSame([['nivel_atencao', null, 3], ['nivel_critico', null, 3]], self::rodar([49, 49, 49], self::AMBOS, [], $limiares));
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
     * só "quais tipos estão abertos" e as N − 1 últimas ocupações. Depois de cada lote confere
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
        $historico = [];

        foreach (array_chunk($serie, $tamanho) as $n => $lote) {
            $anteriores = array_slice($historico, -(AlertaService::N - 1));
            $operacoes = AlertaService::transicoes($limiares, $abertos, $anteriores, self::leituras($lote, $n * $tamanho + 1));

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

            $historico = array_merge($historico, $lote);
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
