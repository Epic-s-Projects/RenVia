<?php

use App\Http\Controllers\UsuarioController;
use Illuminate\Support\Facades\Route;

Route::get(
    '/usuarios/listar',
    [UsuarioController::class, 'listar']
);

Route::get(
    '/usuarios/{usuario}/exibir',
    [UsuarioController::class, 'exibir']
);

Route::post(
    '/usuarios/registrar',
    [UsuarioController::class, 'registrar']
);

Route::patch(
    '/usuarios/{usuario}/atualizar',
    [UsuarioController::class, 'atualizar']
);

Route::delete(
    '/usuarios/{usuario}/deletar',
    [UsuarioController::class, 'deletar']
);