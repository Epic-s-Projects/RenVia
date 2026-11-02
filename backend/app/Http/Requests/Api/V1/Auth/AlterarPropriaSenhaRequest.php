<?php

namespace App\Http\Requests\Api\V1\Auth;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rules\Password;

/**
 * PUT /api/v1/auth/senha: o usuário troca a PRÓPRIA senha, informando a atual.
 *
 * papel e organizacao_id são "prohibited": mandar qualquer um dos dois dá 422 explícito, em vez de
 * ser ignorado em silêncio. Eles estão no $fillable do Usuario (CLAUDE.md §14).
 */
class AlterarPropriaSenhaRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            // Confere contra a senha do usuário logado no guard "web" (sessão).
            'senha_atual' => ['required', 'string', 'current_password:web'],
            'password' => ['required', 'string', 'max:255', 'confirmed', 'different:senha_atual', Password::min(8)],
            'papel' => ['prohibited'],
            'organizacao_id' => ['prohibited'],
        ];
    }
}
