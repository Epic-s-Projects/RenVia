<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * Corpo das rotas do administrador INICIAL (Etapa 24, só superadmin):
 * - POST  /api/v1/organizacoes/{id}/administrador-inicial: name e email (designar);
 * - PATCH /api/v1/organizacoes/{id}/administrador-inicial: só email (corrigir antes da ativação).
 *
 * O superadmin NÃO escolhe a senha (password proibido: o Laravel gera a temporária) nem o papel (é
 * sempre admin), nem a organização (é a da rota). Admin e operador: 403 antes de validar.
 */
class AdministradorInicialRequest extends CadastroRequest
{
    protected function somenteSuperadmin(): bool
    {
        return true;
    }

    public function rules(): array
    {
        $corrigir = $this->isMethod('PATCH');

        return [
            'name' => $corrigir ? ['prohibited'] : ['bail', 'required', 'string', 'filled', 'max:120'],
            'email' => ['bail', 'required', 'string', 'email', 'max:160', 'unique:usuarios,email'],
            'password' => ['prohibited'],
            'password_confirmation' => ['prohibited'],
            'papel' => ['prohibited'],
            'organizacao_id' => ['prohibited'],
            'ativo' => ['prohibited'],
            'tag_rfid_uid' => ['prohibited'],
            'senha_definida_em' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return parent::messages() + [
            'password.prohibited' => 'A senha não é escolhida por quem cadastra: o sistema gera uma senha temporária, que o administrador troca no primeiro acesso.',
            'password_confirmation.prohibited' => 'A senha não é escolhida por quem cadastra: o sistema gera uma senha temporária, que o administrador troca no primeiro acesso.',
            'name.prohibited' => 'Antes da ativação, só o e-mail do administrador inicial pode ser corrigido.',
        ];
    }
}
