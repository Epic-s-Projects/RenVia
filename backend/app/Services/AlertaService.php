<?php

namespace App\Services;

use App\Models\Lixeira;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Alertas de nível de ocupação (CLAUDE.md §12): nivel_atencao e nivel_critico.
 *
 * Cada tipo é um comparador independente, com histerese: UMA leitura válida abre o alerta
 * (ocupação >= "abre") e UMA leitura fecha (ocupação < "fecha"), com os limiares da própria lixeira
 * (Lixeira::limiaresDeNivel()). Entre "fecha" e "abre" nada muda: é a faixa de histerese, e o
 * alerta fica como estava.
 *
 * ETAPA 34: até a Etapa 33 a regra exigia 3 leituras seguidas (debounce N = 3) para abrir e para
 * fechar. A partir da Etapa 34 as NOVAS transições usam uma leitura; os alertas já gravados
 * (aberto_em e resolvido_em da 3ª leitura) não foram reprocessados e continuam como estavam.
 *
 * O estado da lixeira (NORMAL/ATENÇÃO/CRÍTICO) não é guardado em coluna: é derivado dos alertas
 * abertos. Por isso um lote que falhe ao avaliar se recupera no seguinte.
 *
 * Roda dentro da transação do TelemetriaService, depois do INSERT das leituras e com a linha da
 * lixeira já travada (ordem dos locks: dispositivo → lixeira). Não abre transação própria.
 */
class AlertaService
{
    /**
     * Avalia as leituras recém-aceitas de uma lixeira e grava as aberturas e resoluções.
     *
     * FRONTEIRA TEMPORAL (obrigatória; contrato §5.4, regra c): só avaliam as leituras com
     * medido_em POSTERIOR ao maior instante "relevante" já conhecido da lixeira antes deste lote:
     * a maior leitura FORA do lote e a maior coleta (coletas.ocorrida_em). As demais ficam no
     * histórico, mas não abrem nem fecham alerta, e nenhum alerta já gravado é reescrito.
     * - leitura antiga que chega depois (store-and-forward) não reabre alerta encerrado;
     * - leitura medida ANTES de uma coleta não recria o alerta que a coleta encerrou;
     * - leitura posterior à coleta avalia normalmente e pode abrir alerta novo.
     * Sem contadores, esta fronteira é a ÚNICA proteção: ela deixou de ser um efeito colateral do
     * debounce (que olhava as N − 1 últimas leituras) e é calculada por consulta própria.
     *
     * @param  Lixeira  $lixeira  lida com o lock da transação (limiares atuais)
     * @param  list<array{id: int, medido_em: CarbonImmutable, ocupacao_pct: int}>  $aceitas  só as `aceita`, em ordem crescente de medido_em
     */
    public function avaliar(Lixeira $lixeira, array $aceitas): void
    {
        if ($aceitas === []) {
            return;
        }

        $fronteira = $this->fronteira($lixeira, array_column($aceitas, 'id'));
        $novas = array_values(array_filter(
            $aceitas,
            fn (array $leitura) => $fronteira === null || $leitura['medido_em']->gt($fronteira)
        ));

        if ($novas === []) {
            return;
        }

        $limiares = $lixeira->limiaresDeNivel();

        // Alertas de nível abertos: é o estado atual da lixeira (no máximo um por tipo, uq_alertas_aberto).
        $abertos = DB::table('alertas')
            ->where('lixeira_id', $lixeira->id)
            ->whereNull('resolvido_em')
            ->whereIn('tipo', array_keys($limiares))
            ->pluck('id', 'tipo')
            ->all();

        $operacoes = self::transicoes(
            $limiares,
            array_map(fn () => true, $abertos),
            $novas,
        );

        $this->gravar($lixeira, $operacoes, $abertos);
    }

    /**
     * O maior instante já conhecido da lixeira, sem contar o lote em avaliação: o maior medido_em de
     * leitura (TODAS as instalações da lixeira, então a fronteira continua numa troca de dispositivo)
     * e a maior ocorrida_em de coleta. null = a lixeira não tem nenhum dos dois: nada é retroativo.
     *
     * GREATEST do PostgreSQL ignora NULL; só devolve NULL se os dois forem NULL. Uma única consulta.
     *
     * @param  list<int>  $idsDoLote  leituras do próprio lote (já gravadas, excluídas pelo id)
     */
    private function fronteira(Lixeira $lixeira, array $idsDoLote): ?CarbonImmutable
    {
        $marcas = implode(',', array_fill(0, count($idsDoLote), '?'));

        $instante = DB::scalar(
            "SELECT GREATEST(
                 (SELECT MAX(le.medido_em) FROM leituras le
                   WHERE le.instalacao_id IN (SELECT i.id FROM instalacoes i WHERE i.lixeira_id = ?)
                     AND le.id NOT IN ({$marcas})),
                 (SELECT MAX(c.ocorrida_em) FROM coletas c WHERE c.lixeira_id = ?)
             )",
            [$lixeira->id, ...$idsDoLote, $lixeira->id],
        );

