<?php

use App\Http\Controllers\LixeiraController;
use Illuminate\Support\Facades\Route;

Route::prefix("lixeiras")
    ->controller(LixeiraController::class)
    ->group(function () {
        Route::get("/listar", "listar");
        Route::get("/{lixeira}/exibir", "exibir");
        Route::post("/cadastrar", "cadastrar");
        Route::patch("/{lixeira}/atualizar", "atualizar");
        Route::delete("/{lixeira}/deletar", "deletar");
    });
