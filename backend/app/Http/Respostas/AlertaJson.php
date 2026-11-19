<?php

namespace App\Http\Respostas;

/**
 * Como um alerta aparece nas respostas (Etapa 19). Lista explícita de campos. reconhecido_em vem
 * preenchido depois de POST /alertas/{id}/reconhecer (Etapa 20); não existe resolução manual.
 *
 * $alerta é um array de colunas como vieram do banco (valores em texto).
 */
class AlertaJson
{
    /** Alerta ABERTO dentro do detalhe de uma lixeira. */
    public static function aberto(array $alerta): array
    {
        return [
            'id' => (int) $alerta['id'],
            'tipo' => $alerta['tipo'],
            'severidade' => $alerta['severidade'],
            'aberto_em' => Tempo::iso($alerta['aberto_em']),
            'valor_disparo' => self::decimal($alerta['valor_disparo']),
        ];
    }

    /** Episódio completo de GET /alertas, com a lixeira resumida ($lixeira: id, codigo, descricao, origem). */
    public static function completo(array $alerta, array $lixeira): array
    {
        $resolvido = $alerta['resolvido_em'] !== null;

        return [
            'id' => (int) $alerta['id'],
            'tipo' => $alerta['tipo'],
            'severidade' => $alerta['severidade'],
            'estado' => $resolvido ? 'resolvido' : 'aberto',
            'aberto_em' => Tempo::iso($alerta['aberto_em']),
            'reconhecido_em' => Tempo::iso($alerta['reconhecido_em']),
            'resolvido_em' => Tempo::iso($alerta['resolvido_em']),
            'motivo_resolucao' => $alerta['motivo_resolucao'],
            'valor_disparo' => self::decimal($alerta['valor_disparo']),
            // Duração do episódio em segundos; null enquanto aberto.
            'duracao_s' => $resolvido
                ? Tempo::carbon($alerta['resolvido_em'])->getTimestamp() - Tempo::carbon($alerta['aberto_em'])->getTimestamp()
                : null,
            'lixeira' => $lixeira,
        ];
    }

    private static function decimal(mixed $valor): ?float
    {
        return $valor === null ? null : (float) $valor;
    }
}
