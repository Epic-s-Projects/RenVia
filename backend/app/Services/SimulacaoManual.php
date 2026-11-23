<?php

namespace App\Services;

use App\Exceptions\ErroDeSimulacao;
use App\Http\Respostas\Tempo;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Leitura;
use App\Models\Lixeira;
use App\Models\Usuario;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * SIMULADOR MANUAL (Etapa 30, Fase 1): o admin escolhe uma ocupação e envia UMA leitura de um
 * dispositivo SIMULADO, pelo dashboard.
 *
 * O QUE É: um caminho de entrada de telemetria autenticado por SESSÃO de usuário (admin) em vez de
 * token de dispositivo. A leitura entra pelo MESMO TelemetriaService de qualquer dispositivo
 * (validação, plausibilidade temporal, derivados, idempotência, lock, savepoint e alertas): este serviço
 * NÃO grava em `leituras` nem em `alertas`. Ele só substitui o que o middleware AutenticarDispositivo
 * fazia e o serviço não faz (dispositivo ativo, instalação ativa, ultimo_contato_em) e resolve os
 * identificadores que o navegador NÃO escolhe.
 *
 * QUEM RECEBE (regra de DADO, sem prefixo nem código): lixeira da organização do usuário, com
 * instalação ativa, cujo dispositivo tem `tipo = 'simulado'` e está ativo. É a regra ÚNICA: a idade da
 * lixeira, o número de leituras, alertas ou coletas não entram. Não há habilitação por ambiente nem
 * lista de exceções. Dispositivo `real` NUNCA, em nenhuma condição (inclusive a REN-001).
 *
 * IDENTIFICADORES, todos do SERVIDOR:
 * - boot_count = BOOT_COUNT, um NAMESPACE reservado e CONVENÇÃO PROVISÓRIA (ver a constante);
 * - sequencia = MAX(sequencia) + 1 da instalação nesse namespace, calculada com a linha do dispositivo
 *   TRAVADA (FOR UPDATE), então duas requisições simultâneas nunca escolhem a mesma;
 * - horário: o do relógio do servidor, no modo B do contrato (uptime_ms = uptime_envio_ms → medido_em =
 *   recebido_em do serviço, um relógio só) e, por ficar atrás da trava, em ordem estritamente crescente.
 */
class SimulacaoManual
{
    /**
     * Namespace de idempotência reservado à simulação MANUAL. CONVENÇÃO PROVISÓRIA (Etapa 30).
     *
     * A chave única é (instalacao_id, boot_count, sequencia). O histórico simulado anterior, gerado pelo
     * simulador Python já removido do projeto, usou max(último + 1, segundos desde 2026-01-01) por
     * campanha: em 16/11/2026 isso era ~27,2 milhões (verificado no banco: máximo de 27.200.437 e nenhuma
     * leitura >= 2 bilhões). Os dois espaços não se encontram, e as leituras antigas continuam gravadas
     * com os valores originais. Nenhum ESP32 real chega perto (a contagem dele cresce de 1 em 1 a cada boot).
     *
     * Serve também para DISTINGUIR a origem sem mudar o schema: boot_count >= BOOT_COUNT = leitura da
     * simulação manual (a análise que precisar excluí-las usa `boot_count < 2000000000`). Se a análise
     * passar a depender disso, o caminho correto é uma coluna `origem`, começando pelo script SQL.
     */
    public const BOOT_COUNT = 2_000_000_000;

    /** RSSI de uma leitura simulada quando o dispositivo ainda não tem um (valor neutro, documentado). */
    public const RSSI_PADRAO = -60;

    /** distancia_mm máxima aceita pelo contrato (TelemetriaService::REGRAS_ITEM). */
    public const DISTANCIA_MAXIMA_MM = 10000;

    /** Envios por minuto por usuário autenticado (limitador 'simulacao', AppServiceProvider). */
    public const LIMITE_POR_MINUTO = 20;

    public function __construct(
        private readonly TelemetriaService $telemetria,
        private readonly AlertaService $alertas,
        private readonly ConsultaLixeiras $consulta,
    ) {}

    // ---- consultas ------------------------------------------------------------------------------

