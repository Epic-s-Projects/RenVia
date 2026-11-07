<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\EventoRequest;
use App\Http\Respostas\ErroApi;
use App\Services\EventoService;
use Illuminate\Http\JsonResponse;

/**
 * POST /api/v1/eventos (contrato de telemetria §6).
 *
 * Antes de chegar aqui, os mesmos passos da telemetria: AutenticarDispositivo (401/403/409, registra
 * ultimo_contato_em), throttle:dispositivo (429; o balde de 10/min é COMPARTILHADO com a telemetria)
 * e ExigirCorpoJson (400/413/415). Depois, EventoRequest (422 validacao_falhou).
 */
class EventoController extends Controller
{
    public function __invoke(EventoRequest $request, EventoService $eventos): JsonResponse
    {
        $resultado = $eventos->registrar(
            $request->attributes->get('dispositivo'),
            $request->attributes->get('instalacao'),
            $request->validated(),
            $request->payload(),
        );

        if (isset($resultado['erro'])) {
            return ErroApi::resposta(
                422,
                'tempo_invalido',
                'O horário do evento está fora da faixa aceita para este dispositivo.',
                [$resultado['erro']['campo'] => [$resultado['erro']['mensagem']]],
            );
        }

        return response()->json(['evento' => $resultado['evento']], 201, [], JSON_UNESCAPED_UNICODE);
    }
}
