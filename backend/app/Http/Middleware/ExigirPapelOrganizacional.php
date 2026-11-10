<?php

namespace App\Http\Middleware;

use App\Http\Respostas\ErroApi;
use App\Models\Usuario;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Alias "papel.organizacional" (Etapa 24). Primeira barreira do isolamento institucional: o
 * SUPERADMIN administra só o cadastro das organizações e recebe 403 acesso_negado em TODA rota
 * operacional (lixeiras, leituras, alertas, coletas, dispositivos, instalações) e de usuários.
 *
 * Vem antes de qualquer busca ou validação: a resposta é a mesma para id existente, inexistente ou
 * de qualquer organização, e não é uma lista vazia (que pareceria "não há dados").
 *
 * As outras camadas (cada uma basta sozinha para não vazar):
 * - scopes visivelPara: não devolvem nenhum registro ao superadmin;
 * - Policies: não dão nenhum privilégio operacional ao superadmin.
 * tests/Feature/ArquiteturaRotasTest.php falha se uma rota de usuário fora da lista institucional
 * ficar sem este middleware.
 *
 * Admin e operador passam direto: o isolamento entre organizações continua no scope (404 idêntico a
 * inexistente). Falha fechado: sem usuário autenticado, 401.
 */
class ExigirPapelOrganizacional
{
    public function handle(Request $request, Closure $next): Response
    {
        $usuario = $request->user();

        if (! $usuario instanceof Usuario) {
            return ErroApi::sessaoAusente();
        }

        if ($usuario->ehSuperadmin()) {
            return ErroApi::superadminSemAcessoOperacional();
        }

        return $next($request);
    }
}
