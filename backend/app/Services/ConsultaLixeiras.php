<?php

namespace App\Services;

use App\Models\Alerta;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Consultas e regras de LEITURA do dashboard (Etapa 19): o que a listagem e o detalhe das lixeiras
 * mostram além do cadastro. Não grava nada e NÃO é usado pela ingestão de telemetria (o
 * TelemetriaService e o AlertaService não foram tocados).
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
