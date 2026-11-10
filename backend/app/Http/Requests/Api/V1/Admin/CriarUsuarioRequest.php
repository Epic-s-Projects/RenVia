<?php

namespace App\Http\Requests\Api\V1\Admin;

/**
 * POST /api/v1/usuarios (Etapa 20, revisto na 24). Não há cadastro público: só o ADMIN chega aqui
 * (CadastroRequest::authorize + UsuarioPolicy::create), e cria na própria organização.
 *
 * - papel ∈ {admin, operador}: superadmin NUNCA é criado pela API (o primeiro vem do seeder; admin não
 *   cria nem promove superadmin, CLAUDE.md §8);
 * - organizacao_id: proibida (é a do admin logado);
 * - Etapa 24: password e password_confirmation PROIBIDOS. Quem cadastra não escolhe a senha de outra
 *   pessoa: o Laravel gera uma senha temporária (SenhaTemporaria), devolvida uma única vez, e a conta
 *   nasce com senha_definida_em NULL (troca obrigatória no primeiro acesso);
 * - tag_rfid_uid (RFID fora do MVP, dado pessoal), ativo (rotas próprias) e senha_definida_em (só o
 *   fluxo de senha a grava) não são aceitos.
 */
class CriarUsuarioRequest extends CadastroRequest
{
    public function rules(): array
    {
        return [
            'organizacao_id' => $this->regraDeOrganizacaoNaCriacao(),
            'name' => ['bail', 'required', 'string', 'filled', 'max:120'],
            'email' => ['bail', 'required', 'string', 'email', 'max:160', 'unique:usuarios,email'],
            'papel' => ['bail', 'required', 'string', 'in:admin,operador'],
            'password' => ['prohibited'],
            'password_confirmation' => ['prohibited'],
            'senha_definida_em' => ['prohibited'],
            'tag_rfid_uid' => ['prohibited'],
            'ativo' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return parent::messages() + [
            'password.prohibited' => 'A senha não é escolhida por quem cadastra: o sistema gera uma senha temporária, que o novo usuário troca no primeiro acesso.',
            'password_confirmation.prohibited' => 'A senha não é escolhida por quem cadastra: o sistema gera uma senha temporária, que o novo usuário troca no primeiro acesso.',
        ];
    }
}
