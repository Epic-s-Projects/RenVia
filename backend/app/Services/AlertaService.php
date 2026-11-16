<?php

namespace App\Services;

use App\Models\Instalacao;
use App\Models\Lixeira;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Alertas de nível de ocupação (CLAUDE.md §12): nivel_atencao e nivel_critico.
 *
 * Cada tipo é um comparador independente, com histerese e debounce próprios:
 * abre com N leituras seguidas >= "abre" e fecha com N leituras seguidas < "fecha"
 * (Lixeira::limiaresDeNivel()). O estado da lixeira (NORMAL/ATENÇÃO/CRÍTICO) não é guardado
 * em coluna: é derivado dos alertas abertos. Os contadores do debounce são derivados das
 * últimas leituras da lixeira. Por isso um lote que falhe ao avaliar se recupera no seguinte.
 *
 * Roda dentro da transação do TelemetriaService, depois do INSERT das leituras e com a linha da
 * lixeira já travada (ordem dos locks: dispositivo → lixeira). Não abre transação própria.
 */
class AlertaService
{
    /** Debounce (Etapa 17): leituras seguidas exigidas para ABRIR e para FECHAR um alerta. */
    public const N = 3;

    /**
     * Avalia as leituras recém-aceitas de uma lixeira e grava as aberturas e resoluções.
     *
     * Leituras retroativas (contrato §5.4, regra c): só avaliam as leituras com medido_em
     * POSTERIOR à fronteira, o maior medido_em já gravado da lixeira antes deste lote. As
     * anteriores ficam no histórico, mas não abrem nem fecham alerta, e nenhum alerta já
     * gravado é reescrito.
     *
     * @param  Lixeira  $lixeira  lida com o lock da transação (limiares atuais)
     * @param  list<array{id: int, medido_em: CarbonImmutable, ocupacao_pct: int}>  $aceitas  só as `aceita`, em ordem crescente de medido_em
     */
    public function avaliar(Lixeira $lixeira, array $aceitas): void
    {
        if ($aceitas === []) {
            return;
        }

        $limiares = $lixeira->limiaresDeNivel();

        // As N − 1 leituras imediatamente anteriores ao lote, de TODAS as instalações da
        // lixeira: o alerta é da lixeira, então o debounce continua numa troca de dispositivo.
        // As do próprio lote já estão gravadas e são excluídas pelo id.
        $anteriores = DB::table('leituras')
            ->select('medido_em', 'ocupacao_pct')
            ->whereIn('instalacao_id', Instalacao::select('id')->where('lixeira_id', $lixeira->id))
            ->whereNotIn('id', array_column($aceitas, 'id'))
            ->orderByDesc('medido_em')
            ->orderByDesc('id')
            ->limit(self::N - 1)
            ->get()
            ->reverse()
            ->values();

        $fronteira = $anteriores->isEmpty() ? null : CarbonImmutable::parse($anteriores->last()->medido_em)->utc();
        $novas = array_values(array_filter(
            $aceitas,
            fn (array $leitura) => $fronteira === null || $leitura['medido_em']->gt($fronteira)
        ));

        if ($novas === []) {
            return;
        }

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
            $anteriores->map(fn (object $leitura) => (int) $leitura->ocupacao_pct)->all(),
            $novas,
        );

