<?php

use App\Http\Controllers\UsuarioController;
use Illuminate\Support\Facades\Route;

Route::get(
    '/usuarios/listar',
    [UsuarioController::class, 'listar']
);

Route::get(
    '/usuarios/{organizacao}/exibir',
    [UsuarioController::class, 'exibir']
);

Route::post(
    '/usuarios/registrar',
    [UsuarioController::class, 'registrar']
);

Route::patch(
    '/usuarios/{organizacao}/atualizar',
    [UsuarioController::class, 'atualizar']
);

Route::delete(
    '/usuarios/{organizacao}/deletar',
    [UsuarioController::class, 'deletar']
);