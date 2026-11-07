<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * PATCH /api/v1/dispositivos/{id} (Etapa 20). Só o código administrativo é editável. Organização e
 * tipo não mudam depois da criação (ver CriarDispositivoRequest); ativo tem rotas próprias.
 */
class AtualizarDispositivoRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [
            'codigo' => ['bail', 'sometimes', 'string', 'filled', 'max:32'],
            'organizacao_id' => ['prohibited'],
            'tipo' => ['prohibited'],
        ] + CriarDispositivoRequest::camposDoDispositivo();
    }
}
