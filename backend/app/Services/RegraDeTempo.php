<?php

namespace App\Services;

use App\Models\Dispositivo;
use Carbon\CarbonImmutable;

/**
 * Regra de tempo dos dispositivos (contrato de telemetria §7.2, CLAUDE.md §11.6), compartilhada
 * pela telemetria (medido_em) e pelos eventos (ocorrido_em).
 *
 * Extraída do TelemetriaService na Etapa 20, sem mudar o comportamento, para POST /eventos não
 * duplicar a regra:
 * - modo A: instante absoluto, ISO 8601 em UTC com "Z" (frações opcionais de 1 a 6 dígitos);
 * - modo B: uptime_ms + uptime_envio_ms, instante = recebido_em − (uptime_envio_ms − uptime_ms);
 * - plausibilidade pelo TIPO do dispositivo (dispositivos.tipo, nunca o payload), limites
 *   INCLUSIVOS nas duas pontas.
 *
 * Erros estruturais (nenhum/ambos, uptime_ms sem uptime_envio_ms, uptime_ms > uptime_envio_ms) são
 * `validacao_falhou`; só a plausibilidade é `tempo_invalido`. Quem chama monta a resposta: na
 * telemetria é um item "rejeitada"; no evento, um 422.
 */
final class RegraDeTempo
{
    /** Contrato §7.2: tolerância para relógio adiantado, para todos os tipos. */
    private const LIMITE_FUTURO_MINUTOS = 5;

    /** Contrato §7.2: dispositivo real aceita até 30 dias (30 × 24 h) antes de recebido_em. */
    private const LIMITE_RETROATIVO_REAL_DIAS = 30;

    /** Contrato §7.2: dispositivo simulado aceita a partir deste instante. */
    private const LIMITE_RETROATIVO_SIMULADO = '2025-01-01T00:00:00Z';

    /**
     * ISO 8601 em UTC com "Z" (contrato §1). Frações de segundo opcionais, até microssegundos.
     * Qualquer outro offset, inclusive "+00:00", é rejeitado (Etapa 14).
     */
    public const FORMATO_ISO_UTC = '/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?Z$/D';

    /** Formato dos instantes nas mensagens e nas respostas dos dispositivos. */
    public const FORMATO_RESPOSTA = 'Y-m-d\TH:i:s\Z';

    /**
     * Contrato §7.2. O tipo vem de dispositivos.tipo, nunca do payload.
     *
     * @return array{retroativo: CarbonImmutable, futuro: CarbonImmutable}
     */
    public static function limites(Dispositivo $dispositivo, CarbonImmutable $recebidoEm): array
    {
        return [
            'retroativo' => match ($dispositivo->tipo) {
                'real' => $recebidoEm->subDays(self::LIMITE_RETROATIVO_REAL_DIAS),
                'simulado' => CarbonImmutable::parse(self::LIMITE_RETROATIVO_SIMULADO),
            },
            'futuro' => $recebidoEm->addMinutes(self::LIMITE_FUTURO_MINUTOS),
        ];
    }

    /**
     * Erros ESTRUTURAIS do tempo (contrato §5.10), acrescentados a $detalhes (os erros do Validator,
     * que já conferiu o formato de $campo e o tipo de uptime_ms). Exatamente um entre $campo (modo A)
     * e uptime_ms (modo B).
     *
     * @param  string  $campo  "medido_em" (telemetria) ou "ocorrido_em" (evento)
     * @param  array<string, mixed>  $origemUptimeEnvio  onde fica uptime_envio_ms: o envelope da telemetria ou o próprio evento
     * @param  string  $ondeFicaUptimeEnvio  texto da mensagem: "no envelope" ou "no corpo"
     * @param  array<string, list<string>>  $detalhes
     * @return array<string, list<string>>
     */
    public static function errosDeEstrutura(
        array $item,
        string $campo,
        array $origemUptimeEnvio,
        string $ondeFicaUptimeEnvio,
        array $detalhes,
    ): array {
        $modoA = array_key_exists($campo, $item);
        $modoB = array_key_exists('uptime_ms', $item);

        if (! $modoA && ! $modoB) {
            $detalhes[$campo][] = "Informe {$campo} ou uptime_ms.";
        } elseif ($modoA && $modoB) {
            $detalhes[$campo][] = "Informe apenas um entre {$campo} e uptime_ms.";
        } elseif ($modoA && ! isset($detalhes[$campo]) && ! self::dataExiste($item[$campo])) {
            $detalhes[$campo][] = "O campo {$campo} não é uma data válida.";
        } elseif ($modoB && ! isset($detalhes['uptime_ms'])) {
            if (! array_key_exists('uptime_envio_ms', $origemUptimeEnvio)) {
                $detalhes['uptime_ms'][] = "uptime_ms exige uptime_envio_ms {$ondeFicaUptimeEnvio}.";
            } elseif ($item['uptime_ms'] > $origemUptimeEnvio['uptime_envio_ms']) {
                $detalhes['uptime_ms'][] = 'uptime_ms não pode ser maior que uptime_envio_ms.';
            }
        }

        return $detalhes;
    }

    /**
     * Resolve o instante de um item JÁ estruturalmente válido (errosDeEstrutura() vazio) e confere
     * a plausibilidade.
     *
     * @return array{instante: CarbonImmutable}|array{fora_da_faixa: string} fora_da_faixa = o campo que causou o erro
     */
    public static function resolver(
        array $item,
        string $campo,
        array $origemUptimeEnvio,
        CarbonImmutable $recebidoEm,
        array $limites,
    ): array {
        if (array_key_exists($campo, $item)) {
            $instante = CarbonImmutable::parse($item[$campo])->utc();
            $campoTempo = $campo;
        } else {
            // Modo B (contrato §7.2): instante = recebido_em − (uptime_envio_ms − uptime_ms).
            $campoTempo = 'uptime_ms';
            $atrasoMs = $origemUptimeEnvio['uptime_envio_ms'] - $item['uptime_ms'];

            // Um atraso absurdo é rejeitado antes de construir a data, para não estourar o
            // Carbon. A comparação em ms inteiros é exata: só barra o que de fato cairia
            // antes do limite retroativo.
            if ($atrasoMs > $recebidoEm->getTimestampMs() - $limites['retroativo']->getTimestampMs()) {
                return ['fora_da_faixa' => $campoTempo];
            }

            $instante = $recebidoEm->subMilliseconds($atrasoMs);
        }

        if ($instante->lt($limites['retroativo']) || $instante->gt($limites['futuro'])) {
            return ['fora_da_faixa' => $campoTempo];
        }

        return ['instante' => $instante];
    }

    /** Mensagem do tempo_invalido, com a faixa aceita. */
    public static function mensagemForaDaFaixa(array $limites): string
    {
        return sprintf(
            'O horário resultante deve estar de %s a %s (limites inclusivos).',
            $limites['retroativo']->format(self::FORMATO_RESPOSTA),
            $limites['futuro']->format(self::FORMATO_RESPOSTA),
        );
    }

    /** O regex já garantiu o formato; aqui confere se a data existe (barra 2026-02-30, 25:00 etc.). */
    private static function dataExiste(string $valor): bool
    {
        preg_match(self::FORMATO_ISO_UTC, $valor, $partes);

        return checkdate((int) $partes[2], (int) $partes[3], (int) $partes[1])
            && (int) $partes[4] <= 23
            && (int) $partes[5] <= 59
            && (int) $partes[6] <= 59;
    }
}
