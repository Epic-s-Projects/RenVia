<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * POST /api/v1/lixeiras (Etapa 20). Campos sem valor usam os defaults do banco (zona morta 20 mm,
 * limiares 70/90, histerese 5, intervalo 900 s; Lixeira::PADROES).
 */
class CriarLixeiraRequest extends LixeiraRequest
{
    public function rules(): array
    {
        return ['organizacao_id' => $this->regraDeOrganizacaoNaCriacao()] + $this->regrasDosCampos('required');
    }
}
