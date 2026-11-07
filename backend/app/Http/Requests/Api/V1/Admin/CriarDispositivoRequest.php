<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * POST /api/v1/dispositivos (Etapa 20).
 *
 * - tipo (real | simulado) só é escolhido aqui. Mudar depois alteraria a plausibilidade temporal
 *   (§11.6) e o significado de boot_count (§11.2) das leituras já gravadas.
 * - firmware, rssi e ultimo_contato_em são estado reportado pelo dispositivo; token_hash é gerado
 *   pelo servidor. Enviar qualquer um deles = 422.
 */
class CriarDispositivoRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [
            'organizacao_id' => $this->regraDeOrganizacaoNaCriacao(),
            'codigo' => ['bail', 'required', 'string', 'filled', 'max:32'],
            'tipo' => ['bail', 'required', 'string', 'in:real,simulado'],
        ] + self::camposDoDispositivo();
    }

    /** Campos que o frontend nunca envia, nem na criação nem na atualização. */
    public static function camposDoDispositivo(): array
    {
        return [
            'token' => ['prohibited'],
            'token_hash' => ['prohibited'],
            'firmware' => ['prohibited'],
            'rssi' => ['prohibited'],
            'ultimo_contato_em' => ['prohibited'],
            'ativo' => ['prohibited'],
        ];
    }
}
