<?php

namespace App\Http\Requests\Api\V1;

/**
 * Listas administrativas sem filtros próprios (Etapa 20): só pagina e por_pagina, com as mesmas
 * regras das consultas (ConsultaRequest): fora do limite é 422, nunca ajuste silencioso.
 */
class ListarPaginadoRequest extends ConsultaRequest
{
    public const POR_PAGINA_PADRAO = 20;

    public const POR_PAGINA_MAXIMO = 100;

    protected function porPaginaPadrao(): int
    {
        return self::POR_PAGINA_PADRAO;
    }

    protected function porPaginaMaximo(): int
    {
        return self::POR_PAGINA_MAXIMO;
    }

    public function rules(): array
    {
        return $this->regrasDePaginacao() + $this->filtros();
    }

    /** Filtros extras das subclasses. */
    protected function filtros(): array
    {
        return [];
    }
}
