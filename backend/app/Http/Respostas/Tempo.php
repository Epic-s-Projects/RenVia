<?php

namespace App\Http\Respostas;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * Como instantes entram e saem da API de consulta (Etapa 19, docs/api/contrato-consultas.md).
 *
 * SAÍDA: ISO 8601 em UTC com sufixo Z e MILISSEGUNDOS (2026-11-02T18:45:00.000Z). Decisão
 * consciente: o banco guarda microssegundos (as leituras preservam a fração que o dispositivo
 * enviou, CLAUDE.md §6.6) e esta saída TRUNCA para milissegundos, que é o que o Date do JavaScript
 * lê com segurança em qualquer navegador. Dois instantes que só diferem nos microssegundos
 * aparecem com o mesmo texto, mas a ORDEM da lista continua correta, porque quem ordena é o banco
 * (medido_em com todos os microssegundos, depois id).
 */
class Tempo
{
    public const FORMATO_SAIDA = 'Y-m-d\TH:i:s.v\Z';

    /** Valor vindo do banco (texto como "2026-11-02 18:45:00.123456+00") ou Carbon, para o JSON. */
    public static function iso(null|string|CarbonInterface $valor): ?string
    {
        if ($valor === null) {
            return null;
        }

        return self::carbon($valor)->utc()->format(self::FORMATO_SAIDA);
    }

    public static function carbon(string|CarbonInterface $valor): CarbonImmutable
    {
        return $valor instanceof CarbonInterface
            ? $valor->toImmutable()
            : CarbonImmutable::parse($valor, 'UTC');
    }

    /**
     * Instante como TEXTO ISO com Z e fração, para usar em where(). Nunca um Carbon como binding:
     * o Laravel o enviaria como "Y-m-d H:i:s", sem fuso e sem fração (CLAUDE.md §6.6). O PostgreSQL
     * lê o Z da própria string.
     */
    public static function paraBanco(CarbonInterface $instante): string
    {
        return $instante->toImmutable()->utc()->format('Y-m-d\TH:i:s.u\Z');
    }
}
