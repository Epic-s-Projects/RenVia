<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Respostas\UsuarioJson;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * GET /api/v1/auth/me: quem está logado. O React usa para saber o papel e a organização
 * (organizacao = null para o superadmin).
 */
class UsuarioAtualController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        return response()->json(['usuario' => UsuarioJson::de($request->user())], 200, [], JSON_UNESCAPED_UNICODE);
    }
}
