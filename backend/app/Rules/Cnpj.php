<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * CNPJ FORMATADO com dígitos verificadores válidos (CLAUDE.md §6.4).
 *
 * O CHECK chk_organizacoes_cnpj_formato do PostgreSQL só confere o formato 00.000.000/0000-00; os
 * dígitos verificadores são conferidos aqui. O valor é gravado formatado (CHAR(18)), nunca sem máscara.
 */
class Cnpj implements ValidationRule
{
    public const FORMATO = '/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/';

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value) || ! preg_match(self::FORMATO, $value)) {
            $fail('O campo :attribute deve estar no formato 00.000.000/0000-00.');

            return;
        }

        if (! self::digitosValidos(preg_replace('/\D/', '', $value))) {
            $fail('O campo :attribute tem dígitos verificadores inválidos.');
        }
    }

    /** @param  string  $digitos  14 dígitos, sem máscara */
    public static function digitosValidos(string $digitos): bool
    {
        // 00.000.000/0000-00, 11.111.111/1111-11 etc. passam na conta, mas não são CNPJ.
        if (preg_match('/^(\d)\1{13}$/', $digitos)) {
            return false;
        }

        foreach ([12, 13] as $tamanho) {
            $pesos = $tamanho === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
            $soma = 0;

            foreach ($pesos as $i => $peso) {
                $soma += (int) $digitos[$i] * $peso;
            }

            $resto = $soma % 11;
            $digito = $resto < 2 ? 0 : 11 - $resto;

            if ((int) $digitos[$tamanho] !== $digito) {
                return false;
            }
        }

        return true;
    }
}
