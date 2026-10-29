<?php

use App\Http\Controllers\Api\V1\DispositivoController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\TelemetriaController;
use Illuminate\Support\Facades\Route;

// O prefixo "api" vem do bootstrap/app.php; aqui fica a versão do contrato (§11).
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);

    // Rotas de dispositivo (ESP32/simulador): token próprio, contrato §2.
    // O throttle vem DEPOIS de "dispositivo": o limite é por dispositivo_id (§4.3), e um
    // único balde de 10/min vale para todas as rotas do grupo.
    Route::middleware(['dispositivo', 'throttle:dispositivo'])->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
        Route::post('/telemetria', TelemetriaController::class)->middleware('corpo.json');
    });
});
