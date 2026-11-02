<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Auth\AlterarPropriaSenhaRequest;
use Illuminate\Http\Response;

/**
 * PUT /api/v1/auth/senha: o usuário troca a própria senha (exige a atual).
 *
 * Depois de uma redefinição administrativa o admin conhece a senha; esta rota é como o usuário a
 * troca. As OUTRAS sessões dele são encerradas pelo AuthenticateSession do Sanctum, que guarda o
 * hash da senha na sessão. A sessão atual continua: o hash novo é gravado nela ao fim desta
 * requisição, porque o objeto alterado aqui é o mesmo usuário do guard.
 */
class AlterarPropriaSenhaController extends Controller
{
    public function __invoke(AlterarPropriaSenhaRequest $request): Response
    {
        // forceFill só com a senha: nada do corpo vai para o Model em massa (CLAUDE.md §14).
        // O cast "hashed" do Usuario grava o hash, nunca o texto.
        $request->user()->forceFill(['password' => $request->validated('password')])->save();

        return response()->noContent();
    }
}
