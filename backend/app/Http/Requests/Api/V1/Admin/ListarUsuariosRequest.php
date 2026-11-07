<?php

namespace App\Http\Requests\Api\V1\Admin;

use App\Http\Requests\Api\V1\ListarPaginadoRequest;

/** GET /api/v1/usuarios: paginação e filtros opcionais por papel e situação (Etapa 20). */
class ListarUsuariosRequest extends ListarPaginadoRequest
{
    protected function filtros(): array
    {
        return [
            'papel' => ['sometimes', 'in:superadmin,admin,operador'],
            'ativo' => ['sometimes', 'in:true,false,1,0'],
        ];
    }
}
