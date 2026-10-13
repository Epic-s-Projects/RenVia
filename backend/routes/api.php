<?php

use App\Http\Controllers\OrganizacaoController;
use Illuminate\Support\Facades\Route;

Route::get(
    '/organizacoes/listar',
    [OrganizacaoController::class, 'listar']
);

Route::get(
    '/organizacoes/{Organizacao}/exibir',
    [OrganizacaoController::class, 'exibir']
);

Route::post(
    '/organizacoes/registrar',
    [OrganizacaoController::class, 'registrar']
);

Route::patch(
    '/organizacoes/{Organizacao}/atualizar',
    [OrganizacaoController::class, 'atualizar']
);

Route::delete(
    '/organizacoes/{Organizacao}/deletar',
    [OrganizacaoController::class, 'deletar']
);