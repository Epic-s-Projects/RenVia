<?php

namespace Tests\Feature;

use App\Models\Leitura;
use App\Models\Lixeira;
use App\Services\AlertaService;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Tests\TestCase;

/**
 * Alertas de nível gravados de verdade (renvia_test), entrando pelo TelemetriaService como na
 * API (CLAUDE.md §12, contrato §5.4 e §8). A lógica de transição isolada fica em
 * Unit/AlertaTransicoesTest.
 *
 * Lixeira do seeder: 70/90/5, altura 260 mm, zona morta 20 mm. Instantes gravados são
 * conferidos contra literais ISO com "Z" interpretados pelo PostgreSQL.
 */
class AlertaServiceTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();

        $this->assertSame(
            ['nivel_atencao' => [70, 65], 'nivel_critico' => [90, 85]],
            array_map(fn (array $l) => [$l['abre'], $l['fecha']], $this->lixeira->limiaresDeNivel())
        );
    }

    /** Distância que o backend converte exatamente nesta ocupação (conferida, não suposta). */
    private function distanciaPara(int $ocupacao): int
    {
        $distancia = (int) round(260 - $ocupacao * 2.4);
        $this->assertSame($ocupacao, $this->lixeira->ocupacaoPara($distancia), "distância para {$ocupacao} %");

        return $distancia;
    }

    /** Itens de 15 em 15 min a partir de $inicio, com sequência crescente. */
    private function serie(array $ocupacoes, string $inicio, int $boot = 1, int $sequencia = 0): array
    {
        $instante = CarbonImmutable::parse($inicio);
        $itens = [];

        foreach (array_values($ocupacoes) as $i => $ocupacao) {
            $itens[] = $this->leitura([
                'boot_count' => $boot,
                'sequencia' => $sequencia + $i,
                'medido_em' => $instante->addMinutes(15 * $i)->format('Y-m-d\TH:i:s\Z'),
                'distancia_mm' => $this->distanciaPara($ocupacao),
            ]);
        }

        return $itens;
    }

    /**
     * Resumo dos alertas: [tipo, "boot.sequencia" da leitura de abertura, resolvido?].
     *
     * @return list<array{0: string, 1: string, 2: bool}>
     */
    private function alertas(): array
    {
        return DB::table('alertas as a')
            ->join('leituras as l', 'l.id', '=', 'a.leitura_abertura_id')
            ->orderBy('a.tipo')
            ->orderBy('a.id')
            ->get(['a.tipo', 'l.boot_count', 'l.sequencia', 'a.resolvido_em'])
            ->map(fn (object $a) => [$a->tipo, "{$a->boot_count}.{$a->sequencia}", $a->resolvido_em !== null])
            ->all();
    }

    private function idDaLeitura(int $sequencia, int $boot = 1): int
    {
        return Leitura::where('instalacao_id', $this->instalacao->id)
            ->where('boot_count', $boot)
            ->where('sequencia', $sequencia)
            ->value('id');
    }

    private function alertaCom(string $tipo, string $coluna, string $instanteIso): bool
    {
        return DB::table('alertas')
            ->where('tipo', $tipo)
            ->whereRaw("{$coluna} = ?::timestamptz", [$instanteIso])
            ->exists();
    }

    // ---------------------------------------------------------------- campos gravados

    public function test_abertura_e_resolucao_gravam_os_campos_da_leitura_que_confirma(): void
    {
        $lote = $this->serie([95, 95, 95], '2026-10-10T13:00:00Z');
        $lote[2]['medido_em'] = '2026-10-10T13:30:00.123456Z';
        $this->processar($lote);

        $alertas = DB::table('alertas')->orderBy('tipo')->get();
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $alertas->pluck('tipo')->all());
        $this->assertSame(['atencao', 'critico'], $alertas->pluck('severidade')->all());

        foreach ($alertas as $alerta) {
            $this->assertSame($this->lixeira->id, $alerta->lixeira_id);
            $this->assertSame($this->idDaLeitura(2), $alerta->leitura_abertura_id);
            $this->assertSame('95.00', $alerta->valor_disparo);
            $this->assertNull($alerta->resolvido_em);
            $this->assertNull($alerta->motivo_resolucao);
            $this->assertNull($alerta->reconhecido_em);
            $this->assertTrue($this->alertaCom($alerta->tipo, 'aberto_em', '2026-10-10T13:30:00.123456Z'));
            $this->assertTrue($this->alertaCom($alerta->tipo, 'created_at', self::AGORA));
            $this->assertTrue($this->alertaCom($alerta->tipo, 'updated_at', self::AGORA));
        }

        // Uma hora depois, 3 leituras vazias fecham os dois.
        $this->travelTo(CarbonImmutable::parse(self::AGORA)->addHour());
        $this->processar($this->serie([0, 0, 0], '2026-10-10T14:00:00Z', 1, 3));

        $this->assertSame(['histerese', 'histerese'], DB::table('alertas')->orderBy('tipo')->pluck('motivo_resolucao')->all());

        foreach (['nivel_atencao', 'nivel_critico'] as $tipo) {
            $this->assertTrue($this->alertaCom($tipo, 'resolvido_em', '2026-10-10T14:30:00Z'));
            $this->assertTrue($this->alertaCom($tipo, 'updated_at', '2026-10-10T15:31:00Z'));
            $this->assertTrue($this->alertaCom($tipo, 'created_at', self::AGORA));
            $this->assertTrue($this->alertaCom($tipo, 'aberto_em', '2026-10-10T13:30:00.123456Z'));
        }
    }

    // ---------------------------------------------------------------- debounce e lote

    public function test_debounce_atravessa_lotes(): void
    {
        $this->processar($this->serie([95, 95], '2026-10-10T13:00:00Z'));
        $this->assertSame([], $this->alertas());

        $this->processar($this->serie([95], '2026-10-10T13:30:00Z', 1, 2));

        $this->assertSame([['nivel_atencao', '1.2', false], ['nivel_critico', '1.2', false]], $this->alertas());
    }

    public function test_lote_de_50_atravessando_normal_atencao_critico_normal(): void
    {
        $ocupacoes = array_merge(array_fill(0, 10, 50), array_fill(0, 3, 75), array_fill(0, 5, 95), array_fill(0, 32, 0));
        $this->assertCount(50, $ocupacoes);

        $resultado = $this->processar($this->serie($ocupacoes, '2026-10-10T02:00:00Z'));

        $this->assertSame(50, $resultado['resumo']['aceitas']);
        // Atenção confirma na 3ª leitura de 75 (seq 12); crítico na 3ª de 95 (seq 15).
        $this->assertSame([['nivel_atencao', '1.12', true], ['nivel_critico', '1.15', true]], $this->alertas());
        // Os dois fecham na 3ª leitura vazia (seq 20 = 02:00 + 20 × 15 min).
        $this->assertTrue($this->alertaCom('nivel_atencao', 'resolvido_em', '2026-10-10T07:00:00Z'));
        $this->assertTrue($this->alertaCom('nivel_critico', 'resolvido_em', '2026-10-10T07:00:00Z'));
    }

    public function test_leitura_rejeitada_nao_conta_para_o_debounce(): void
    {
        $lote = $this->serie([95, 95, 95], '2026-10-10T13:00:00Z');
        $lote[1]['distancia_mm'] = -1;

        $this->assertSame(['aceita', 'rejeitada', 'aceita'], $this->statusDos($this->processar($lote)));
        $this->assertSame([], $this->alertas());
    }

    public function test_lixeira_inativa_avalia_normalmente(): void
    {
        $this->lixeira->update(['ativo' => false]);

        $this->processar($this->serie([95, 95, 95], '2026-10-10T13:00:00Z'));

        $this->assertCount(2, $this->alertas());
    }

    // ---------------------------------------------------------------- retroativas (contrato §5.4, regra c)

    public function test_lote_antigo_com_lixeira_ja_mais_vazia_grava_e_nao_abre_alerta(): void
    {
        $this->processar($this->serie([40, 40, 40], '2026-10-10T14:00:00Z'));

        // Store-and-forward: 95 % de 3 horas atrás, chegando depois.
        $resultado = $this->processar($this->serie([95, 95, 95], '2026-10-10T11:00:00Z', 2));

        $this->assertSame(['aceita', 'aceita', 'aceita'], $this->statusDos($resultado));
        $this->assertSame(6, Leitura::count());
        $this->assertSame([], $this->alertas());
    }

    public function test_lote_misto_so_a_parte_posterior_a_fronteira_avalia(): void
    {
        $this->processar($this->serie([40], '2026-10-10T14:00:00Z'));

        // 3 leituras de 95 % ANTES da fronteira (14:00) e 2 depois. Se as antigas contassem,
        // o alerta abriria; só as 2 novas contam e não bastam.
        $lote = array_merge(
            $this->serie([95, 95, 95], '2026-10-10T13:00:00Z', 2),
            [
                $this->leitura(['boot_count' => 2, 'sequencia' => 3, 'medido_em' => '2026-10-10T14:05:00Z', 'distancia_mm' => $this->distanciaPara(95)]),
                $this->leitura(['boot_count' => 2, 'sequencia' => 4, 'medido_em' => '2026-10-10T14:10:00Z', 'distancia_mm' => $this->distanciaPara(95)]),
            ],
        );

        $this->assertSame(array_fill(0, 5, 'aceita'), $this->statusDos($this->processar($lote)));
        $this->assertSame([], $this->alertas());

        // A 3ª leitura nova seguida abre, contando as 2 do lote anterior.
        $this->processar([$this->leitura(['boot_count' => 2, 'sequencia' => 5, 'medido_em' => '2026-10-10T14:15:00Z', 'distancia_mm' => $this->distanciaPara(95)])]);

        $this->assertSame([['nivel_atencao', '2.5', false], ['nivel_critico', '2.5', false]], $this->alertas());
    }

    // ---------------------------------------------------------------- duplicadas (contrato §8)

    public function test_duplicada_com_valor_alto_nao_reavalia(): void
    {
        $this->processar($this->serie([50, 50], '2026-10-10T14:00:00Z'));

        // As chaves 1.0 e 1.1 voltam com 95 %: são duplicadas e o valor novo é descartado.
        $resultado = $this->processar($this->serie([95, 95, 95], '2026-10-10T14:00:00Z'));

        $this->assertSame(['duplicada', 'duplicada', 'aceita'], $this->statusDos($resultado));
        $this->assertSame([], $this->alertas());
    }

    public function test_reenvio_de_lote_que_abriu_alertas_nao_muda_nada(): void
    {
        $abriu = $this->serie([95, 95, 95], '2026-10-10T12:00:00Z');
        $this->processar($abriu);
        $this->processar($this->serie([0, 0, 0], '2026-10-10T12:45:00Z', 1, 3));
        $antes = DB::table('alertas')->orderBy('id')->get()->all();

        $this->travelTo(CarbonImmutable::parse(self::AGORA)->addMinutes(9));
        $this->assertSame(['duplicada', 'duplicada', 'duplicada'], $this->statusDos($this->processar($abriu)));

        $this->assertEquals($antes, DB::table('alertas')->orderBy('id')->get()->all());
        $this->assertSame([['nivel_atencao', '1.2', true], ['nivel_critico', '1.2', true]], $this->alertas());
    }

    // ---------------------------------------------------------------- banco

    public function test_indice_unico_impede_dois_alertas_abertos_do_mesmo_tipo_na_lixeira(): void
    {
        $alerta = fn () => DB::table('alertas')->insert([
            'lixeira_id' => $this->lixeira->id,
            'tipo' => 'nivel_critico',
            'severidade' => 'critico',
            'aberto_em' => self::AGORA,
            'valor_disparo' => 95,
        ]);

        $alerta();

        try {
            $alerta();
            $this->fail('O segundo alerta aberto deveria ter sido recusado.');
        } catch (QueryException $e) {
            $this->assertSame('23505', $e->errorInfo[0]);
            $this->assertStringContainsString('uq_alertas_aberto', $e->getMessage());
        }
    }

    // ---------------------------------------------------------------- falha na avaliação

    public function test_falha_na_avaliacao_grava_as_leituras_registra_log_e_o_proximo_lote_recupera(): void
    {
        // Na 1ª chamada grava um alerta e lança: o savepoint precisa desfazer o alerta.
        $this->app->instance(AlertaService::class, new class extends AlertaService
        {
            private int $chamadas = 0;

            public function avaliar(Lixeira $lixeira, array $aceitas): void
            {
                if (++$this->chamadas === 1) {
                    DB::table('alertas')->insert([
                        'lixeira_id' => $lixeira->id,
                        'tipo' => 'nivel_critico',
                        'severidade' => 'critico',
                        'aberto_em' => '2026-10-10T13:30:00Z',
                    ]);

                    throw new RuntimeException('falha simulada no AlertaService');
                }

                parent::avaliar($lixeira, $aceitas);
            }
        });
        Log::spy();

        $resultado = $this->processar($this->serie([95, 95, 95], '2026-10-10T13:00:00Z'));

        $this->assertSame(['aceita', 'aceita', 'aceita'], $this->statusDos($resultado));
        $this->assertSame(3, Leitura::count());
        $this->assertSame(-67, $this->dispositivo->fresh()->rssi);
        $this->assertSame(0, DB::table('alertas')->count());
        Log::shouldHaveReceived('error')->once()->withArgs(fn (string $mensagem) => str_contains($mensagem, 'Alertas'));

        // Próximo lote: o estado é derivado do banco, então a 4ª leitura alta abre.
        $this->processar($this->serie([95], '2026-10-10T13:45:00Z', 1, 3));

        $this->assertSame([['nivel_atencao', '1.3', false], ['nivel_critico', '1.3', false]], $this->alertas());
    }

    // ---------------------------------------------------------------- troca de dispositivo

    public function test_debounce_continua_entre_instalacoes_da_mesma_lixeira(): void
    {
        $this->processar($this->serie([95, 95], '2026-10-10T13:00:00Z'));

        // Troca do ESP32: encerra a instalação antiga e instala outro dispositivo na MESMA lixeira.
        $this->instalacao->update(['encerrada_em' => now()]);
        $this->dispositivo = $this->criarDispositivo('TESTE-002');
        $this->instalacao = $this->instalar($this->dispositivo);

        $this->processar($this->serie([95], '2026-10-10T13:30:00Z'));

        $abertura = DB::table('alertas')->pluck('leitura_abertura_id')->unique()->all();
        $this->assertSame([$this->idDaLeitura(0)], $abertura);
        $this->assertSame(2, DB::table('alertas')->where('lixeira_id', $this->lixeira->id)->whereNull('resolvido_em')->count());
    }
}
