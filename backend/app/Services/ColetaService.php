<?php

namespace App\Services;

use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Usuario;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Registro de coletas (esvaziamentos) das origens `manual` (Etapa 20) e `rfid` (Etapa 41).
 *
 * `inferida` fica fora: depende do limiar de queda sustentada, que ainda é palpite, sem dados reais
 * para calibrar.
 *
 * As duas origens passam pelo MESMO núcleo (`registrar()`): deduplicação, snapshot, regra das duas
 * coletas sem medição e resolução dos alertas existem em um lugar só. A diferença é quem chama:
 * a coleta manual vem da sessão de um usuário (ColetaController); a coleta por RFID vem do evento
 * `rfid_lido` de um dispositivo (EventoService), que já identificou o cartão e o usuário e grava o
 * evento na MESMA transação (evento_id e tag_rfid_uid, exigidos por chk_coletas_rfid_dados).
 *
 * Numa transação, com a linha da LIXEIRA travada (FOR UPDATE):
 * 1. deduplicação (CLAUDE.md §11.5): se já existe coleta da mesma lixeira com ocorrida_em a até
 *    JANELA_DEDUPLICACAO_S segundos, devolve a existente e não grava outra (duplo clique, reenvio);
 * 2. snapshot: ocupacao_antes e peso_antes_kg vêm da última leitura da lixeira (de TODAS as
 *    instalações) com medido_em <= ocorrida_em. Sem leitura: recusa (ocupacao_antes é NOT NULL e
 *    não se inventa dado, CLAUDE.md §5). ETAPA 35: `ocupacao_antes` é a ocupação OPERACIONAL imediatamente
 *    antes da coleta, não "a última medição" a qualquer custo. Se já existe uma coleta ANTERIOR a esta
 *    e POSTERIOR à última medição (duas coletas sem leitura no meio), a ocupação antes desta NÃO é a
 *    medida (95 %): numa lixeira SIMULADA a operacional já era 0 % (primeira coleta), então grava 0 e
 *    peso_antes_kg NULL; numa lixeira REAL ela é desconhecida e a coleta é recusada (422
 *    sem_medicao_apos_coleta), porque a coluna é NOT NULL e não se inventa dado. Coletas já gravadas
 *    não são reinterpretadas;
 * 3. grava a coleta (usuario_id = quem registrou; evento_id e tag_rfid_uid só na origem rfid);
 * 4. resolve os alertas abertos da lixeira com motivo_resolucao = 'coleta' (CLAUDE.md §12.1).
 *
 * Locks: só a lixeira. A telemetria trava dispositivo → lixeira, sempre nessa ordem; aqui não há
 * lock de dispositivo, então não há ciclo. Enquanto a coleta grava, a ingestão da mesma lixeira
 * espera (e vice-versa), e a avaliação de alertas vê o estado já atualizado.
 */
class ColetaService
{
    /**
     * Janela da deduplicação, em segundos (CLAUDE.md §11.5). Constante nomeada, como AlertaService::N
     * e ConsultaLixeiras::FATOR_OFFLINE: é heurística, a ajustar depois do uso real.
     */
    public const JANELA_DEDUPLICACAO_S = 60;

    /**
     * Coleta MANUAL: quem registra é o usuário da sessão.
     *
     * @return array{erro: 'sem_leitura'|'sem_medicao_apos_coleta'}|array{coleta_id: int, nova: bool}
     */
    public function registrarManual(Usuario $usuario, Lixeira $lixeira, CarbonImmutable $ocorridaEm): array
    {
        return $this->registrar($usuario, $lixeira, $ocorridaEm, 'manual', null, null);
    }

    /**
     * Coleta por RFID: o cartão já foi reconhecido como de $usuario (ativo, da organização da lixeira)
     * pelo EventoService, que também gravou o evento $eventoId. Chamada DENTRO da transação dele: se
     * algo inesperado falhar, evento e coleta voltam juntos (nada de coleta sem evento, nem o contrário).
     * Um retorno de erro de domínio (sem_leitura, sem_medicao_apos_coleta) NÃO desfaz o evento: ele é a
     * trilha de auditoria de que o cartão foi lido.
     *
     * @return array{erro: 'sem_leitura'|'sem_medicao_apos_coleta'}|array{coleta_id: int, nova: bool}
     */
    public function registrarPorRfid(Usuario $usuario, Lixeira $lixeira, CarbonImmutable $ocorridaEm, int $eventoId, string $uid): array
    {
        return $this->registrar($usuario, $lixeira, $ocorridaEm, 'rfid', $eventoId, $uid);
    }

