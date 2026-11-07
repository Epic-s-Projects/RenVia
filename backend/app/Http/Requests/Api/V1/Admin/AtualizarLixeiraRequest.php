<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * PATCH /api/v1/lixeiras/{id} (Etapa 20): atualização parcial. Só os campos enviados mudam.
 * organizacao_id é proibido: uma lixeira nunca muda de organização (histórico de leituras, alertas e
 * coletas).
 */
class AtualizarLixeiraRequest extends LixeiraRequest
{
    public function rules(): array
    {
        return ['organizacao_id' => ['prohibited']] + $this->regrasDosCampos('sometimes');
    }
}
