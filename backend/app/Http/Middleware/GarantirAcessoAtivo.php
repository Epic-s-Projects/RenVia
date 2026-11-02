<?php

namespace App\Http\Middleware;

use App\Http\Respostas\ErroApi;
use App\Models\Usuario;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Alias "usuario.ativo". Roda DEPOIS de auth:sanctum em toda rota de usuário (Etapa 18).
 *
 * Por que existe: o login só confere "ativo" no momento do login. Sessões em arquivo não podem ser
 * listadas por usuário, então quem é desativado (ou tem a organização desativada) continuaria
 * logado até a sessão expirar. Aqui a conferência é feita a cada requisição, e a sessão é encerrada.
 *
 * Falha fechado: sem usuário autenticado (rota configurada sem auth:sanctum), responde 401 em vez
 * de deixar passar.
 */
class GarantirAcessoAtivo
{
    public function handle(Request $request, Closure $next): Response
    {
        $usuario = $request->user();

        if (! $usuario instanceof Usuario) {
            return ErroApi::sessaoAusente();
        }

        if (! $usuario->temAcessoAtivo()) {
            Auth::guard('web')->logout();

            if ($request->hasSession()) {
                $request->session()->invalidate();
                $request->session()->regenerateToken();
            }

            return ErroApi::sessaoAusente();
        }

        return $next($request);
    }
}
