<?php

namespace App\Http\Requests\Api\V1\Admin;

use Illuminate\Validation\Rule;

/**
 * PATCH /api/v1/usuarios/{id} (Etapa 20): nome, e-mail e papel.
 *
 * - papel só entre admin e operador (nunca promove a superadmin) e exige UsuarioPolicy::administrar
 *   (não em si mesmo, não num superadmin), conferido no controller;
 * - organizacao_id é proibido: um usuário nunca muda de organização (isolamento, autoria de coletas);
 * - password é proibido: a senha tem rotas próprias (PUT /auth/senha e PUT /usuarios/{id}/senha);
 * - ativo tem rotas próprias (ativar/desativar).
 */
class AtualizarUsuarioRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [
            'name' => ['bail', 'sometimes', 'string', 'filled', 'max:120'],
            'email' => ['bail', 'sometimes', 'string', 'email', 'max:160', Rule::unique('usuarios', 'email')->ignore((int) $this->route('id'))],
            'papel' => ['bail', 'sometimes', 'string', 'in:admin,operador'],
            'organizacao_id' => ['prohibited'],
            'password' => ['prohibited'],
            'ativo' => ['prohibited'],
            'tag_rfid_uid' => ['prohibited'],
            // Etapa 24: só o fluxo de senha grava (cadastro/redefinição → NULL; troca própria → agora).
            'senha_definida_em' => ['prohibited'],
        ];
    }
}
