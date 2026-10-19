<?php

use App\Http\Controllers\OrganizacaoController;
use Illuminate\Support\Facades\Route;

Route::get(
    '/organizacoes/listar',
    [OrganizacaoController::class, 'listar']
);

Route::get(
    '/organizacoes/{organizacao}/exibir',
    [OrganizacaoController::class, 'exibir']
);

Route::post(
    '/organizacoes/registrar',
    [OrganizacaoController::class, 'registrar']
);

Route::patch(
    '/organizacoes/{organizacao}/atualizar',
    [OrganizacaoController::class, 'atualizar']
);

Route::delete(
    '/organizacoes/{organizacao}/deletar',
    [OrganizacaoController::class, 'deletar']
);