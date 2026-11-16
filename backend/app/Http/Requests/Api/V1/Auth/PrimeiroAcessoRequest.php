<?php

namespace App\Http\Requests\Api\V1\Auth;

use App\Http\Respostas\ErroApi;
use App\Models\Usuario;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;

/**
 * PUT /api/v1/auth/primeiro-acesso (Etapa 27): corpo SÓ com a senha nova e a confirmação.
 *
 * O titular já provou a senha temporária no login (a sessão só existe por isso), então ela não é pedida
 * de novo. O usuário é SEMPRE o da sessão ($this->user()): o corpo não traz id, e-mail nem nada que
 * identifique a conta. `senha_atual`, `papel`, `organizacao_id` e `senha_definida_em` são "prohibited"
 * (422 explícito, nada é ignorado em silêncio): quem mandar `senha_atual` está usando o contrato errado.
 *
 * Ordem: sessão (401, auth:sanctum) → conta ainda pendente (409, aqui) → validação (422). A conta já
 * configurada recebe 409 ANTES de qualquer validação, então esta rota não revela nada sobre ela e nunca
 * serve de segunda via de troca de senha.
 */
class PrimeiroAcessoRequest extends FormRequest
{
    public function authorize(): bool
    {
        $usuario = $this->user();

        if (! $usuario instanceof Usuario || ! $usuario->precisaTrocarSenha()) {
            throw new HttpResponseException(ErroApi::primeiroAcessoConcluido());
        }

        return true;
    }

    public function rules(): array
    {
        return [
            'password' => [
                'required', 'string', 'max:255', 'confirmed', Password::min(8),
                // A nova senha não pode ser a temporária (o hash atual do usuário É o da temporária).
                function (string $atributo, mixed $valor, \Closure $falhar): void {
                    if (is_string($valor) && Hash::check($valor, (string) $this->user()->getAuthPassword())) {
                        $falhar('A nova senha precisa ser diferente da senha temporária.');
                    }
                },
            ],
            'senha_atual' => ['prohibited'],
            'papel' => ['prohibited'],
            'organizacao_id' => ['prohibited'],
            'senha_definida_em' => ['prohibited'],
        ];
    }
}
