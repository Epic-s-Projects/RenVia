<?php

namespace App\Http\Respostas;

/**
 * Como uma leitura aparece nas respostas (Etapa 19). Lista EXPLÍCITA de campos: nada sai por
 * serialização automática de Model ou de relacionamento.
 *
 * "bruto" é o que o dispositivo mediu (CLAUDE.md §11.1: nunca sobrescrito) e "derivado" é o que o
 * backend calculou a partir dele (ocupacao_pct, peso_kg). Os dois blocos separados existem para
 * o dashboard nunca confundir um com o outro. boot_count e sequencia (idempotência) não saem.
 *
 * $leitura é um array de colunas como vieram do banco (valores em texto); $dispositivo é o
 * dispositivo responsável PELA INSTALAÇÃO daquela leitura, e não o da instalação ativa de hoje.
 */
class LeituraJson
{
    /** Formato completo (detalhe da lixeira e histórico). */
    public static function de(array $leitura, array $dispositivo): array
    {
        return [
            'id' => (int) $leitura['id'],
            'medido_em' => Tempo::iso($leitura['medido_em']),
            'recebido_em' => Tempo::iso($leitura['recebido_em']),
            'instalacao_id' => (int) $leitura['instalacao_id'],
            'dispositivo' => self::dispositivo($dispositivo),
            'bruto' => [
                'distancia_mm' => (int) $leitura['distancia_mm'],
                'distancia_desvio_mm' => self::inteiro($leitura['distancia_desvio_mm']),
                'leituras_rejeitadas' => (int) $leitura['leituras_rejeitadas'],
                'peso_raw' => self::inteiro($leitura['peso_raw']),
                'temperatura_c' => self::decimal($leitura['temperatura_c']),
                'rssi' => (int) $leitura['rssi'],
            ],
            'derivado' => [
                'ocupacao_pct' => (int) $leitura['ocupacao_pct'],
                'peso_kg' => self::decimal($leitura['peso_kg']),
            ],
        ];
    }

    /** Formato enxuto da listagem de lixeiras: o que o card precisa. */
    public static function resumo(array $leitura, array $dispositivo): array
    {
        return [
            'id' => (int) $leitura['id'],
            'medido_em' => Tempo::iso($leitura['medido_em']),
            'ocupacao_pct' => (int) $leitura['ocupacao_pct'],
            'peso_kg' => self::decimal($leitura['peso_kg']),
            'dispositivo' => self::dispositivo($dispositivo),
        ];
    }

    private static function dispositivo(array $d): array
    {
        return ['id' => (int) $d['id'], 'codigo' => $d['codigo'], 'tipo' => $d['tipo']];
    }

    private static function inteiro(mixed $valor): ?int
    {
        return $valor === null ? null : (int) $valor;
    }

    private static function decimal(mixed $valor): ?float
    {
        return $valor === null ? null : (float) $valor;
    }
}
