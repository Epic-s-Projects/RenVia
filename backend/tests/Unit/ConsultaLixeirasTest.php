<?php

namespace Tests\Unit;

use App\Services\ConsultaLixeiras;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Regras de leitura do dashboard (Etapa 19) sem banco e sem HTTP: conectividade (CLAUDE.md §10.2),
 * estado derivado dos alertas abertos (§12.1) e origem real/simulado/sem_dispositivo (§10.1).
 */
class ConsultaLixeirasTest extends TestCase
{
    private const AGORA = '2026-11-03T14:00:00Z';

    private static function agora(): CarbonImmutable
    {
        return CarbonImmutable::parse(self::AGORA);
    }

    // ---- conectividade -------------------------------------------------------------------------------

    /** O fator é uma constante nomeada (será ajustada depois dos testes com o ESP32 real) e vale 3. */
    public function test_o_fator_de_offline_e_uma_constante_nomeada_igual_a_3(): void
    {
        $this->assertSame(3, ConsultaLixeiras::FATOR_OFFLINE);
    }

    /** @return array<string, array{0: ?string, 1: int, 2: string}> */
    public static function casosDeConectividade(): array
    {
        // Intervalo padrão de 900 s: o limite é 3 x 900 = 2700 s = 45 min.
        return [
            'acabou de falar' => ['2026-11-03T14:00:00Z', 900, 'online'],
            'uma transmissão perdida (30 min) ainda é online' => ['2026-11-03T13:30:00Z', 900, 'online'],
            'exatamente no limite (45 min) ainda é online' => ['2026-11-03T13:15:00Z', 900, 'online'],
            'um segundo além do limite é offline' => ['2026-11-03T13:14:59Z', 900, 'offline'],
            'ausência real (3 h)' => ['2026-11-03T11:00:00Z', 900, 'offline'],
            'o limite acompanha o intervalo da lixeira (60 s -> 180 s)' => ['2026-11-03T13:57:00Z', 60, 'online'],
            'o limite acompanha o intervalo da lixeira (60 s, 181 s)' => ['2026-11-03T13:56:59Z', 60, 'offline'],
            'nunca falou' => [null, 900, 'nunca_comunicou'],
            // O relógio do banco pode estar milissegundos à frente: contato "no futuro" não é offline.
            'contato ligeiramente no futuro' => ['2026-11-03T14:00:01Z', 900, 'online'],
        ];
    }

    #[DataProvider('casosDeConectividade')]
    public function test_conectividade(?string $ultimoContato, int $intervaloS, string $esperado): void
    {
        $contato = $ultimoContato === null ? null : CarbonImmutable::parse($ultimoContato);

        $this->assertSame($esperado, ConsultaLixeiras::conectividade($contato, $intervaloS, self::agora()));
    }

    public function test_conectividade_considera_a_fracao_de_segundo(): void
    {
        $limite = CarbonImmutable::parse('2026-11-03T13:15:00.000Z');

        $this->assertSame('online', ConsultaLixeiras::conectividade($limite, 900, self::agora()));
        $this->assertSame('offline', ConsultaLixeiras::conectividade($limite->subMillisecond(), 900, self::agora()));
    }

    // ---- estado --------------------------------------------------------------------------------------

    /** @return array<string, array{0: list<string>, 1: string}> */
    public static function casosDeEstado(): array
    {
        return [
            'nenhum alerta aberto' => [[], 'normal'],
            'só atenção' => [['nivel_atencao'], 'atencao'],
            'crítico (aninhado: atenção também aberta)' => [['nivel_atencao', 'nivel_critico'], 'critico'],
            'crítico sozinho' => [['nivel_critico'], 'critico'],
            'a ordem não importa' => [['nivel_critico', 'nivel_atencao'], 'critico'],
            'outros tipos não mudam o estado de ocupação' => [['temperatura_anomala', 'dispositivo_silencioso'], 'normal'],
            'outros tipos junto de atenção' => [['dispositivo_silencioso', 'nivel_atencao'], 'atencao'],
        ];
    }

    /** @param  list<string>  $tipos */
    #[DataProvider('casosDeEstado')]
    public function test_estado_derivado_dos_alertas_abertos(array $tipos, string $esperado): void
    {
        $this->assertSame($esperado, ConsultaLixeiras::estado($tipos));
    }

    // ---- origem --------------------------------------------------------------------------------------

    public function test_origem_vem_do_tipo_do_dispositivo_da_instalacao_ativa(): void
    {
        $this->assertSame('real', ConsultaLixeiras::origem((object) ['tipo' => 'real']));
        $this->assertSame('simulado', ConsultaLixeiras::origem((object) ['tipo' => 'simulado']));
    }

    /** null é falsy no JavaScript e viraria "—" na tela sem ninguém notar: a API devolve um texto. */
    public function test_sem_instalacao_ativa_a_origem_e_um_texto_e_nunca_null(): void
    {
        $this->assertSame('sem_dispositivo', ConsultaLixeiras::origem(null));
    }
}
