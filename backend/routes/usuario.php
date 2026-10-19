<?php

use App\Http\Controllers\UsuarioController;
use Illuminate\Support\Facades\Route;

Route::prefix("usuarios")
    ->controller(UsuarioController::class)
    ->group(function () {
        Route::get("/listar", "listar");
        Route::get("/{usuario}/exibir", "exibir");
        Route::post("/registrar", "registrar");
        Route::patch("/{usuario}/atualizar", "atualizar");
        Route::delete("/{usuario}/deletar", "deletar");
    });
