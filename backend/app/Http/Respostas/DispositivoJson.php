<?php

namespace App\Http\Respostas;

use App\Models\Dispositivo;

/**
 * Como um dispositivo aparece nas rotas administrativas (Etapa 20). Lista explícita de campos:
 * token_hash nunca sai (o token em claro só aparece na emissão e na rotação, fora deste mapper).
 *
 * A conectividade (online/offline) não sai aqui: ela depende do intervalo da LIXEIRA em que o
 * dispositivo está instalado e é mostrada nas consultas de lixeiras (§10.2).
 */
class DispositivoJson
{
    /** @param  object|null  $instalacaoAtiva  {id, lixeira_id, lixeira_codigo} ou null */
    public static function de(Dispositivo $dispositivo, ?object $instalacaoAtiva): array
    {
        return [
            'id' => $dispositivo->id,
            'codigo' => $dispositivo->codigo,
            'tipo' => $dispositivo->tipo,
            'ativo' => $dispositivo->ativo,
            'organizacao' => ['id' => $dispositivo->organizacao->id, 'nome' => $dispositivo->organizacao->nome],
            'firmware' => $dispositivo->firmware,
            'rssi' => $dispositivo->rssi === null ? null : (int) $dispositivo->rssi,
            'ultimo_contato_em' => Tempo::iso($dispositivo->getRawOriginal('ultimo_contato_em')),
            'instalacao_ativa' => $instalacaoAtiva === null ? null : [
                'id' => (int) $instalacaoAtiva->id,
                'lixeira' => ['id' => (int) $instalacaoAtiva->lixeira_id, 'codigo' => $instalacaoAtiva->lixeira_codigo],
            ],
            'criado_em' => Tempo::iso($dispositivo->getRawOriginal('created_at')),
        ];
    }
}
