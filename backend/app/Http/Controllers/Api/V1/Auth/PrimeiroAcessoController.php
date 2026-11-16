<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Auth\PrimeiroAcessoRequest;
use App\Http\Respostas\ErroApi;
use App\Services\GestaoDeUsuarios;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;

/**
 * PUT /api/v1/auth/primeiro-acesso (Etapa 27): o titular, autenticado pela senha temporária no login,
 * cria a senha pessoal informando só a nova e a confirmação.
 *
 * Por que é seguro não pedir a temporária de novo:
 * - a sessão só existe porque o login conferiu a temporária (LoginController, attemptWhen) e é
 *   regenerada em seguida; o usuário vem exclusivamente dela, nunca do corpo;
 * - a rota fica sob auth:sanctum + usuario.ativo + CSRF (grupo stateful), então sem sessão é 401 e sem
 *   X-XSRF-TOKEN é 419;
 * - só funciona enquanto senha_definida_em for NULL (409 `primeiro_acesso_concluido` depois), conferido
 *   de novo no banco com a linha travada (GestaoDeUsuarios::concluirPrimeiroAcesso). Não serve para
 *   trocar a senha de conta já configurada: isso é PUT /auth/senha, que exige a senha atual;
 * - fica FORA de senha.definida de propósito (é por ela que a conta pendente sai do bloqueio), como
 *   /auth/me, /auth/senha e /auth/logout; todo o resto continua 403 senha_pendente.
 *
 * Como em PUT /auth/senha, as OUTRAS sessões do usuário caem (AuthenticateSession) e a atual continua.
 */
class PrimeiroAcessoController extends Controller
{
    public function __invoke(PrimeiroAcessoRequest $request, GestaoDeUsuarios $gestao): Response|JsonResponse
    {
        if (! $gestao->concluirPrimeiroAcesso($request->user(), $request->validated('password'))) {
            // Corrida: outra requisição da mesma conta concluiu entre o authorize() e o lock.
            return ErroApi::primeiroAcessoConcluido();
        }

        return response()->noContent();
    }
}
