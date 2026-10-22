<?php

use App\Http\Controllers\Api\V1\DispositivoController;
use App\Http\Controllers\Api\V1\HealthController;
use Illuminate\Support\Facades\Route;

// O prefixo "api" vem do bootstrap/app.php; aqui fica a versão do contrato (§11).
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);

    // Rotas de dispositivo (ESP32/simulador): token próprio, contrato §2.
    Route::middleware('dispositivo')->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
    });
});
