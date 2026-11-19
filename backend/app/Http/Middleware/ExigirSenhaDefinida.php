<?php

namespace App\Http\Middleware;

use App\Http\Respostas\ErroApi;
use App\Models\Usuario;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Alias "senha.definida" (Etapa 24). Roda DEPOIS de auth:sanctum e usuario.ativo, em toda rota de
 * usuário EXCETO /auth/me, /auth/senha, /auth/primeiro-acesso e /auth/logout (o mínimo para concluir
 * o primeiro acesso).
 *
 * Enquanto usuarios.senha_definida_em for NULL (conta criada ou senha redefinida por outra pessoa),
 * responde 403 senha_pendente. A proteção real é esta; o React só usa precisa_trocar_senha de
 * /auth/me para levar o usuário à tela certa sem provocar uma requisição proibida.
 *
 * Ordem (routes/api.php): auth:sanctum (401) → usuario.ativo (401) → senha.definida (403
 * senha_pendente) → papel.organizacional (403 acesso_negado). Quem não tem sessão continua
 * recebendo 401, e quem está desativado continua perdendo a sessão, antes desta checagem.
 *
 * NÃO é aplicado às rotas de dispositivo (outro fluxo de autenticação, CLAUDE.md §9).
 * Falha fechado: sem usuário autenticado, 401.
 */
class ExigirSenhaDefinida
{
    public function handle(Request $request, Closure $next): Response
    {
        $usuario = $request->user();

        if (! $usuario instanceof Usuario) {
            return ErroApi::sessaoAusente();
        }

        if ($usuario->precisaTrocarSenha()) {
            return ErroApi::senhaPendente();
        }

        return $next($request);
    }
}
