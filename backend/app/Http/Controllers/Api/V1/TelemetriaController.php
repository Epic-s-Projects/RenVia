<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\TelemetriaRequest;
use App\Services\TelemetriaService;
use Illuminate\Http\JsonResponse;

/**
 * POST /api/v1/telemetria (contrato §5).
 *
 * Antes de chegar aqui: AutenticarDispositivo (401/403/409), throttle (429),
 * ExigirCorpoJson (400/413/415) e TelemetriaRequest (422 do envelope).
 * A regra de negócio fica no TelemetriaService; o controller só delega e formata.
 */
class TelemetriaController extends Controller
{
    public function __invoke(TelemetriaRequest $request, TelemetriaService $telemetria): JsonResponse
    {
        $instalacao = $request->attributes->get('instalacao');

        $resultado = $telemetria->processar(
            $request->attributes->get('dispositivo'),
            $instalacao,
            $request->validated(),
        );

        $corpo = [
            'resumo' => $resultado['resumo'],
            'resultados' => $resultado['resultados'],
            'configuracao' => [
                'intervalo_envio_s' => $instalacao->lixeira->intervalo_envio_s,
            ],
        ];

        // Campo ADITIVO (contrato §5.6.1): estado de ocupação da lixeira onde ESTE dispositivo está instalado
        // (a instalação vem do token, nunca do corpo), já lido depois do processamento. Sem estado confiável
        // o campo simplesmente não vai: o firmware nunca deve tomar a ausência por "normal".
        $estado = $telemetria->estadoParaDispositivo($instalacao->lixeira, $resultado);

        if ($estado !== null) {
            $corpo['lixeira'] = ['estado' => $estado];
        }

        $corpo['recebido_em'] = $resultado['recebido_em']->format(TelemetriaService::FORMATO_RESPOSTA);

        // 200 = requisição processada, mesmo que algum item seja duplicada ou rejeitada (§5.5).
        return response()->json($corpo, 200, [], JSON_UNESCAPED_UNICODE);
    }
}
