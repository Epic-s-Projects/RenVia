<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * Campos de cadastro e configuração de uma lixeira (Etapa 20). Cada campo é validado sozinho aqui,
 * com os limites dos CHECKs e dos tipos das colunas (database/03_lixeiras.sql). As regras ENTRE
 * campos (zona morta < altura, limiares, histerese) dependem dos valores atuais numa atualização e
 * ficam em Lixeira::errosDeConfiguracao(), chamada pelo controller com os valores já mesclados.
 *
 * ativo não é editável aqui: há rotas próprias (ativar/desativar).
 */
abstract class LixeiraRequest extends CadastroRequest
{
    /** @return array<string, list<string>> */
    protected function regrasDosCampos(string $presenca): array
    {
        return [
            'codigo' => ['bail', $presenca, 'string', 'filled', 'max:32'],
            'descricao' => ['bail', $presenca, 'string', 'filled', 'max:120'],
            // NUMERIC(9,6): mais de 6 casas seria arredondado em silêncio pelo banco.
            'latitude' => ['bail', $presenca, 'numeric:strict', 'between:-90,90', 'decimal:0,6'],
            'longitude' => ['bail', $presenca, 'numeric:strict', 'between:-180,180', 'decimal:0,6'],
            'altura_util_mm' => ['bail', $presenca, 'integer:strict', 'between:1,2147483647'],
            'zona_morta_mm' => ['bail', 'sometimes', 'integer:strict', 'between:0,2147483647'],
            // NUMERIC(6,2): até 9999,99.
            'volume_util_l' => ['bail', $presenca, 'numeric:strict', 'gt:0', 'max:9999.99', 'decimal:0,2'],
            'limiar_atencao' => ['bail', 'sometimes', 'integer:strict', 'between:0,100'],
            'limiar_critico' => ['bail', 'sometimes', 'integer:strict', 'between:0,100'],
            'histerese_pct' => ['bail', 'sometimes', 'integer:strict', 'between:0,20'],
            'intervalo_envio_s' => ['bail', 'sometimes', 'integer:strict', 'between:1,2147483647'],
            'ativo' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return parent::messages() + ['gt' => 'O campo :attribute deve ser maior que :value.'];
    }
}
