<?php

namespace App\Http\Respostas;

/**
 * Como uma coleta aparece nas respostas (Etapa 20). Lista explícita de campos: tag_rfid_uid (o UID
 * do cartão identifica uma pessoa, contrato §15.8) e o e-mail de quem registrou não saem.
 *
 * $coleta é uma linha do banco (valores em texto); $usuario é {id, name} ou null (origem inferida).
 */
class ColetaJson
{
    public static function de(object $coleta, ?object $usuario): array
    {
        return [
            'id' => (int) $coleta->id,
            'lixeira_id' => (int) $coleta->lixeira_id,
            'origem' => $coleta->origem,
            'ocorrida_em' => Tempo::iso($coleta->ocorrida_em),
            'ocupacao_antes' => (int) $coleta->ocupacao_antes,
            'peso_antes_kg' => $coleta->peso_antes_kg === null ? null : (float) $coleta->peso_antes_kg,
            'usuario' => $usuario === null ? null : ['id' => (int) $usuario->id, 'name' => $usuario->name],
            'evento_id' => $coleta->evento_id === null ? null : (int) $coleta->evento_id,
            'registrada_em' => Tempo::iso($coleta->created_at),
        ];
    }
}
