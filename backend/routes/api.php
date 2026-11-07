<?php

use App\Http\Controllers\Api\V1\Auth\AlterarPropriaSenhaController;
use App\Http\Controllers\Api\V1\Auth\LoginController;
use App\Http\Controllers\Api\V1\Auth\LogoutController;
use App\Http\Controllers\Api\V1\Auth\UsuarioAtualController;
use App\Http\Controllers\Api\V1\DispositivoController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\ListarAlertasController;
use App\Http\Controllers\Api\V1\ListarLeiturasController;
use App\Http\Controllers\Api\V1\ListarLixeirasController;
use App\Http\Controllers\Api\V1\MostrarLixeiraController;
use App\Http\Controllers\Api\V1\RedefinirSenhaController;
use App\Http\Controllers\Api\V1\TelemetriaController;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;

// O prefixo "api" vem do bootstrap/app.php; aqui fica a versão do contrato (§11).
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);

    // Rotas de dispositivo (ESP32/simulador): token próprio, contrato §2.
    // O throttle vem DEPOIS de "dispositivo": o limite é por dispositivo_id (§4.3), e um
    // único balde de 10/min vale para todas as rotas do grupo.
    // Este grupo NÃO passa por sessão, cookie nem CSRF (Etapa 18): o stateful do Sanctum é aplicado
    // só no grupo de usuários abaixo, nunca em todo o grupo "api" (statefulApi()).
    Route::middleware(['dispositivo', 'throttle:dispositivo'])->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
        Route::post('/telemetria', TelemetriaController::class)->middleware('corpo.json');
    });

    // Rotas de USUÁRIO (React), Sanctum em modo SPA (Etapa 18, CLAUDE.md §9 e
    // docs/api/contrato-usuarios.md). EnsureFrontendRequestsAreStateful liga sessão, cookies e
    // CSRF só para pedidos vindos de SANCTUM_STATEFUL_DOMAINS.
    Route::middleware(EnsureFrontendRequestsAreStateful::class)->group(function () {
        Route::post('/auth/login', LoginController::class)->middleware('throttle:login');

        // TODA rota de usuário além do login fica aqui dentro: auth:sanctum + usuario.ativo.
        // tests/Feature/ArquiteturaRotasTest.php falha se alguma rota de /api/v1 ficar sem eles.
        Route::middleware(['auth:sanctum', 'usuario.ativo'])->group(function () {
            Route::post('/auth/logout', LogoutController::class);
            Route::get('/auth/me', UsuarioAtualController::class);
            Route::put('/auth/senha', AlterarPropriaSenhaController::class);

            Route::put('/usuarios/{id}/senha', RedefinirSenhaController::class)
                ->where('id', '[1-9][0-9]{0,17}');

            // Consultas do dashboard (Etapa 19, docs/api/contrato-consultas.md). Só leitura. O
            // isolamento por organização é feito em cada controller (scope visivelPara, §7).
            Route::get('/lixeiras', ListarLixeirasController::class);
            Route::get('/lixeiras/{id}', MostrarLixeiraController::class)
                ->where('id', '[1-9][0-9]{0,17}');
            Route::get('/lixeiras/{id}/leituras', ListarLeiturasController::class)
                ->where('id', '[1-9][0-9]{0,17}');
            Route::get('/alertas', ListarAlertasController::class);
        });
    });
});
