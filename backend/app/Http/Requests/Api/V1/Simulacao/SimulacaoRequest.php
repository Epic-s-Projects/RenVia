<?php

namespace App\Http\Requests\Api\V1\Simulacao;

use App\Http\Requests\Api\V1\Admin\CadastroRequest;

/**
 * Base das rotas do simulador manual (Etapa 30): SÓ o admin (authorize() de CadastroRequest, 403 antes
 * de qualquer validação). O superadmin já recebe 403 antes, no middleware papel.organizacional.
 * As consultas (GET) não têm corpo: rules() vazio.
 */
class SimulacaoRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [];
    }
}
