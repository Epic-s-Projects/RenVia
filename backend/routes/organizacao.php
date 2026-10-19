<?php

use App\Http\Controllers\OrganizacaoController;
use Illuminate\Support\Facades\Route;

Route::prefix("organizacoes")
    ->controller(OrganizacaoController::class)
    ->group(function () {
        Route::get("/listar", "listar");
        Route::get("/{organizacao}/exibir", "exibir");
        Route::post("/registrar", "registrar");
        Route::patch("/{organizacao}/atualizar", "atualizar");
        Route::delete("/{organizacao}/deletar", "deletar");
    });
