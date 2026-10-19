<?php

use App\Http\Controllers\UsuarioController;
use Illuminate\Support\Facades\Route;

Route::get(
    '/lixeiras/listar',
    [UsuarioController::class, 'listar']
);

Route::get(
    '/lixeiras/{lixeira}/exibir',
    [UsuarioController::class, 'exibir']
);

Route::post(
    '/lixeiras/cadastrar',
    [UsuarioController::class, 'cadastrar']
);

Route::patch(
    '/lixeiras/{lixeira}/atualizar',
    [UsuarioController::class, 'atualizar']
);

Route::delete(
    '/lixeiras/{lixeira}/deletar',
    [UsuarioController::class, 'deletar']
);