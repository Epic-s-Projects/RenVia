<?php

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rules\Password;

/**
 * PUT /api/v1/usuarios/{id}/senha: redefinição ADMINISTRATIVA da senha de outro usuário.
 *
 * Só valida o corpo. Quem pode redefinir a senha de quem é decidido no controller, nesta ordem:
 * scope visivelPara (outra organização = 404) e depois UsuarioPolicy::redefinirSenha (403). Por
 * isso authorize() é true: a autorização depende do usuário-alvo, que só é buscado no controller.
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
            'password' => ['required', 'string', 'max:255', 'confirmed', Password::min(8)],
            'papel' => ['prohibited'],
            'organizacao_id' => ['prohibited'],
        ];
    }
}