    /**
     * Lixeiras que podem receber leitura agora: organização do usuário, instalação ativa de
     * dispositivo simulado e ativo. Aparecem sozinhas quando cumprem a regra.
     *
     * @return list<array<string, mixed>>
     */
    public function elegiveis(Usuario $usuario): array
    {
        $lixeiras = Lixeira::visivelPara($usuario)
            ->whereHas('instalacoes', fn ($q) => $q->ativa()->whereHas('dispositivo', fn ($d) => $d->where('tipo', 'simulado')->where('ativo', true)))
            ->with(['instalacoes' => fn ($q) => $q->ativa()->with('dispositivo')])
            ->orderBy('codigo')
            ->orderBy('id')
            ->get()
            ->values();

        return $this->itens($lixeiras);
    }

    /**
     * Uma lixeira elegível, com a situação dos alertas (estado e limites). As MESMAS recusas do envio (sem
     * instalação, dispositivo real ou inativo) valem aqui: não expõe o que o envio não aceitaria.
     *
     * @return array<string, mixed>
     */
    public function situacao(Usuario $usuario, int $lixeiraId): array
    {
        [$lixeira] = $this->resolver($usuario, $lixeiraId);

        return $this->itens(collect([$lixeira]))[0] + ['alertas' => $this->alertas->situacao($lixeira)];
    }

    // ---- envio ----------------------------------------------------------------------------------

