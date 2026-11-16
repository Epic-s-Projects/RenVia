<?php

namespace App\Http\Requests\Api\V1\Admin;

use App\Rules\Cnpj;
use Illuminate\Validation\Rule;

/**
 * Corpo de POST /api/v1/organizacoes e PATCH /api/v1/organizacoes/{id} (Etapa 20, só superadmin).
 *
 * - cnpj FORMATADO (00.000.000/0000-00) e único, SEM conferir dígitos verificadores (decisão acadêmica,
 *   ver App\Rules\Cnpj e CLAUDE.md §6.4). Nunca sem máscara, nunca VARCHAR(14). A mesma regra vale no
 *   POST e no PATCH;
 * - telefone: texto livre de até 30 caracteres (o contrato não fixa formato; a máscara é do frontend);
 * - tipo e estado: os CHECKs de database/01_organizacoes.sql (estado é só o formato ^[A-Z]{2}$, como
 *   no banco);
 * - ativo tem rotas próprias.
 */
class OrganizacaoRequest extends CadastroRequest
{
    public const TIPOS = ['universidade', 'empresa', 'escola', 'orgao_publico', 'outro'];

    protected function somenteSuperadmin(): bool
    {
        return true;
    }

    public function rules(): array
    {
        // PATCH tem {id} na rota: atualização parcial; POST cria e exige tudo.
        $id = $this->route('id');
        $presenca = $id === null ? 'required' : 'sometimes';

        return [
            'nome' => ['bail', $presenca, 'string', 'filled', 'max:150'],
            'cnpj' => ['bail', $presenca, 'string', new Cnpj, Rule::unique('organizacoes', 'cnpj')->ignore($id === null ? null : (int) $id)],
            'tipo' => ['bail', $presenca, 'string', 'in:'.implode(',', self::TIPOS)],
            'email' => ['bail', $presenca, 'string', 'email', 'max:160'],
            'telefone' => ['bail', $presenca, 'string', 'filled', 'max:30'],
            'cidade' => ['bail', $presenca, 'string', 'filled', 'max:100'],
            'estado' => ['bail', $presenca, 'string', 'regex:/^[A-Z]{2}$/'],
            'ativo' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return parent::messages() + ['estado.regex' => 'O campo estado deve ser a sigla da UF em maiúsculas (ex.: SP).'];
    }
}
