<?php

namespace App\Http\Requests\Api\V1;

use App\Services\RegraDeTempo;
use App\Services\TelemetriaService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;
use stdClass;

/**
 * Validação de POST /api/v1/eventos (contrato de telemetria §6.2 e §6.5). Erro = 422 na requisição
 * inteira (um evento por requisição, sem lote).
 *
 * Valida aqui: tipo, formato de ocorrido_em/uptime_ms/uptime_envio_ms, a ESTRUTURA do tempo (um dos
 * dois modos, RegraDeTempo) e o payload. A plausibilidade (tempo_invalido) depende do tipo do
 * dispositivo e do instante de recebimento: fica no EventoService.
 *
 * O payload é conferido no CORPO CRU: o PHP decodifica {} e [] para o mesmo array vazio, mas o
 * contrato aceita {} e rejeita [] (CHECK chk_eventos_payload_objeto).
 */
class EventoRequest extends FormRequest
{
    /** CHECK chk_eventos_tipo (database/08_eventos.sql). */
    public const TIPOS = ['boot', 'rfid_lido', 'aproximacao_pir', 'tampa_aberta', 'erro_sensor', 'wifi_reconectado'];

    /** Contrato §6.2: payload de no máximo 2 KB (medido no JSON compacto que vai para o banco). */
    public const PAYLOAD_MAXIMO_BYTES = 2048;

    private ?stdClass $payloadObjeto = null;

    /** A autenticação do dispositivo já foi feita pelo middleware AutenticarDispositivo. */
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'tipo' => ['bail', 'required', 'string', 'in:'.implode(',', self::TIPOS)],
            'ocorrido_em' => ['bail', 'sometimes', 'string', 'regex:'.RegraDeTempo::FORMATO_ISO_UTC],
            'uptime_ms' => ['bail', 'sometimes', 'integer:strict', 'min:0'],
            'uptime_envio_ms' => ['bail', 'sometimes', 'integer:strict', 'min:0'],
        ];
    }

    public function after(): array
    {
        return [
            fn (Validator $validador) => $this->validarPayload($validador),
            fn (Validator $validador) => $this->validarEstruturaDoTempo($validador),
        ];
    }

    private function validarPayload(Validator $validador): void
    {
        // Objeto JSON vira stdClass; lista vira array; escalares ficam como estão.
        $corpo = json_decode($this->getContent());

        if (! $corpo instanceof stdClass || ! property_exists($corpo, 'payload')) {
            // Payload omitido = {} (default do banco). Corpo que não é objeto já falhou em "tipo".
            $this->payloadObjeto = new stdClass;

            return;
        }

        if (! $corpo->payload instanceof stdClass) {
            $validador->errors()->add('payload', 'O payload deve ser um objeto JSON.');

            return;
        }

        $json = self::jsonDoPayload($corpo->payload);

        if (strlen($json) > self::PAYLOAD_MAXIMO_BYTES) {
            $validador->errors()->add('payload', 'O payload deve ter no máximo 2 KB.');

            return;
        }

        // O jsonb do PostgreSQL não guarda o caractere nulo: sem esta checagem o INSERT daria 500.
        if (str_contains($json, '\u0000')) {
            $validador->errors()->add('payload', 'O payload não pode conter o caractere nulo (\u0000).');

            return;
        }

        $this->payloadObjeto = $corpo->payload;
    }

    private function validarEstruturaDoTempo(Validator $validador): void
    {
        $erros = $validador->errors();

        // Com uptime_envio_ms de tipo errado, a comparação com uptime_ms não faz sentido.
        if ($erros->has('uptime_envio_ms')) {
            return;
        }

        $antes = $erros->toArray();
        $depois = RegraDeTempo::errosDeEstrutura($this->all(), 'ocorrido_em', $this->all(), 'no corpo', $antes);

        foreach ($depois as $campo => $mensagens) {
            foreach (array_slice($mensagens, count($antes[$campo] ?? [])) as $mensagem) {
                $erros->add($campo, $mensagem);
            }
        }
    }

    /** O payload já validado, como objeto ({} quando omitido). */
    public function payload(): stdClass
    {
        return $this->payloadObjeto ?? new stdClass;
    }

    /** JSON compacto do payload, exatamente o texto gravado na coluna jsonb. */
    public static function jsonDoPayload(stdClass $payload): string
    {
        return json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    public function messages(): array
    {
        return TelemetriaService::MENSAGENS + [
            'in' => 'O campo :attribute deve ser um de: :values.',
            'ocorrido_em.regex' => 'O campo ocorrido_em deve estar no formato ISO 8601 em UTC com sufixo Z (ex.: 2026-10-10T14:30:00Z).',
        ];
    }

    public function attributes(): array
    {
        return TelemetriaService::nomesDosCampos($this->rules());
    }
}