    /**
     * Envia UMA leitura com a ocupação pedida.
     *
     * @return array<string, mixed>
     *
     * @throws ErroDeSimulacao
     */
    public function enviar(Usuario $usuario, int $lixeiraId, int $ocupacaoPedida): array
    {
        [$lixeira, $instalacao, $dispositivo] = $this->resolver($usuario, $lixeiraId);

        $distancia = $lixeira->distanciaPara($ocupacaoPedida);

        if ($distancia > self::DISTANCIA_MAXIMA_MM) {
            throw new ErroDeSimulacao(422, 'validacao_falhou', 'A altura útil desta lixeira passa do limite de distância aceito pela API (10.000 mm).', [
                'ocupacao_pct' => ["Esta ocupação exigiria uma distância de {$distancia} mm, acima do limite de ".self::DISTANCIA_MAXIMA_MM.' mm.'],
            ]);
        }

        // Como o middleware AutenticarDispositivo: o contato é registrado em toda requisição de
        // dispositivo ATIVO que chegou a este ponto (relógio do PostgreSQL, fora da transação abaixo).
        $dispositivo->registrarContato();

        return DB::transaction(function () use ($usuario, $lixeira, $instalacao, $dispositivo, $ocupacaoPedida, $distancia) {
            // Trava a linha do dispositivo ANTES de tomar o horário e a sequência: serializa os envios do
            // mesmo dispositivo (duplo clique, duas abas, dois admins). A ordem de locks é a da telemetria:
            // dispositivo → lixeira (esta, dentro do TelemetriaService).
            $travado = Dispositivo::whereKey($dispositivo->id)->lockForUpdate()->firstOrFail();

            // Reconferido SOB A TRAVA: a instalação pode ter sido encerrada, ou o dispositivo desativado,
            // entre a primeira checagem e agora. (`tipo` não muda depois de criado.)
            $this->conferirDispositivo($travado);
            $atual = Instalacao::ativa()->where('dispositivo_id', $travado->id)->first();

            if ($atual === null || $atual->id !== $instalacao->id) {
                throw new ErroDeSimulacao(409, 'sem_instalacao_ativa', 'O dispositivo não tem mais instalação ativa nesta lixeira.');
            }

            // O horário nunca pode ser <= ao da leitura mais recente da lixeira NEM ao da coleta mais recente: o
            // AlertaService trata o que não é POSTERIOR a esse instante (a fronteira, Etapa 34) como retroativo e
            // NÃO avalia (a leitura entraria no histórico sem poder abrir nem fechar alerta, em silêncio). Relógio
            // recuado, leitura de outra origem à frente, ou coleta registrada com horário futuro (o formulário de
            // coleta aceita até 5 min à frente).
            $maior = Leitura::whereIn('instalacao_id', Instalacao::select('id')->where('lixeira_id', $lixeira->id))->max('medido_em');
            $coleta = DB::table('coletas')->where('lixeira_id', $lixeira->id)->max('ocorrida_em');
            $referencia = collect([$maior, $coleta])->filter()->map(fn ($instante) => CarbonImmutable::parse($instante, 'UTC'))->max();

            if ($referencia !== null && ! CarbonImmutable::now('UTC')->gt($referencia)) {
                throw new ErroDeSimulacao(409, 'leitura_anterior_a_mais_recente', 'O relógio do servidor está atrás da leitura ou da coleta mais recente desta lixeira; a leitura não seria avaliada pelos alertas.', [
                    'leitura_mais_recente_em' => [Tempo::iso($referencia)],
                ]);
            }

            $ultima = DB::table('leituras')->where('instalacao_id', $instalacao->id)->where('boot_count', self::BOOT_COUNT)->max('sequencia');
            $sequencia = $ultima === null ? 0 : ((int) $ultima) + 1;

            // Modo B (contrato §7.2) com atraso zero: medido_em = recebido_em, os dois do relógio do serviço.
            $resultado = $this->telemetria->processar($travado, $instalacao, [
                'leituras' => [[
                    'boot_count' => self::BOOT_COUNT,
                    'sequencia' => $sequencia,
                    'distancia_mm' => $distancia,
                    'rssi' => $travado->rssi ?? self::RSSI_PADRAO,
                    'uptime_ms' => 1000,
                ]],
                'uptime_envio_ms' => 1000,
            ]);

            $item = $resultado['resultados'][0];

            if ($item['status'] === 'duplicada') {
                // Não deveria acontecer (namespace próprio + sequência sob trava). Se acontecer, é bug ou
                // colisão de verdade: nunca fingir que gravou.
                Log::error('Simulador manual: colisão de idempotência inesperada.', ['instalacao_id' => $instalacao->id, 'boot_count' => self::BOOT_COUNT, 'sequencia' => $sequencia]);

                throw new ErroDeSimulacao(409, 'colisao_de_idempotencia', 'A leitura colidiu com outra já gravada e foi descartada. Tente de novo.');
            }

            if ($item['status'] === 'rejeitada') {
                $erro = $item['erro'] ?? [];
                $persistencia = ($erro['codigo'] ?? null) === 'erro_persistencia';

                Log::error('Simulador manual: o TelemetriaService rejeitou a leitura.', ['lixeira_id' => $lixeira->id, 'erro' => $erro]);

                throw new ErroDeSimulacao(
                    $persistencia ? 500 : 422,
                    $persistencia ? 'erro_persistencia' : 'validacao_falhou',
                    $erro['mensagem'] ?? 'A leitura foi rejeitada.',
                    (array) ($erro['detalhes'] ?? []),
                );
            }

            $gravada = DB::table('leituras')
                ->where('instalacao_id', $instalacao->id)->where('boot_count', self::BOOT_COUNT)->where('sequencia', $sequencia)
                ->first(['id', 'medido_em', 'distancia_mm', 'ocupacao_pct']);

            Log::info('Simulador manual: leitura enviada.', [
                'usuario_id' => $usuario->id, 'lixeira_id' => $lixeira->id, 'dispositivo_id' => $travado->id,
                'boot_count' => self::BOOT_COUNT, 'sequencia' => $sequencia, 'ocupacao_pedida' => $ocupacaoPedida, 'ocupacao_gravada' => (int) $gravada->ocupacao_pct,
            ]);

            return [
                'leitura' => [
                    'id' => (int) $gravada->id,
                    'boot_count' => self::BOOT_COUNT,
                    'sequencia' => $sequencia,
                    'medido_em' => Tempo::iso($gravada->medido_em),
                    'distancia_mm' => (int) $gravada->distancia_mm,
                    'ocupacao_pedida' => $ocupacaoPedida,
                    'ocupacao_gravada' => (int) $gravada->ocupacao_pct,
                    // A distância é inteira em mm: com pouca altura útil nem todo percentual existe.
                    'exata' => (int) $gravada->ocupacao_pct === $ocupacaoPedida,
                ],
                'alertas' => $this->alertas->situacao($lixeira),
            ];
        });
    }

    // ---- elegibilidade --------------------------------------------------------------------------

    /**
     * A lixeira do usuário é elegível AGORA? Devolve [lixeira, instalação ativa, dispositivo].
     * Outra organização ou inexistente: 404 (ModelNotFound), idêntico. O resto, 409 com código próprio.
     *
     * @return array{0: Lixeira, 1: Instalacao, 2: Dispositivo}
     *
     * @throws ErroDeSimulacao
     */
    private function resolver(Usuario $usuario, int $lixeiraId): array
    {
        $lixeira = Lixeira::visivelPara($usuario)->findOrFail($lixeiraId);

        $instalacao = Instalacao::ativa()->where('lixeira_id', $lixeira->id)->with('dispositivo')->first();

        if ($instalacao === null) {
            throw new ErroDeSimulacao(409, 'sem_instalacao_ativa', 'A lixeira não tem dispositivo instalado: instale um dispositivo simulado nela para usar o simulador.');
        }

        $dispositivo = $instalacao->dispositivo;
        $this->conferirDispositivo($dispositivo);

        return [$lixeira, $instalacao, $dispositivo];
    }

