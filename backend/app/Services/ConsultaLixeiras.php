<?php

namespace App\Services;

use App\Models\Alerta;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Consultas e regras de LEITURA do dashboard (Etapa 19): o que a listagem e o detalhe das lixeiras
 * mostram além do cadastro. Só lê: não grava nada e a ingestão de telemetria (TelemetriaService e
 * AlertaService) não depende dele.
 *
 * Por que em lote: a listagem de 20 lixeiras faz 3 consultas aqui (instalações, últimas leituras,
 * alertas abertos), e não 20 x 3. O número é travado por teste (LixeirasListagemTest).
 *
 * ATENÇÃO: estas consultas usam DB::table() e SQL cru, que NÃO herdam o scope visivelPara. Os
 * $lixeiraIds recebidos devem sempre vir de uma consulta que JÁ passou por Lixeira::visivelPara(),
 * nunca de um parâmetro do request (CLAUDE.md §7).
 */
class ConsultaLixeiras
{
    /**
     * Quantos intervalos de envio sem contato até o dispositivo ser considerado offline.
     *
     * O §10.2 manda derivar online/offline de ultimo_contato_em + intervalo esperado + margem, mas
     * nunca fixou o valor. Com 3, uma transmissão perdida (que o store-and-forward do contrato prevê)
     * não derruba o dispositivo, e uma ausência real é detectada em menos de uma hora no padrão de
     * 900 s (limite de 45 min). Constante nomeada porque deve ser ajustada depois dos testes com o
     * ESP32 real.
     */
    public const FATOR_OFFLINE = 3;

    // ---- regras puras (sem banco; testadas em tests/Unit/ConsultaLixeirasTest.php) -----------------

    /** online | offline | nunca_comunicou. Exatamente no limite ainda é online (borda inclusiva). */
    public static function conectividade(?CarbonInterface $ultimoContato, int $intervaloEnvioS, CarbonInterface $agora): string
    {
        if ($ultimoContato === null) {
            return 'nunca_comunicou';
        }

        $segundosSemContato = (float) $agora->format('U.u') - (float) $ultimoContato->format('U.u');

        return $segundosSemContato > self::FATOR_OFFLINE * $intervaloEnvioS ? 'offline' : 'online';
    }

    /**
     * normal | atencao | critico, DERIVADO dos alertas abertos (CLAUDE.md §12.1): não existe coluna
     * de estado. Só os alertas de nível contam; outros tipos (temperatura, dispositivo silencioso)
     * não mudam o estado de ocupação.
     *
     * @param  iterable<string>  $tiposAbertos  o "tipo" de cada alerta aberto da lixeira
     */
    public static function estado(iterable $tiposAbertos): string
    {
        $tipos = collect($tiposAbertos);

        return match (true) {
            $tipos->contains('nivel_critico') => 'critico',
            $tipos->contains('nivel_atencao') => 'atencao',
            default => 'normal',
        };
    }

    /** Valores de `ocupacao_operacional.base` (Etapa 35). */
    public const BASE_MEDICAO = 'medicao';

    public const BASE_COLETA_SIMULADA = 'coleta_simulada';

    public const BASE_ANTERIOR_A_COLETA = 'anterior_a_coleta';

    public const BASE_SEM_LEITURA = 'sem_leitura';

