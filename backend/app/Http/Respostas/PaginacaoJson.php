<?php

namespace App\Http\Respostas;

use Illuminate\Pagination\LengthAwarePaginator;

/** Bloco "paginacao" das listas da API de consulta. Sem links nem URLs: o React pede por número de página. */
class PaginacaoJson
{
    public static function de(LengthAwarePaginator $pagina): array
    {
        return [
            'pagina' => $pagina->currentPage(),
            'por_pagina' => $pagina->perPage(),
            'total' => $pagina->total(),
            'ultima_pagina' => $pagina->lastPage(),
        ];
    }
}
