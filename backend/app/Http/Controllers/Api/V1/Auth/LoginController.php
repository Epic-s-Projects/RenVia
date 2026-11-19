<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Auth\LoginRequest;
use App\Http\Respostas\ErroApi;
use App\Http\Respostas\UsuarioJson;
use App\Models\Usuario;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;

/**
 * POST /api/v1/auth/login (Sanctum em modo SPA, CLAUDE.md §9).
 *
 * Antes, o React chama GET /sanctum/csrf-cookie e devolve o valor do cookie XSRF-TOKEN no cabeçalho
 * X-XSRF-TOKEN (o cliente de api/cliente.ts faz isso). Em caso de sucesso, a sessão vai num cookie HttpOnly.
 */
class LoginController extends Controller
{
    public function __invoke(LoginRequest $request): JsonResponse
    {
        // Sem sessão = a requisição não veio de uma origem listada em SANCTUM_STATEFUL_DOMAINS, então
        // o Sanctum não iniciou sessão nem CSRF. Sem este aviso o login "funcionaria" sem cookie
        // nenhum. Causa mais comum: o React aberto em 127.0.0.1 em vez de localhost (CLAUDE.md §9).
        if (! $request->hasSession()) {
            return ErroApi::resposta(
                403,
                'acesso_negado',
                'Login só é aceito a partir do frontend configurado (SANCTUM_STATEFUL_DOMAINS). Confira se o navegador usa "localhost", e não "127.0.0.1".'
            );
        }

        // attemptWhen: senha certa E acesso ativo (usuário e organização). Qualquer falha dá a MESMA
        // resposta (decisão 4). O Laravel executa isto em tempo constante (Timebox), para o tempo
        // de resposta não revelar se o e-mail existe.
        $autenticado = Auth::guard('web')->attemptWhen(
            $request->safe()->only(['email', 'password']),
            fn (Usuario $usuario) => $usuario->temAcessoAtivo(),
        );

        if (! $autenticado) {
            return ErroApi::credenciaisInvalidas();
        }

        // Nova identificação de sessão após o login (impede fixação de sessão).
        $request->session()->regenerate();

        return response()->json(
            ['usuario' => UsuarioJson::de(Auth::guard('web')->user())],
            200,
            [],
            JSON_UNESCAPED_UNICODE,
        );
    }
}