    /**
     * OCUPAÇÃO OPERACIONAL (Etapa 35): a ocupação que o sistema considera VÁLIDA agora, derivada da última
     * medição e da última coleta. NÃO é uma medição e nunca é gravada: é calculada na saída, como o estado
     * (§12.1) e a conectividade (§10.2), sem coluna, sem leitura nova e sem consulta extra (usa a última
     * leitura e a última coleta que a listagem e o detalhe já carregam).
     *
     * - sem leitura                                  → `sem_leitura`, valor null;
     * - sem coleta, ou coleta NÃO posterior à medição → `medicao`, valor = ocupação medida;
     * - coleta ESTRITAMENTE posterior à medição:
     *     · lixeira simulada (ver coletaSimulada())   → `coleta_simulada`, valor 0 (derivado da coleta);
     *     · qualquer outro caso                       → `anterior_a_coleta`, valor null (não confirmada: o
     *       sistema espera uma nova leitura do sensor; o percentual antigo NÃO é apresentado como atual).
     *
     * COMPARAÇÃO: instantes completos (microssegundos) em UTC, strings do banco, nunca texto formatado.
     * Medição e coleta no MESMO instante → vale a medição (a coleta não é posterior). Coleta com horário
     * anterior à última medição (retroativa) nunca zera uma medição mais recente. Uma leitura antiga que
     * chega atrasada só vira "última" se tiver o maior `medido_em`; senão não muda nada. Coleta até 5 min
     * à frente (o formulário aceita) vale como posterior: a lixeira fica esvaziada/não confirmada até
     * existir uma medição depois dela (o simulador recusa o envio nesse intervalo, §13).
     *
     * `referencia_em` é o instante que sustenta o valor (a medição ou a coleta), em texto do banco.
     *
     * @param  object|null  $ultima  linha de ultimasLeituras() (medido_em, ocupacao_pct, dispositivo_tipo) ou null
     * @param  string|null  $ultimaColeta  MAX(coletas.ocorrida_em) da lixeira (ultimasColetas()) ou null
     * @param  string  $origem  origem ATUAL da lixeira (origem()): real | simulado | sem_dispositivo
     * @return array{valor_pct: int|null, base: string, referencia_em: string|null}
     */
    public static function ocupacaoOperacional(?object $ultima, ?string $ultimaColeta, string $origem): array
    {
        if ($ultima === null) {
            return ['valor_pct' => null, 'base' => self::BASE_SEM_LEITURA, 'referencia_em' => null];
        }

        $coletaPosterior = $ultimaColeta !== null
            && CarbonImmutable::parse($ultimaColeta, 'UTC')->gt(CarbonImmutable::parse($ultima->medido_em, 'UTC'));

        if (! $coletaPosterior) {
            return ['valor_pct' => (int) $ultima->ocupacao_pct, 'base' => self::BASE_MEDICAO, 'referencia_em' => $ultima->medido_em];
        }

        return self::coletaSimulada($ultima->dispositivo_tipo ?? null, $origem)
            ? ['valor_pct' => 0, 'base' => self::BASE_COLETA_SIMULADA, 'referencia_em' => $ultimaColeta]
            : ['valor_pct' => null, 'base' => self::BASE_ANTERIOR_A_COLETA, 'referencia_em' => $ultimaColeta];
    }

    /**
     * Uma coleta "é simulada" (e portanto zera a ocupação operacional) SÓ quando os DOIS dispositivos
     * envolvidos são simulados: o que fez a última medição E o instalado agora. Se qualquer um é real
     * (ou se não há dispositivo instalado), a ocupação fica NÃO CONFIRMADA e nunca vira 0 %. Regra de
     * DADO, sem coluna: trocar o dispositivo de real para simulado (ou o contrário) não reinterpreta um
     * fato físico como virtual; na dúvida, escolhe-se o lado que não inventa um esvaziamento.
     */
    public static function coletaSimulada(?string $tipoDoDispositivoDaUltimaLeitura, string $origemAtual): bool
    {
        return $tipoDoDispositivoDaUltimaLeitura === 'simulado' && $origemAtual === 'simulado';
    }

    /** real | simulado | sem_dispositivo. Nunca null: null é falsy no JavaScript e some na tela sem aviso. */
    public static function origem(?object $instalacaoAtiva): string
    {
        return $instalacaoAtiva === null ? 'sem_dispositivo' : $instalacaoAtiva->tipo;
    }

    // ---- consultas em lote --------------------------------------------------------------------------

