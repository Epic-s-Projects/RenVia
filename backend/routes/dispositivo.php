<?php

use App\Http\Controllers\DispositivoController;
use Illuminate\Support\Facades\Route;

Route::prefix("dispositivos")
    ->controller(DispositivoController::class)
    ->group(function () {
        Route::get("/listar", "listar");
        Route::get("/{dispositivo}/exibir", "exibir");
        Route::post("/registrar", "registrar");
        Route::patch("/{dispositivo}/atualizar", "atualizar");
        Route::delete("/{dispositivo}/deletar", "deletar");
    });