    /** Dispositivo REAL nunca (inegociável); inativo, não. */
    private function conferirDispositivo(Dispositivo $dispositivo): void
    {
        if ($dispositivo->tipo !== 'simulado') {
            throw new ErroDeSimulacao(409, 'lixeira_nao_simulada', 'O dispositivo instalado nesta lixeira não é simulado: o simulador nunca envia leituras por dispositivos reais.');
        }

        if (! $dispositivo->ativo) {
            throw new ErroDeSimulacao(409, 'dispositivo_inativo', 'O dispositivo simulado instalado nesta lixeira está desativado. Reative-o para usar o simulador.');
        }
    }

    // ---- apresentação ---------------------------------------------------------------------------

    /** @return array{valor_pct: int|null, base: string, referencia_em: string|null} */
    private function operacional(?object $ultima, ?string $ultimaColeta): array
    {
        $o = ConsultaLixeiras::ocupacaoOperacional($ultima, $ultimaColeta, 'simulado');

        return ['valor_pct' => $o['valor_pct'], 'base' => $o['base'], 'referencia_em' => Tempo::iso($o['referencia_em'])];
    }

    /**
     * Itens da listagem, em lote: as últimas leituras (ConsultaLixeiras) e a contagem do histórico
     * saem numa consulta cada. Os ids vêm de Lixeira::visivelPara (CLAUDE.md §7).
     *
     * @param  Collection<int, Lixeira>  $lixeiras
     * @return list<array<string, mixed>>
     */
    private function itens(Collection $lixeiras): array
    {
        $ids = $lixeiras->pluck('id')->map(fn ($id) => (int) $id)->all();
        $ultimas = $this->consulta->ultimasLeituras($ids);
        $coletas = $this->consulta->ultimasColetas($ids);

        $historicos = $ids === [] ? collect() : DB::table('leituras as le')
            ->join('instalacoes as i', 'i.id', '=', 'le.instalacao_id')
            ->whereIn('i.lixeira_id', $ids)
            ->groupBy('i.lixeira_id')
            ->selectRaw('i.lixeira_id, count(*) as total, min(le.medido_em) as primeira')
            ->get()
            ->keyBy('lixeira_id');

        return $lixeiras->map(function (Lixeira $l) use ($ultimas, $coletas, $historicos): array {
            $ultima = $ultimas->get($l->id);
            $historico = $historicos->get($l->id);
            $dispositivo = $l->instalacoes->first()?->dispositivo;

            return [
                'id' => (int) $l->id,
                'codigo' => $l->codigo,
                'descricao' => $l->descricao,
                'ativo' => (bool) $l->ativo,
                'geometria' => [
                    'altura_util_mm' => (int) $l->altura_util_mm,
                    'zona_morta_mm' => (int) $l->zona_morta_mm,
                    'volume_util_l' => (float) $l->volume_util_l,
                ],
                // Passo mínimo entre duas ocupações (100 / curso útil, em pontos por mm). Acima de 1,00, nem todo
                // percentual existe e o resultado do envio pode vir aproximado.
                'resolucao_pct' => $l->resolucaoPct(),
                'limiares' => ['atencao' => (int) $l->limiar_atencao, 'critico' => (int) $l->limiar_critico, 'histerese_pct' => (int) $l->histerese_pct],
                'intervalo_envio_s' => (int) $l->intervalo_envio_s,
                'dispositivo' => $dispositivo === null ? null : ['id' => (int) $dispositivo->id, 'codigo' => $dispositivo->codigo, 'tipo' => $dispositivo->tipo],
                'ultima_leitura' => $ultima === null ? null : [
                    'ocupacao_pct' => (int) $ultima->ocupacao_pct,
                    'distancia_mm' => (int) $ultima->distancia_mm,
                    'medido_em' => Tempo::iso($ultima->medido_em),
                ],
                // Etapa 35: a ocupação OPERACIONAL (0 % depois de uma coleta simulada) ao lado da última leitura, que
                // continua sendo a medição. A elegibilidade já garante origem simulada (instalação ativa simulada).
                'ocupacao_operacional' => $this->operacional($ultima, $coletas->get($l->id)),
                'historico' => [
                    'total_leituras' => $historico === null ? 0 : (int) $historico->total,
                    'primeira_leitura_em' => $historico === null ? null : Tempo::iso($historico->primeira),
                ],
            ];
        })->all();
    }
}
