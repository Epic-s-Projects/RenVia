<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * CNPJ FORMATADO, 00.000.000/0000-00 (14 dígitos), SEM conferir dígitos verificadores (CLAUDE.md §6.4).
 *
 * DECISÃO DE ESCOPO, deliberada: para fins acadêmicos e de demonstração, o RenVia valida o formato e a
 * unicidade do CNPJ, mas não exige dígitos verificadores matematicamente válidos. Aceita, por exemplo,
 * 11.111.111/1111-11 e 00.000.000/0000-00. Isto NÃO é uma falha do validador, e um CNPJ aceito aqui não
 * foi consultado na Receita Federal.
 *
 * É a mesma regra do CHECK chk_organizacoes_cnpj_formato do PostgreSQL. O valor é gravado formatado
 * (CHAR(18)), nunca sem máscara. A unicidade fica em OrganizacaoRequest (Rule::unique) e no banco.
 */
class Cnpj implements ValidationRule
{
    public const FORMATO = '/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/D'; // D: o "$" não aceita "\n" depois do último dígito

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value) || ! preg_match(self::FORMATO, $value)) {
            $fail('O campo :attribute deve ter 14 dígitos no formato 00.000.000/0000-00.');
        }
    }
}
