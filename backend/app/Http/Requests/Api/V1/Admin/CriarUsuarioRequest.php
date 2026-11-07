<?php

namespace App\Http\Requests\Api\V1\Admin;

use Illuminate\Validation\Rules\Password;

/**
 * POST /api/v1/usuarios (Etapa 20). Não há cadastro público: só admin e superadmin chegam aqui
 * (UsuarioPolicy::create).
 *
 * - papel ∈ {admin, operador}: superadmin NUNCA é criado pela API (o primeiro vem do seeder; admin não
 *   cria nem promove superadmin, CLAUDE.md §8);
 * - organizacao_id: obrigatória para o superadmin, proibida para o admin (é a dele);
 * - a senha inicial é definida por quem cria e comunicada ao usuário (redefinição administrativa,
 *   decisão (b) da Etapa 18; não há e-mail);
 * - tag_rfid_uid (RFID fora do MVP, dado pessoal) e ativo (rotas próprias) não são aceitos.
 */
class CriarUsuarioRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [
            'organizacao_id' => $this->regraDeOrganizacaoNaCriacao(),
            'name' => ['bail', 'required', 'string', 'filled', 'max:120'],
            'email' => ['bail', 'required', 'string', 'email', 'max:160', 'unique:usuarios,email'],
            'password' => ['bail', 'required', 'string', 'max:255', 'confirmed', Password::min(8)],
            'papel' => ['bail', 'required', 'string', 'in:admin,operador'],
            'tag_rfid_uid' => ['prohibited'],
            'ativo' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return parent::messages() + ['password.min' => 'A senha deve ter no mínimo :min caracteres.'];
    }
}
