<?php

use App\Http\Controllers\LixeiraController;
use Illuminate\Support\Facades\Route;

Route::get(
    '/lixeiras/listar',
    [LixeiraController::class, 'listar']
);

Route::get(
    '/lixeiras/{lixeira}/exibir',
    [LixeiraController::class, 'exibir']
);

Route::post(
    '/lixeiras/cadastrar',
    [LixeiraController::class, 'cadastrar']
);

Route::patch(
    '/lixeiras/{lixeira}/atualizar',
    [LixeiraController::class, 'atualizar']
);

Route::delete(
    '/lixeiras/{lixeira}/deletar',
    [LixeiraController::class, 'deletar']
);