    /**
     * Instalações com o dispositivo de cada uma, agrupadas por lixeira_id, da mais nova para a mais
     * antiga. Colunas EXPLÍCITAS: token_hash nunca é selecionado.
     *
     * @param  list<int>  $lixeiraIds
     * @return Collection<int, Collection<int, object>>
     */
    public function instalacoes(array $lixeiraIds, bool $apenasAtivas): Collection
    {
        if ($lixeiraIds === []) {
            return collect();
        }

        return DB::table('instalacoes as i')
            ->join('dispositivos as d', 'd.id', '=', 'i.dispositivo_id')
            ->whereIn('i.lixeira_id', $lixeiraIds)
            ->when($apenasAtivas, fn ($consulta) => $consulta->whereNull('i.encerrada_em'))
            ->orderByDesc('i.iniciada_em')
            ->orderByDesc('i.id')
            ->selectRaw('i.id AS instalacao_id, i.lixeira_id, i.iniciada_em, i.encerrada_em,
                         (i.peso_offset IS NOT NULL AND i.peso_escala IS NOT NULL) AS peso_calibrado,
                         d.id AS dispositivo_id, d.codigo, d.tipo, d.firmware, d.rssi, d.ativo, d.ultimo_contato_em')
            ->get()
            ->groupBy('lixeira_id');
    }

    /**
     * A última leitura de cada lixeira, indexada por lixeira_id: a de MAIOR medido_em entre TODAS as
     * instalações da lixeira (a mesma fronteira do AlertaService), desempatando por id.
     *
     * Ordena SEMPRE por medido_em, nunca por recebido_em nem só por id: a regra (c) da Etapa 17
     * grava leituras retroativas, e uma leitura de 3 horas atrás pode ter recebido_em recente.
     *
     * Por instalação, o LATERAL pega a 1ª linha de idx_leituras_instalacao_medido (trabalho
     * constante, não cresce com o histórico); o DISTINCT ON escolhe a melhor entre as instalações da
     * lixeira. EXPLAIN ANALYZE no plano da Etapa 19: 0,7 ms para 20 lixeiras e 54 mil leituras,
     * contra 23 ms da subquery correlacionada.
     *
     * @param  list<int>  $lixeiraIds
     * @return Collection<int, object>
     */
    public function ultimasLeituras(array $lixeiraIds): Collection
    {
        if ($lixeiraIds === []) {
            return collect();
        }

        $marcas = implode(',', array_fill(0, count($lixeiraIds), '?'));

        $linhas = DB::select(
            "SELECT DISTINCT ON (i.lixeira_id)
                    i.lixeira_id, i.id AS instalacao_id,
                    d.id AS dispositivo_id, d.codigo AS dispositivo_codigo, d.tipo AS dispositivo_tipo,
                    ult.id, ult.medido_em, ult.recebido_em, ult.distancia_mm, ult.distancia_desvio_mm,
                    ult.leituras_rejeitadas, ult.peso_raw, ult.temperatura_c, ult.rssi,
                    ult.ocupacao_pct, ult.peso_kg
               FROM instalacoes i
               JOIN dispositivos d ON d.id = i.dispositivo_id
              CROSS JOIN LATERAL (
                    SELECT le.id, le.medido_em, le.recebido_em, le.distancia_mm, le.distancia_desvio_mm,
                           le.leituras_rejeitadas, le.peso_raw, le.temperatura_c, le.rssi,
                           le.ocupacao_pct, le.peso_kg
                      FROM leituras le
                     WHERE le.instalacao_id = i.id
                     ORDER BY le.medido_em DESC, le.id DESC
                     LIMIT 1) ult
              WHERE i.lixeira_id IN ({$marcas})
              ORDER BY i.lixeira_id, ult.medido_em DESC, ult.id DESC",
            $lixeiraIds,
        );

        return collect($linhas)->keyBy('lixeira_id');
    }

    /**
     * O instante da última coleta de cada lixeira (MAX de coletas.ocorrida_em), indexado por lixeira_id.
     * Lixeira sem coleta não aparece. Usa idx_coletas_lixeira_ocorrida. É o tempo do mundo físico
     * (`ocorrida_em`), não o de registro: a comparação com `medido_em` da última leitura é feita pelo
     * cliente (uma coleta posterior à última medição = ocupação atual desconhecida, CLAUDE.md §16).
     *
     * @param  list<int>  $lixeiraIds
     * @return Collection<int, string>
     */
    public function ultimasColetas(array $lixeiraIds): Collection
    {
        if ($lixeiraIds === []) {
            return collect();
        }

        return DB::table('coletas')
            ->whereIn('lixeira_id', $lixeiraIds)
            ->groupBy('lixeira_id')
            ->selectRaw('lixeira_id, MAX(ocorrida_em) AS ocorrida_em')
            ->pluck('ocorrida_em', 'lixeira_id');
    }

    /**
     * Alertas ABERTOS (resolvido_em IS NULL), agrupados por lixeira_id. Usa idx_alertas_abertos /
     * uq_alertas_aberto. Funciona com a lista vazia: é o estado em que o dashboard abre.
     *
     * @param  list<int>  $lixeiraIds
     * @return Collection<int, Collection<int, object>>
     */
    public function alertasAbertos(array $lixeiraIds): Collection
    {
        if ($lixeiraIds === []) {
            return collect();
        }

        return Alerta::query()
            ->whereNull('resolvido_em')
            ->whereIn('lixeira_id', $lixeiraIds)
            ->orderBy('aberto_em')
            ->orderBy('id')
            ->toBase()
            ->get(['id', 'lixeira_id', 'tipo', 'severidade', 'aberto_em', 'valor_disparo'])
            ->groupBy('lixeira_id');
    }
}
