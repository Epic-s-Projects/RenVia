<?php

namespace App\Services;

use Illuminate\Support\Facades\Hash;

/**
 * Credencial de um dispositivo (contrato de telemetria §2.3), Etapa 20.
 *
 * Token = "<dispositivo_id>.<segredo>", com segredo de 32 bytes aleatórios em base64url (43
 * caracteres, sem ponto), igual ao DispositivoSeeder. O banco guarda SÓ o bcrypt do segredo
 * (token_hash); o id entra só na montagem do token. A autenticação (AutenticarDispositivo) não muda.
 *
 * O token em claro existe apenas na resposta da emissão (POST /dispositivos, só para dispositivo
 * real: o simulado nasce sem token na resposta) e da rotação (POST /dispositivos/{id}/token).
 * Nunca é gravado, logado nem devolvido de novo.
 */
final class CredencialDeDispositivo
{
    /** @return array{segredo: string, hash: string} */
    public static function gerar(): array
    {
        $segredo = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');

        return ['segredo' => $segredo, 'hash' => Hash::make($segredo)];
    }

    public static function token(int $dispositivoId, string $segredo): string
    {
        return "{$dispositivoId}.{$segredo}";
    }
}
