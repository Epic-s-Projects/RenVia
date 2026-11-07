<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Base dos Form Requests das consultas do dashboard (Etapa 19): paginação e instantes.
 *
 * Valor fora do limite é 422 (formato único de erro, contrato §4.1), NUNCA um ajuste silencioso:
 * um por_pagina=1000 que virasse 500 faria o cliente achar que recebeu o que pediu.
 *
 * authorize() é true: o isolamento por organização é feito no controller pelo scope visivelPara
 * (CLAUDE.md §7), não aqui. Estes requests só validam parâmetros de consulta.
 */
abstract class ConsultaRequest extends FormRequest
{
    /** Instantes ISO 8601 em UTC com Z; fração de segundo, se houver, com 3 dígitos (a mesma que a API devolve). */
    protected const FORMATO_INSTANTE = 'date_format:Y-m-d\TH:i:s\Z,Y-m-d\TH:i:s.v\Z';

    public function authorize(): bool
    {
        return true;
    }

    /** Limite superior de por_pagina de cada consulta. */
    abstract protected function porPaginaMaximo(): int;

    abstract protected function porPaginaPadrao(): int;

    /** @return array<string, list<string>> */
    protected function regrasDePaginacao(): array
    {
        return [
            'pagina' => ['sometimes', 'integer', 'min:1', 'max:100000'],
            'por_pagina' => ['sometimes', 'integer', 'min:1', 'max:'.$this->porPaginaMaximo()],
        ];
    }

    public function pagina(): int
    {
        return $this->integer('pagina', 1);
    }

    public function porPagina(): int
    {
        return $this->integer('por_pagina', $this->porPaginaPadrao());
    }

    public function messages(): array
    {
        return [
            'integer' => ':attribute deve ser um número inteiro.',
            'min' => ':attribute deve ser no mínimo :min.',
            'max' => ':attribute deve ser no máximo :max.',
            'in' => ':attribute inválido. Valores aceitos: :values.',
            'date_format' => ':attribute deve ser um instante ISO 8601 em UTC, como 2026-11-02T18:45:00Z (fração de segundo, se houver, com 3 dígitos).',
        ];
    }

    /** O nome do campo na mensagem é o próprio nome do parâmetro (por_pagina), não "por pagina". */
    public function attributes(): array
    {
        $campos = array_keys($this->rules());

        return array_combine($campos, $campos);
    }
}
