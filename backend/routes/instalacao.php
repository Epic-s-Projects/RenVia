<?php

use App\Http\Controllers\InstalacaoController;
use Illuminate\Support\Facades\Route;

Route::prefix('instalacoes')
    ->controller(InstalacaoController::class)
    ->group(function () {
        Route::get('/', 'listar');
        Route::post('/', 'iniciar');
        Route::get('/{instalacao}', 'exibir');
        Route::patch('/{instalacao}', 'atualizar');
        Route::patch('/{instalacao}/encerrar', 'encerrar');
    });