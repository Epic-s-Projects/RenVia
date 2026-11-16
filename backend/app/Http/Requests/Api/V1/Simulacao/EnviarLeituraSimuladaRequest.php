<?php

namespace App\Http\Requests\Api\V1\Simulacao;

/**
 * POST /api/v1/simulacao/lixeiras/{id}/leituras: o corpo traz SÓ a ocupação desejada.
 *
 * Tudo o que identifica ou data a leitura é decidido pelo SERVIDOR (SimulacaoManual): o navegador não
 * escolhe boot_count, sequência, horário, dispositivo, origem nem a distância. Mandar qualquer um deles
 * é 422 explícito ("prohibited"), em vez de ser ignorado em silêncio, para ninguém achar que funcionou.
 */
class EnviarLeituraSimuladaRequest extends SimulacaoRequest
{
    /** Campos que o navegador nunca decide. */
    public const PROIBIDOS = [
        'boot_count', 'sequencia', 'medido_em', 'recebido_em', 'uptime_ms', 'uptime_envio_ms',
        'dispositivo_id', 'dispositivo', 'instalacao_id', 'lixeira_id', 'organizacao_id',
        'origem', 'tipo', 'distancia_mm', 'ocupacao_gravada', 'rssi', 'token',
    ];

    public function rules(): array
    {
        return ['ocupacao_pct' => ['bail', 'required', 'integer:strict', 'between:0,100']]
            + array_fill_keys(self::PROIBIDOS, ['prohibited']);
    }

    public function messages(): array
    {
        return parent::messages() + [
            'ocupacao_pct.required' => 'Informe a ocupação desejada (0 a 100).',
            'ocupacao_pct.integer' => 'A ocupação deve ser um número inteiro (0 a 100).',
            'ocupacao_pct.between' => 'A ocupação deve estar entre 0 e 100.',
        ];
    }
}
