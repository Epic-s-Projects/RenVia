<?php

namespace App\Http\Requests\Api\V1\Admin;

use App\Http\Requests\Api\V1\ListarPaginadoRequest;

/** GET /api/v1/dispositivos: paginação e filtros opcionais por tipo e situação (Etapa 20). */
class ListarDispositivosRequest extends ListarPaginadoRequest
{
    protected function filtros(): array
    {
        return [
            'tipo' => ['sometimes', 'in:real,simulado'],
            'ativo' => ['sometimes', 'in:true,false,1,0'],
        ];
    }
}
