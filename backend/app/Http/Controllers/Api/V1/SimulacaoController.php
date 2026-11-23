<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ErroDeSimulacao;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Simulacao\EnviarLeituraSimuladaRequest;
use App\Http\Requests\Api\V1\Simulacao\SimulacaoRequest;
use App\Services\SimulacaoManual;
use Illuminate\Http\JsonResponse;

/**
 * Simulador manual (Etapa 30, docs/api/contrato-simulacao.md). Só o admin da organização.
 *
 * - GET  /api/v1/simulacao/lixeiras                 lixeiras elegíveis agora
 * - GET  /api/v1/simulacao/lixeiras/{id}            uma elegível, com a situação dos alertas (estado e limites)
 * - POST /api/v1/simulacao/lixeiras/{id}/leituras   UMA leitura, com a ocupação desejada
 *
 * O controller só delega e formata: a regra está em SimulacaoManual, que usa o TelemetriaService.
 * Ordem das recusas: papel (403, no Form Request) → validação (422) → lixeira da organização (404)
 * → elegibilidade (409) → regras do envio (409/422).
 */
class SimulacaoController extends Controller
{
    public function listar(SimulacaoRequest $request, SimulacaoManual $simulacao): JsonResponse
    {
        return $this->responder(fn () => ['lixeiras' => $simulacao->elegiveis($request->user())], 200);
    }

    public function mostrar(SimulacaoRequest $request, SimulacaoManual $simulacao, int $id): JsonResponse
    {
        return $this->responder(fn () => ['lixeira' => $simulacao->situacao($request->user(), $id)], 200);
    }

    public function enviar(EnviarLeituraSimuladaRequest $request, SimulacaoManual $simulacao, int $id): JsonResponse
    {
        return $this->responder(fn () => $simulacao->enviar($request->user(), $id, (int) $request->validated('ocupacao_pct')), 201);
    }

    private function responder(callable $acao, int $status): JsonResponse
    {
        try {
            return response()->json($acao(), $status, [], JSON_UNESCAPED_UNICODE);
        } catch (ErroDeSimulacao $e) {
            return $e->resposta();
        }
    }
}