        $this->gravar($lixeira, $operacoes, $abertos);
    }

    /**
     * PROGRESSO do debounce de uma lixeira, SÓ LEITURA (Etapa 30): para a interface dizer "faltam 2
     * leituras >= 90 % para abrir o alerta crítico". Não decide nem grava nada: a abertura e o
     * fechamento continuam sendo de avaliar()/transicoes().
     *
     * Usa os MESMOS limiares (Lixeira::limiaresDeNivel) e os MESMOS predicados de transicoes()
     * (>= "abre" e < "fecha"), contados a partir da leitura mais recente (por medido_em, depois id) de
     * TODAS as instalações da lixeira, como o debounce.
     *
     * @return array{debounce_n: int, estado: string, nivel_atencao: array<string, mixed>, nivel_critico: array<string, mixed>}
     */
    public function progresso(Lixeira $lixeira): array
    {
        $limiares = $lixeira->limiaresDeNivel();

        $recentesPrimeiro = DB::table('leituras')
            ->whereIn('instalacao_id', Instalacao::select('id')->where('lixeira_id', $lixeira->id))
            ->orderByDesc('medido_em')
            ->orderByDesc('id')
            ->limit(self::N)
            ->pluck('ocupacao_pct')
            ->map(fn ($ocupacao) => (int) $ocupacao)
            ->all();

        $abertos = DB::table('alertas')
            ->where('lixeira_id', $lixeira->id)
            ->whereNull('resolvido_em')
            ->whereIn('tipo', array_keys($limiares))
            ->pluck('tipo')
            ->all();

        $niveis = [];

        foreach ($limiares as $tipo => $limiar) {
            $contagem = self::seguidas($recentesPrimeiro, $limiar['abre'], $limiar['fecha']);
            $aberto = in_array($tipo, $abertos, true);

            $niveis[$tipo] = [
                'aberto' => $aberto,
                'limiar_abre' => $limiar['abre'],
                'limiar_fecha' => $limiar['fecha'],
                'seguidas_acima' => $contagem['acima'],
                'seguidas_abaixo' => $contagem['abaixo'],
                // Só faz sentido o que a lixeira ainda pode fazer: aberto → fechar; fechado → abrir.
                'faltam_para_abrir' => $aberto ? null : max(0, self::N - $contagem['acima']),
                'faltam_para_fechar' => $aberto ? max(0, self::N - $contagem['abaixo']) : null,
            ];
        }

        $estado = $niveis['nivel_critico']['aberto'] ? 'critico' : ($niveis['nivel_atencao']['aberto'] ? 'atencao' : 'normal');

        return ['debounce_n' => self::N, 'estado' => $estado] + $niveis;
    }

    /**
     * Quantas leituras SEGUIDAS, da mais recente para trás, estão >= "abre" e quantas estão < "fecha"
     * (no máximo N: é o que o debounce usa). Pura, sem banco.
     *
     * @param  list<int>  $recentesPrimeiro  ocupações, da mais recente para a mais antiga
     * @return array{acima: int, abaixo: int}
     */
    public static function seguidas(array $recentesPrimeiro, int $abre, int $fecha): array
    {
        $acima = 0;
        $abaixo = 0;

        foreach ($recentesPrimeiro as $ocupacao) {
            if ($ocupacao < $abre) {
                break;
            }
            $acima++;
        }

        foreach ($recentesPrimeiro as $ocupacao) {
            if ($ocupacao >= $fecha) {
                break;
            }
            $abaixo++;
        }

        return ['acima' => min($acima, self::N), 'abaixo' => min($abaixo, self::N)];
    }

    /**
     * A lógica de transição, sem banco nem HTTP.
     *
     * Para cada tipo, conta as leituras seguidas >= "abre" e < "fecha" (as anteriores ao lote
     * só alimentam os contadores) e percorre as novas em ordem:
     * - fechado e N seguidas >= "abre" → abre nesta leitura;
     * - aberto e N seguidas < "fecha" → fecha nesta leitura.
     *
     * Cada operação é um trecho de episódio:
     * - abertura = null: o alerta já estava aberto no banco e é fechado (UPDATE);
     * - fechamento = null: abre e continua aberto (INSERT);
     * - os dois preenchidos: abriu e fechou dentro do lote (um INSERT já resolvido).
     * Um alerta já aberto que continua aberto não gera operação. Por tipo, as operações saem
     * em ordem cronológica: um fechamento sempre vem antes da reabertura do mesmo tipo.
     *
     * @param  array<string, array{severidade: string, abre: int, fecha: int}>  $limiares  Lixeira::limiaresDeNivel()
     * @param  array<string, bool>  $abertos  tipo => true se há alerta aberto
     * @param  list<int>  $anteriores  ocupações das leituras anteriores ao lote, em ordem crescente de medido_em
     * @param  list<array{ocupacao_pct: int}>  $novas  leituras a avaliar, em ordem crescente de medido_em
     * @return list<array{tipo: string, severidade: string, abertura: ?array, fechamento: ?array}>
     */
    public static function transicoes(array $limiares, array $abertos, array $anteriores, array $novas): array
    {
        $operacoes = [];

        foreach ($limiares as $tipo => $limiar) {
            $acima = 0;
            $abaixo = 0;

            foreach ($anteriores as $ocupacao) {
                $acima = $ocupacao >= $limiar['abre'] ? $acima + 1 : 0;
                $abaixo = $ocupacao < $limiar['fecha'] ? $abaixo + 1 : 0;
            }

            $aberto = $abertos[$tipo] ?? false;
            // Trecho de episódio em andamento; abertura null = já estava aberto antes do lote.
            $episodio = ['tipo' => $tipo, 'severidade' => $limiar['severidade'], 'abertura' => null, 'fechamento' => null];

            foreach ($novas as $leitura) {
                $acima = $leitura['ocupacao_pct'] >= $limiar['abre'] ? $acima + 1 : 0;
                $abaixo = $leitura['ocupacao_pct'] < $limiar['fecha'] ? $abaixo + 1 : 0;

                if (! $aberto && $acima >= self::N) {
                    $aberto = true;
                    $episodio['abertura'] = $leitura;
                } elseif ($aberto && $abaixo >= self::N) {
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

            // aberto_em, leitura_abertura_id e valor_disparo vêm da leitura que confirmou a
            // abertura (a N-ésima seguida acima do limiar).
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
