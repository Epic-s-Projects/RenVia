<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * POST /api/v1/instalacoes (Etapa 20).
 *
 * - iniciada_em é sempre AGORA (servidor): não vem do frontend. Um início no passado poderia
 *   sobrepor o período de uma instalação já encerrada da mesma lixeira.
 * - Calibração de peso (CLAUDE.md §11.4): peso_offset e peso_escala vêm JUNTOS ou nenhum dos dois;
 *   peso_escala POSITIVA (o CHECK do banco só proíbe zero, e uma escala negativa daria peso
 *   negativo, clampado para 0 em silêncio). NUMERIC(12,4): até 8 dígitos inteiros e 4 decimais.
 * - Não há edição de calibração: recalibrar = encerrar e criar outra instalação. O peso_kg já gravado
 *   continua coerente com a calibração da instalação em que foi medido.
 */
class CriarInstalacaoRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [
            'dispositivo_id' => ['bail', 'required', 'integer:strict', 'min:1'],
            'lixeira_id' => ['bail', 'required', 'integer:strict', 'min:1'],
            'peso_offset' => ['bail', 'nullable', 'required_with:peso_escala', 'integer:strict', 'between:-2147483648,2147483647'],
            'peso_escala' => ['bail', 'nullable', 'required_with:peso_offset', 'numeric:strict', 'gt:0', 'max:99999999.9999', 'decimal:0,4'],
            'observacao' => ['bail', 'sometimes', 'string', 'max:2000'],
            'iniciada_em' => ['prohibited'],
            'encerrada_em' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return parent::messages() + [
            'gt' => 'O campo :attribute deve ser maior que :value.',
            'required_with' => 'Informe peso_offset e peso_escala juntos (calibração de peso).',
        ];
    }
}
