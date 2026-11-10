<?php

namespace App\Services;

/**
 * Senha temporária de uma conta criada (ou redefinida) por OUTRA pessoa (Etapa 24).
 *
 * - Gerada pelo Laravel, nunca escolhida por quem cadastra.
 * - random_int() usa o gerador criptograficamente seguro do sistema operacional (CSPRNG).
 * - 16 símbolos de um alfabeto de 56 (sem 0/O, 1/l/I, que se confundem ao ditar ou copiar à mão):
 *   16 × log2(56) ≈ 93 bits. Em quatro grupos de 4 separados por hífen, para ser lida e digitada
 *   sem erro (os hífens fazem parte da senha).
 * - O texto claro existe só na resposta que a gerou (Cache-Control: no-store) ou na saída do comando
 *   de recuperação. Nunca vai para o banco (só o hash, pelo cast "hashed" do Usuario), log, cache,
 *   URL ou arquivo.
 *
 * NÃO confundir com o token Bearer do ESP32 (CredencialDeDispositivo): são credenciais
 * independentes, de fluxos de autenticação separados (CLAUDE.md §9).
 */
class SenhaTemporaria
{
    public const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

    public const GRUPOS = 4;

    public const POR_GRUPO = 4;

    public static function gerar(): string
    {
        $ultimo = strlen(self::ALFABETO) - 1;
        $grupos = [];

        for ($g = 0; $g < self::GRUPOS; $g++) {
            $grupo = '';
            for ($i = 0; $i < self::POR_GRUPO; $i++) {
                $grupo .= self::ALFABETO[random_int(0, $ultimo)];
            }
            $grupos[] = $grupo;
        }

        return implode('-', $grupos);
    }
}