    /**
     * Núcleo comum. Roda numa transação própria (ou num savepoint, quando o chamador já abriu uma).
     *
     * @param  'manual'|'rfid'  $origem
     * @return array{erro: 'sem_leitura'|'sem_medicao_apos_coleta'}|array{coleta_id: int, nova: bool}
     */
    private function registrar(Usuario $usuario, Lixeira $lixeira, CarbonImmutable $ocorridaEm, string $origem, ?int $eventoId, ?string $uid): array
    {
        $ocorrida = $ocorridaEm->format(TelemetriaService::FORMATO_BANCO);

        return DB::transaction(function () use ($usuario, $lixeira, $ocorridaEm, $ocorrida, $origem, $eventoId, $uid): array {
            Lixeira::whereKey($lixeira->id)->lockForUpdate()->firstOrFail();

            $existente = DB::table('coletas')
                ->where('lixeira_id', $lixeira->id)
                ->whereBetween('ocorrida_em', [
                    $ocorridaEm->subSeconds(self::JANELA_DEDUPLICACAO_S)->format(TelemetriaService::FORMATO_BANCO),
                    $ocorridaEm->addSeconds(self::JANELA_DEDUPLICACAO_S)->format(TelemetriaService::FORMATO_BANCO),
                ])
                ->orderBy('id')
                ->value('id');

            if ($existente !== null) {
                return ['coleta_id' => (int) $existente, 'nova' => false];
            }

            $leitura = DB::table('leituras as le')
                ->join('instalacoes as i', 'i.id', '=', 'le.instalacao_id')
                ->join('dispositivos as d', 'd.id', '=', 'i.dispositivo_id')
                ->where('i.lixeira_id', $lixeira->id)
                ->where('le.medido_em', '<=', $ocorrida)
                ->orderByDesc('le.medido_em')
                ->orderByDesc('le.id')
                ->first(['le.ocupacao_pct', 'le.peso_kg', 'le.medido_em', 'd.tipo as dispositivo_tipo']);

            if ($leitura === null) {
                return ['erro' => 'sem_leitura'];
            }

            $ocupacaoAntes = $leitura->ocupacao_pct;
            $pesoAntes = $leitura->peso_kg;

            // Coleta anterior a esta e posterior à última medição (a dedup de 60 s já tirou as vizinhas).
            $anterior = DB::table('coletas')->where('lixeira_id', $lixeira->id)->where('ocorrida_em', '<=', $ocorrida)->max('ocorrida_em');

            if ($anterior !== null && CarbonImmutable::parse($anterior, 'UTC')->gt(CarbonImmutable::parse($leitura->medido_em, 'UTC'))) {
                $origemAtual = DB::table('instalacoes as i')->join('dispositivos as d', 'd.id', '=', 'i.dispositivo_id')
                    ->where('i.lixeira_id', $lixeira->id)->whereNull('i.encerrada_em')->value('d.tipo') ?? 'sem_dispositivo';

                if (! ConsultaLixeiras::coletaSimulada($leitura->dispositivo_tipo, $origemAtual)) {
                    return ['erro' => 'sem_medicao_apos_coleta'];
                }

                $ocupacaoAntes = 0;
                $pesoAntes = null;
            }

            // Relógio do PHP para created_at/updated_at, como o AlertaService (CLAUDE.md §6.3).
            $agora = CarbonImmutable::now('UTC')->format(TelemetriaService::FORMATO_BANCO);

            $id = DB::table('coletas')->insertGetId([
                'lixeira_id' => $lixeira->id,
                'usuario_id' => $usuario->id,
                'evento_id' => $eventoId,
                'tag_rfid_uid' => $uid,
                'ocorrida_em' => $ocorrida,
                'origem' => $origem,
                'ocupacao_antes' => $ocupacaoAntes,
                'peso_antes_kg' => $pesoAntes,
                'created_at' => $agora,
                'updated_at' => $agora,
            ]);

            // Só os alertas abertos ATÉ o instante da coleta: um alerta aberto depois dela (coleta
            // registrada com atraso) não foi resolvido por ela. GREATEST com reconhecido_em pelo
            // mesmo motivo do AlertaService (chk_alertas_ordem_ciclo); aberto_em <= ocorrida_em
            // garante chk_alertas_resolvido.
            DB::update(
                "UPDATE alertas SET resolvido_em = GREATEST(CAST(? AS timestamptz), reconhecido_em), motivo_resolucao = 'coleta', updated_at = ?
                 WHERE lixeira_id = ? AND resolvido_em IS NULL AND aberto_em <= CAST(? AS timestamptz)",
                [$ocorrida, $agora, $lixeira->id, $ocorrida],
            );

            return ['coleta_id' => $id, 'nova' => true];
        });
    }
}
