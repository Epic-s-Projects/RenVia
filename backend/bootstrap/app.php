<?php

use App\Http\Middleware\AutenticarDispositivo;
use App\Http\Middleware\ExigirCorpoJson;
use App\Http\Middleware\ExigirPapelOrganizacional;
use App\Http\Middleware\ExigirSenhaDefinida;
use App\Http\Middleware\GarantirAcessoAtivo;
use App\Http\Respostas\ErroApi;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'dispositivo' => AutenticarDispositivo::class,
            'corpo.json' => ExigirCorpoJson::class,
            'usuario.ativo' => GarantirAcessoAtivo::class,
            // Etapa 24: primeiro acesso (403 senha_pendente) e isolamento institucional do
            // superadmin (403 acesso_negado nas rotas operacionais e de usuários).
            'senha.definida' => ExigirSenhaDefinida::class,
            'papel.organizacional' => ExigirPapelOrganizacional::class,
        ]);

        // Etapa 18: o padrão do Laravel manda o visitante não autenticado para route('login'),
        // que não existe (não há páginas web). Num pedido sem "Accept: application/json" isso viraria
        // RouteNotFoundException e 500. Sem redirecionamento, o ErroApi responde 401.
        $middleware->redirectGuestsTo(fn () => null);

        // O rate limit é por dispositivo_id (contrato §4.3), então o throttle precisa rodar
        // DEPOIS da autenticação. A ordem escrita na rota não basta: o Laravel reordena os
        // middlewares da sua lista de prioridade, e o ThrottleRequests seria movido para antes
        // do SubstituteBindings do grupo "api", ou seja, antes de "dispositivo".
        $middleware->prependToPriorityList(
            before: ThrottleRequests::class,
            prepend: AutenticarDispositivo::class,
        );
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        // Toda rota da API devolve o formato único de erro (contrato §4.1), inclusive 404 de
        // rota inexistente e 405, que acontecem antes de qualquer middleware. A decisão é pelo
        // caminho, então vale mesmo sem "Accept: application/json".
        $exceptions->render(
            fn (Throwable $e, Request $request) => $request->is('api/*') ? ErroApi::deExcecao($e) : null,
        );
    })->create();
