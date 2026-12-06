<?php

namespace App\Services;

/**
 * Regras do UID de cartão RFID (MFRC522), compartilhadas pelo registro de coleta por RFID
 * (EventoService) e pelo comando de vínculo (renvia:vincular-cartao).
 *
 * O UID é só um NÚMERO DE SÉRIE: pode ser lido e copiado por qualquer leitor. Ele identifica um
 * cartão cadastrado, NUNCA prova quem está com ele. A confiança do registro vem do token do
 * dispositivo (instalação ativa, organização da lixeira) somada ao cadastro do cartão num usuário
 * ativo da mesma organização (CLAUDE.md §11.5).
 */
final class CartaoRfid
{
    /**
     * Formato aceito: 4, 7 ou 10 bytes em hexadecimal, sem separadores (8, 14 ou 20 caracteres),
     * como o firmware envia (maiúsculas, compacto). Cabe em VARCHAR(32) (usuarios e coletas).
     */
    private const FORMATO = '/\A(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})\z/';

    /**
     * UID normalizado (maiúsculas) ou null quando não é um UID válido. Sem aparar espaços nem
     * remover separadores: o que não bate no formato exato é inválido, nunca "consertado" em silêncio.
     */
    public static function normalizar(mixed $uid): ?string
    {
        if (! is_string($uid)) {
            return null;
        }

        $uid = strtoupper($uid);

        return preg_match(self::FORMATO, $uid) === 1 ? $uid : null;
    }
}
