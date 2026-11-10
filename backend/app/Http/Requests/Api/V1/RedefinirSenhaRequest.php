<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

/**
 * PUT /api/v1/usuarios/{id}/senha: redefinição ADMINISTRATIVA da senha de outro usuário.
 *
 * Etapa 24: o corpo é VAZIO. O admin não escolhe a senha de outra pessoa (nem forte, nem fraca): o
 * Laravel gera uma senha temporária e o alvo volta ao primeiro acesso. Mandar password ou
 * password_confirmation = 422.
 *
 * Quem pode redefinir a senha de quem é decidido no controller, nesta ordem: scope visivelPara
 * (outra organização = 404) e depois UsuarioPolicy::redefinirSenha (403). Por isso authorize() é
 * true: a autorização depende do usuário-alvo, que só é buscado no controller. (O superadmin nem
 * chega aqui: papel.organizacional → 403.)
 *
 * papel e organizacao_id são "prohibited" (422): estão no $fillable do Usuario, e esta rota nunca
 * pode servir para trocar papel ou organização (CLAUDE.md §14).
 */
class RedefinirSenhaRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'password' => ['prohibited'],
            'password_confirmation' => ['prohibited'],
            'senha_definida_em' => ['prohibited'],
            'papel' => ['prohibited'],
            'organizacao_id' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return [
            'password.prohibited' => 'A nova senha não é escolhida por quem redefine: o sistema gera uma senha temporária, que o usuário troca no próximo acesso.',
            'password_confirmation.prohibited' => 'A nova senha não é escolhida por quem redefine: o sistema gera uma senha temporária, que o usuário troca no próximo acesso.',
        ];
    }
}