        return $instante === null ? null : CarbonImmutable::parse($instante)->utc();
    }

    /**
     * SITUAÇÃO dos alertas de uma lixeira, SÓ LEITURA (Etapa 30; simplificada na Etapa 34): para a
     * interface mostrar o estado e os limites de cada nível. Não decide nem grava nada: a abertura e
     * o fechamento continuam sendo de avaliar()/transicoes(). O estado é o derivado dos alertas
     * ABERTOS no banco, nunca a ocupação pedida.
     *
     * @return array{estado: string, nivel_atencao: array{aberto: bool, limiar_abre: int, limiar_fecha: int}, nivel_critico: array{aberto: bool, limiar_abre: int, limiar_fecha: int}}
     */
    public function situacao(Lixeira $lixeira): array
    {
        $limiares = $lixeira->limiaresDeNivel();

        $abertos = DB::table('alertas')
            ->where('lixeira_id', $lixeira->id)
            ->whereNull('resolvido_em')
            ->whereIn('tipo', array_keys($limiares))
            ->pluck('tipo')
            ->all();

        $niveis = [];

        foreach ($limiares as $tipo => $limiar) {
            $niveis[$tipo] = [
                'aberto' => in_array($tipo, $abertos, true),
                'limiar_abre' => $limiar['abre'],
                'limiar_fecha' => $limiar['fecha'],
            ];
        }

        return ['estado' => ConsultaLixeiras::estado($abertos)] + $niveis;
    }

    /**
     * A lógica de transição, sem banco nem HTTP.
     *
     * Para cada tipo, percorre as leituras novas em ordem cronológica:
     * - fechado e ocupação >= "abre" → abre nesta leitura;
     * - aberto e ocupação < "fecha" → fecha nesta leitura;
     * - qualquer outro caso (inclusive a faixa de histerese) não muda nada.
     *
     * Cada operação é um trecho de episódio:
     * - abertura = null: o alerta já estava aberto no banco e é fechado (UPDATE);
     * - fechamento = null: abre e continua aberto (INSERT);
     * - os dois preenchidos: abriu e fechou dentro do lote (um INSERT já resolvido).
     * Um alerta já aberto que continua aberto não gera operação (nunca há dois abertos do mesmo
     * tipo). Por tipo, as operações saem em ordem cronológica: um fechamento sempre vem antes da
     * reabertura do mesmo tipo.
     *
     * @param  array<string, array{severidade: string, abre: int, fecha: int}>  $limiares  Lixeira::limiaresDeNivel()
     * @param  array<string, bool>  $abertos  tipo => true se há alerta aberto
     * @param  list<array{ocupacao_pct: int}>  $novas  leituras a avaliar, em ordem crescente de medido_em
     * @return list<array{tipo: string, severidade: string, abertura: ?array, fechamento: ?array}>
     */
    public static function transicoes(array $limiares, array $abertos, array $novas): array
    {
        $operacoes = [];

        foreach ($limiares as $tipo => $limiar) {
            $aberto = $abertos[$tipo] ?? false;
            // Trecho de episódio em andamento; abertura null = já estava aberto antes do lote.
            $episodio = ['tipo' => $tipo, 'severidade' => $limiar['severidade'], 'abertura' => null, 'fechamento' => null];

            foreach ($novas as $leitura) {
                if (! $aberto && $leitura['ocupacao_pct'] >= $limiar['abre']) {
                    $aberto = true;
                    $episodio['abertura'] = $leitura;
                } elseif ($aberto && $leitura['ocupacao_pct'] < $limiar['fecha']) {
                    $aberto = false;
                    $episodio['fechamento'] = $leitura;
                    $operacoes[] = $episodio;
                    $episodio['abertura'] = null;
                    $episodio['fechamento'] = null;
                }
            }

            // Abriu neste lote e continua aberto.
            if ($aberto && $episodio['abertura'] !== null) {
                $operacoes[] = $episodio;
            }
        }

        return $operacoes;
    }

    /**
     * Grava pelo query builder, não pelo Eloquent: o Eloquent serializaria os instantes como
     * "Y-m-d H:i:s" e perderia as frações de segundo (CLAUDE.md §6.6). Os instantes vão como texto
     * ISO com "Z", idênticos ao medido_em da leitura. Como o Eloquent não participa, created_at e
     * updated_at são preenchidos aqui, com o relógio do PHP, como ele faria (CLAUDE.md §6.3).
     *
     * @param  array<string, int>  $abertos  tipo => id do alerta aberto
     */
    private function gravar(Lixeira $lixeira, array $operacoes, array $abertos): void
    {
        $agora = CarbonImmutable::now('UTC')->format(TelemetriaService::FORMATO_BANCO);

        foreach ($operacoes as $operacao) {
            $resolucao = $operacao['fechamento'] === null ? [] : [
                'resolvido_em' => $operacao['fechamento']['medido_em']->format(TelemetriaService::FORMATO_BANCO),
                'motivo_resolucao' => 'histerese',
            ];

            if ($operacao['abertura'] === null) {
                // Etapa 20: GREATEST com reconhecido_em. Uma fila retroativa descarregada depois de um
                // reconhecimento traz leituras medidas ANTES dele; resolvido_em = medido_em violaria
                // chk_alertas_ordem_ciclo, a avaliação cairia no savepoint e o alerta não fecharia.
                // Sem reconhecimento (NULL), o GREATEST do PostgreSQL ignora o NULL: nada muda.
                DB::update(
                    'UPDATE alertas SET resolvido_em = GREATEST(CAST(? AS timestamptz), reconhecido_em), motivo_resolucao = ?, updated_at = ? WHERE id = ?',
                    [$resolucao['resolvido_em'], $resolucao['motivo_resolucao'], $agora, $abertos[$operacao['tipo']]],
                );

                continue;
            }

            // aberto_em, leitura_abertura_id e valor_disparo vêm da leitura que abriu o alerta
            // (a primeira a atingir o limiar).
            DB::table('alertas')->insert([
                'lixeira_id' => $lixeira->id,
                'leitura_abertura_id' => $operacao['abertura']['id'],
                'tipo' => $operacao['tipo'],
                'severidade' => $operacao['severidade'],
                'aberto_em' => $operacao['abertura']['medido_em']->format(TelemetriaService::FORMATO_BANCO),
                'valor_disparo' => $operacao['abertura']['ocupacao_pct'],
                'created_at' => $agora,
                'updated_at' => $agora,
            ] + $resolucao);
        }
    }
}
