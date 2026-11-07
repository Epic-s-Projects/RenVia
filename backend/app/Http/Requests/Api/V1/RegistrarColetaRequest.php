<?php

namespace App\Http\Requests\Api\V1;

use Carbon\CarbonImmutable;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * POST /api/v1/lixeiras/{id}/coletas: coleta MANUAL (Etapa 20).
 *
 * O corpo é opcional: sem ocorrida_em, a coleta é "agora" (relógio do servidor). Com ocorrida_em
 * (registro feito depois do esvaziamento), vale a mesma faixa de um dispositivo real (§11.6):
 * até 30 dias antes e até 5 min depois de agora, limites inclusivos.
 *
 * origem, usuario_id, evento_id, tag_rfid_uid e ocupacao_antes são "prohibited": quem registra é o
 * usuário da sessão, a origem é sempre manual e o snapshot vem da última leitura. Nada disso vem do
 * frontend.
 */
class RegistrarColetaRequest extends FormRequest
{
    private const LIMITE_RETROATIVO_DIAS = 30;

    private const LIMITE_FUTURO_MINUTOS = 5;

    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'ocorrida_em' => ['sometimes', 'date_format:Y-m-d\TH:i:s\Z,Y-m-d\TH:i:s.v\Z'],
            'origem' => ['prohibited'],
            'usuario_id' => ['prohibited'],
            'evento_id' => ['prohibited'],
            'tag_rfid_uid' => ['prohibited'],
            'ocupacao_antes' => ['prohibited'],
            'peso_antes_kg' => ['prohibited'],
        ];
    }

    public function after(): array
    {
        return [function (Validator $validador): void {
            if ($validador->errors()->has('ocorrida_em') || ! $this->filled('ocorrida_em')) {
                return;
            }

            $agora = CarbonImmutable::now('UTC');
            $instante = $this->ocorridaEm();

            if ($instante->lt($agora->subDays(self::LIMITE_RETROATIVO_DIAS)) || $instante->gt($agora->addMinutes(self::LIMITE_FUTURO_MINUTOS))) {
                $validador->errors()->add('ocorrida_em', 'ocorrida_em deve estar entre 30 dias atrás e 5 minutos à frente do horário do servidor.');
            }
        }];
    }

    public function ocorridaEm(): CarbonImmutable
    {
        return $this->filled('ocorrida_em')
            ? CarbonImmutable::parse($this->input('ocorrida_em'), 'UTC')->utc()
            : CarbonImmutable::now('UTC');
    }

    public function messages(): array
    {
        return [
            'date_format' => ':attribute deve ser um instante ISO 8601 em UTC, como 2026-11-02T18:45:00Z (fração de segundo, se houver, com 3 dígitos).',
            'prohibited' => ':attribute não pode ser enviado: é definido pelo servidor.',
        ];
    }

    public function attributes(): array
    {
        $campos = array_keys($this->rules());

        return array_combine($campos, $campos);
    }
}
