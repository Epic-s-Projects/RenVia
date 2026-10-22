<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * GET /api/v1/dispositivo: diagnóstico para quem monta o hardware ou o simulador.
 * Responde "o token funciona E o dispositivo está vinculado a tal lixeira".
 * A autenticação e a resolução da instalação ficam no middleware AutenticarDispositivo.
 */
class DispositivoController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $dispositivo = $request->attributes->get('dispositivo');
        $instalacao = $request->attributes->get('instalacao');

        return response()->json([
            'dispositivo' => [
                'id' => $dispositivo->id,
                'codigo' => $dispositivo->codigo,
                'tipo' => $dispositivo->tipo,
            ],
            'instalacao' => [
                'id' => $instalacao->id,
                'lixeira' => [
                    'codigo' => $instalacao->lixeira->codigo,
                ],
            ],
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }
}
