<?php

namespace App\Http\Requests\Api\V1;

/**
 * GET /api/v1/lixeiras: paginação e filtros (contrato-consultas.md §2).
 *
 * "origem" filtra pelo MESMO valor que a resposta traz em cada item (real, simulado ou
 * sem_dispositivo). "estado" filtra pelo estado derivado dos alertas abertos (CLAUDE.md §12.1).
 */
class ListarLixeirasRequest extends ConsultaRequest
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
        return $this->regrasDePaginacao() + [
            'ativo' => ['sometimes', 'in:true,false,1,0'],
            'estado' => ['sometimes', 'in:normal,atencao,critico'],
            'origem' => ['sometimes', 'in:real,simulado,sem_dispositivo'],
        ];
    }
}
