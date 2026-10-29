<?php

namespace App\Http\Requests\Api\V1;

use App\Services\TelemetriaService;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Validação do ENVELOPE de POST /api/v1/telemetria (contrato §5.3 e §4.4).
 *
 * Envelope inválido = 422 na requisição inteira (via ErroApi). Os ITENS de "leituras" não
 * são validados aqui: item inválido não derruba o lote, vira "rejeitada" dentro de um 200,
 * e isso é feito no TelemetriaService.
 */
class TelemetriaRequest extends FormRequest
{
    /** A autenticação do dispositivo já foi feita pelo middleware AutenticarDispositivo. */
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            // "list" exige array JSON; um objeto ({"a": 1}) seria aceito por "array".
            'leituras' => ['bail', 'required', 'list', 'between:1,50'],
            'firmware' => ['bail', 'sometimes', 'string', 'between:1,32'],
            // Obrigatório só se algum item usar uptime_ms; isso é conferido por item.
            'uptime_envio_ms' => ['bail', 'sometimes', 'integer:strict', 'min:0'],
        ];
    }

    public function messages(): array
    {
        return TelemetriaService::MENSAGENS;
    }

    public function attributes(): array
    {
        return TelemetriaService::nomesDosCampos($this->rules());
    }
}
