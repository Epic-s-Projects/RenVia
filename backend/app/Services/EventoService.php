<?php

namespace App\Services;

use App\Http\Requests\Api\V1\EventoRequest;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use stdClass;

/**
 * Registro de eventos pontuais do dispositivo (contrato de telemetria §6, Etapa 20).
 *
 * Recebe os dados já validados pelo EventoRequest (tipo, estrutura do tempo e payload) e:
 * 1. resolve ocorrido_em (modo A ou B) e confere a plausibilidade pelo tipo do dispositivo
 *    (RegraDeTempo, a MESMA regra da telemetria);
 * 2. grava UMA linha em eventos.
 *
 * O que este serviço NÃO faz, por decisão:
 * - o evento `boot` NÃO atualiza dispositivos.firmware: a telemetria é a única fonte (contrato §5.7);
 * - `rfid_lido` só é registrado, sem criar coleta (RFID fora do MVP). Nada se perde: um backfill
 *   futuro pode criar as coletas a partir destes eventos, e coletas.evento_id é UNIQUE;
 * - não há idempotência: eventos não têm chave única (contrato §6.6). O firmware só reenvia em
 *   timeout/5xx, nunca depois de um 201.
 */
class EventoService
{
    /**
     * @param  array{tipo: string, ocorrido_em?: string, uptime_ms?: int, uptime_envio_ms?: int}  $dados
     * @return array{erro: array{campo: string, mensagem: string}}|array{evento: array<string, mixed>}
     */
    public function registrar(Dispositivo $dispositivo, Instalacao $instalacao, array $dados, stdClass $payload): array
    {
        // Um único instante por requisição: coluna recebido_em, modo B, plausibilidade e resposta.
        $recebidoEm = CarbonImmutable::now('UTC');
        $limites = RegraDeTempo::limites($dispositivo, $recebidoEm);

        $tempo = RegraDeTempo::resolver($dados, 'ocorrido_em', $dados, $recebidoEm, $limites);

        if (isset($tempo['fora_da_faixa'])) {
            return ['erro' => ['campo' => $tempo['fora_da_faixa'], 'mensagem' => RegraDeTempo::mensagemForaDaFaixa($limites)]];
        }

        $ocorridoEm = $tempo['instante'];

        // Pelo query builder, com os instantes como texto ISO com Z e microssegundos, como em
        // leituras (CLAUDE.md §6.6): um Carbon como binding perderia o fuso e a fração.
        $id = DB::table('eventos')->insertGetId([
            'instalacao_id' => $instalacao->id,
            'tipo' => $dados['tipo'],
            'ocorrido_em' => $ocorridoEm->format(TelemetriaService::FORMATO_BANCO),
            'recebido_em' => $recebidoEm->format(TelemetriaService::FORMATO_BANCO),
            'payload' => EventoRequest::jsonDoPayload($payload),
        ]);

        return ['evento' => [
            'id' => $id,
            'tipo' => $dados['tipo'],
            'ocorrido_em' => $ocorridoEm->format(RegraDeTempo::FORMATO_RESPOSTA),
            'recebido_em' => $recebidoEm->format(RegraDeTempo::FORMATO_RESPOSTA),
        ]];
    }
}
