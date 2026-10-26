<?php

use Illuminate\Contracts\Validation\ValidationRule;

class NaoZero implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (!is_numeric($value) || (float) $value == 0.0) {
            $fail("$attribute deve ser número e não pode ser igual a 0.");
        }
    }
}