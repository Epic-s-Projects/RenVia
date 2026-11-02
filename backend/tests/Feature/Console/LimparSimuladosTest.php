<?php

namespace Tests\Feature\Console;

use App\Models\Alerta;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Leitura;
use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Services\TelemetriaService;
use Carbon\CarbonImmutable;
use Database\Seeders\LixeiraSeeder;
use Database\Seeders\OrganizacaoSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * renvia:limpar-simulados: leituras REAIS e SIMULADAS no MESMO banco (renvia_test), provando que
 * só as simuladas saem e que tudo associado a dispositivos reais fica byte a byte igual.
 *
 * Cenário de cada teste:
 *   ESP32-001 (real)     → REN-001, 3 leituras, rssi -60
 *   SIM-002 (simulado)   → REN-002, 5 leituras, rssi -70
 *   SIM-003 (simulado)   → REN-003, 4 leituras, rssi -72
 */
class LimparSimuladosTest extends TestCase
{
    use RefreshDatabase;

    private Organizacao $organizacao;

    private Dispositivo $real;

    private Dispositivo $sim2;

    private Dispositivo $sim3;

    private Instalacao $instReal;

    private Instalacao $inst2;

    private Instalacao $inst3;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(CarbonImmutable::parse('2026-10-10T14:31:00Z'));
        $this->seed([OrganizacaoSeeder::class, LixeiraSeeder::class]);
        $this->organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();

        $this->real = $this->dispositivo('ESP32-001', 'real', -60);
        $this->sim2 = $this->dispositivo('SIM-002', 'simulado', -70);
        $this->sim3 = $this->dispositivo('SIM-003', 'simulado', -72);

        $this->instReal = $this->instalar($this->real, Lixeira::where('codigo', 'REN-001')->firstOrFail());
        $this->inst2 = $this->instalar($this->sim2, $this->lixeira('REN-002'));
        $this->inst3 = $this->instalar($this->sim3, $this->lixeira('REN-003'));

        $this->leituras($this->instReal, 3, 1);
        $this->leituras($this->inst2, 5, 100);
        $this->leituras($this->inst3, 4, 200);
    }

    private function dispositivo(string $codigo, string $tipo, int $rssi): Dispositivo
    {
        return Dispositivo::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => $codigo,
            'tipo' => $tipo,
            'token_hash' => Hash::make('segredo-fictício'),
            'firmware' => 'teste',
            'rssi' => $rssi,
        ]);
    }

    private function lixeira(string $codigo): Lixeira
    {
        return Lixeira::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => $codigo,
            'descricao' => '[SIMULADA] teste',
            'latitude' => '0.001000',
            'longitude' => '0.001000',
            'altura_util_mm' => 260,
            'volume_util_l' => '10.00',
        ]);
    }

    private function instalar(Dispositivo $dispositivo, Lixeira $lixeira): Instalacao
    {
        return Instalacao::create([
            'dispositivo_id' => $dispositivo->id,
            'lixeira_id' => $lixeira->id,
            'iniciada_em' => now()->subDays(60),
        ]);
    }

    /** @return array<int, Leitura> */
    private function leituras(Instalacao $instalacao, int $quantidade, int $boot): array
    {
        $criadas = [];

        for ($i = 0; $i < $quantidade; $i++) {
            $criadas[] = Leitura::create([
                'instalacao_id' => $instalacao->id,
                'medido_em' => now()->subMinutes(15 * ($quantidade - $i)),
                'recebido_em' => now(),
                'boot_count' => $boot,
                'sequencia' => $i,
                'distancia_mm' => 140,
                'rssi' => -67,
                'ocupacao_pct' => 50,
            ]);
        }

        return $criadas;
    }

    private function limpar(array $opcoes = []): int
    {
        return Artisan::call('renvia:limpar-simulados', $opcoes);
    }

    private function contar(Instalacao $instalacao): int
    {
        return Leitura::where('instalacao_id', $instalacao->id)->count();
    }

    /** Fotografia COMPLETA do que pertence ao dispositivo real: leituras, dispositivo, instalação, lixeira. */
    private function fotografiaDoReal(): array
    {
        return [
            Leitura::where('instalacao_id', $this->instReal->id)->orderBy('id')->get()->toArray(),
            Dispositivo::whereKey($this->real->id)->first()->toArray(),
            Instalacao::whereKey($this->instReal->id)->first()->toArray(),
            Lixeira::where('codigo', 'REN-001')->first()->toArray(),
        ];
    }

    private function alerta(Lixeira $lixeira, ?Leitura $leitura): Alerta
    {
        return Alerta::create([
            'lixeira_id' => $lixeira->id,
            'leitura_abertura_id' => $leitura?->id,
            'tipo' => $leitura ? 'nivel_critico' : 'dispositivo_silencioso',
            'severidade' => 'critico',
            'aberto_em' => now(),
            'valor_disparo' => $leitura ? 92 : null,
        ]);
    }

    public function test_sem_confirmar_nao_apaga_nada_e_mostra_o_que_seria_apagado(): void
    {
        $this->assertSame(1, $this->limpar());

        $saida = Artisan::output();
        $this->assertStringContainsString('Nada foi apagado', $saida);
        $this->assertStringContainsString('Leituras a apagar: 9', $saida);
        $this->assertSame(12, Leitura::count());
    }

    public function test_apaga_somente_as_leituras_dos_simulados_e_preserva_o_real_integralmente(): void
    {
        $antes = $this->fotografiaDoReal();
        $totalDeLixeiras = Lixeira::count();

        $this->assertSame(0, $this->limpar(['--confirmar' => true]));

        $saida = Artisan::output();
        $this->assertStringContainsString('Leituras excluídas: 9', $saida);
        $this->assertStringContainsString('Leituras de dispositivos reais (intactas): 3', $saida);

        $this->assertSame(0, $this->contar($this->inst2));
        $this->assertSame(0, $this->contar($this->inst3));
        $this->assertSame(3, $this->contar($this->instReal));
        $this->assertSame(3, Leitura::count());

        // Idêntico campo a campo: inclusive rssi e updated_at do dispositivo real.
        $this->assertSame($antes, $this->fotografiaDoReal());

        // Cadastro dos simulados fica: só as leituras saem.
        $this->assertSame(3, Dispositivo::count());
        $this->assertSame(3, Instalacao::count());
        $this->assertSame($totalDeLixeiras, Lixeira::count());
    }

    public function test_rssi_dos_simulados_sem_leitura_volta_a_nulo_e_o_do_real_nao_muda(): void
    {
        $this->limpar(['--confirmar' => true]);

        $this->assertNull($this->sim2->fresh()->rssi);
        $this->assertNull($this->sim3->fresh()->rssi);
        $this->assertSame(-60, $this->real->fresh()->rssi);
    }

    public function test_filtra_por_dispositivo_e_deixa_os_outros_simulados_intactos(): void
    {
        $antes = $this->fotografiaDoReal();

        $this->assertSame(0, $this->limpar(['--dispositivo' => ['SIM-002'], '--confirmar' => true]));

        $this->assertStringContainsString('Leituras excluídas: 5', Artisan::output());
        $this->assertSame(0, $this->contar($this->inst2));
        $this->assertSame(4, $this->contar($this->inst3));
        $this->assertSame(-72, $this->sim3->fresh()->rssi);
        $this->assertNull($this->sim2->fresh()->rssi);
        $this->assertSame($antes, $this->fotografiaDoReal());
    }

    public function test_leituras_de_instalacao_encerrada_do_simulado_tambem_saem(): void
    {
        $this->inst2->update(['encerrada_em' => now()->subDay()]);
        $nova = Instalacao::create([
            'dispositivo_id' => $this->sim2->id,
            'lixeira_id' => $this->lixeira('REN-004')->id,
            'iniciada_em' => now()->subHour(),
        ]);
        $this->leituras($nova, 2, 300);

        $this->assertSame(0, $this->limpar(['--confirmar' => true]));

        $this->assertStringContainsString('Leituras excluídas: 11', Artisan::output());
        $this->assertSame(0, $this->contar($this->inst2));
        $this->assertSame(0, $this->contar($nova));
        $this->assertSame(3, $this->contar($this->instReal));
    }

    public function test_recusa_dispositivo_real_informado_e_nao_apaga_nada(): void
    {
        $antes = $this->fotografiaDoReal();

        $this->assertSame(1, $this->limpar(['--dispositivo' => ['ESP32-001'], '--confirmar' => true]));

        $this->assertStringContainsString('não é um dispositivo simulado', Artisan::output());
        $this->assertSame(12, Leitura::count());
        $this->assertSame($antes, $this->fotografiaDoReal());
    }

    public function test_um_codigo_real_junto_com_um_simulado_recusa_o_comando_inteiro(): void
    {
        $this->assertSame(1, $this->limpar(['--dispositivo' => ['SIM-002', 'ESP32-001'], '--confirmar' => true]));

        $this->assertSame(12, Leitura::count());
    }

    public function test_dispositivo_inexistente_e_recusado(): void
    {
        $this->assertSame(1, $this->limpar(['--dispositivo' => ['SIM-777'], '--confirmar' => true]));

        $this->assertStringContainsString('não existe', Artisan::output());
        $this->assertSame(12, Leitura::count());
    }

    public function test_recusa_fora_do_ambiente_local_mesmo_com_confirmar(): void
    {
        $this->app->detectEnvironment(fn () => 'production');

        $this->assertSame(1, $this->limpar(['--confirmar' => true]));

        $this->assertSame(12, Leitura::count());
    }

    public function test_sem_dispositivos_simulados_nao_ha_o_que_fazer(): void
    {
        Dispositivo::whereIn('codigo', ['SIM-002', 'SIM-003'])->each(function (Dispositivo $d) {
            Instalacao::where('dispositivo_id', $d->id)->each(function (Instalacao $i) {
                Leitura::where('instalacao_id', $i->id)->delete();
                $i->delete();
            });
            $d->delete();
        });

        $this->assertSame(0, $this->limpar(['--confirmar' => true]));

        $this->assertSame(3, Leitura::count());
    }

    public function test_alerta_referenciando_leitura_simulada_bloqueia_por_padrao(): void
    {
        $leitura = Leitura::where('instalacao_id', $this->inst2->id)->firstOrFail();
        $alerta = $this->alerta($this->inst2->lixeira, $leitura);

        $this->assertSame(1, $this->limpar(['--confirmar' => true]));

        $this->assertStringContainsString('Há alertas referenciando essas leituras', Artisan::output());
        $this->assertSame(12, Leitura::count());
        $this->assertNotNull(Alerta::find($alerta->id));
    }

    public function test_incluir_alertas_apaga_so_o_alerta_ligado_a_leitura_simulada(): void
    {
        $leituraSim = Leitura::where('instalacao_id', $this->inst2->id)->firstOrFail();
        $leituraReal = Leitura::where('instalacao_id', $this->instReal->id)->firstOrFail();

        $doSimulado = $this->alerta($this->inst2->lixeira, $leituraSim);
        $doReal = $this->alerta($this->instReal->lixeira, $leituraReal);
        // Alerta da lixeira simulada, mas sem leitura de abertura: não depende das leituras, então fica.
        $semLeitura = $this->alerta($this->inst2->lixeira, null);

        $this->assertSame(0, $this->limpar(['--confirmar' => true, '--incluir-alertas' => true]));

        $this->assertStringContainsString('Alertas excluídos: 1', Artisan::output());
        $this->assertNull(Alerta::find($doSimulado->id));
        $this->assertNotNull(Alerta::find($doReal->id));
        $this->assertNotNull(Alerta::find($semLeitura->id));
        $this->assertSame(3, Leitura::count());
    }

    /**
     * Etapa 17: alertas gerados de verdade pela ingestão (TelemetriaService → AlertaService), não
     * inseridos à mão. Na lixeira simulada: um episódio já resolvido e outro aberto (4 alertas);
     * na REN-001: 2 alertas abertos, que precisam ficar intactos junto com tudo o mais do real.
     */
    public function test_limpeza_remove_os_alertas_gerados_nos_simulados_e_preserva_a_ren_001(): void
    {
        $telemetria = app(TelemetriaService::class);
        // Lixeiras de 260/20 mm: 32 mm = 95 %, 260 mm = 0 %. Leituras depois das do setUp.
        $serie = fn (array $distancias, int $boot, int $minutoInicial) => array_map(fn (int $i) => [
            'boot_count' => $boot,
            'sequencia' => $i,
            'medido_em' => now()->subMinutes($minutoInicial - $i)->utc()->format('Y-m-d\TH:i:s\Z'),
            'distancia_mm' => $distancias[$i],
            'rssi' => -67,
        ], array_keys($distancias));

        $telemetria->processar($this->sim2->fresh(), $this->inst2->fresh(), ['leituras' => $serie([32, 32, 32, 260, 260, 260], 900, 14)]);
        $telemetria->processar($this->sim2->fresh(), $this->inst2->fresh(), ['leituras' => $serie([32, 32, 32], 901, 7)]);
        $telemetria->processar($this->real->fresh(), $this->instReal->fresh(), ['leituras' => $serie([32, 32, 32], 902, 7)]);

        $lixeira2 = $this->inst2->lixeira_id;
        $lixeiraReal = $this->instReal->lixeira_id;
        $this->assertSame(4, Alerta::where('lixeira_id', $lixeira2)->count());
        $this->assertSame(2, Alerta::where('lixeira_id', $lixeira2)->whereNotNull('resolvido_em')->count());
        $this->assertSame(2, Alerta::where('lixeira_id', $lixeiraReal)->aberto()->count());

        $antes = $this->fotografiaDoReal();
        $alertasDoReal = Alerta::where('lixeira_id', $lixeiraReal)->orderBy('id')->get()->toArray();

        // Sem --incluir-alertas, a FK RESTRICT impede: nada é apagado.
        $this->assertSame(1, $this->limpar(['--confirmar' => true]));
        $this->assertSame(6, Alerta::count());

        $this->assertSame(0, $this->limpar(['--confirmar' => true, '--incluir-alertas' => true]));

        $this->assertStringContainsString('Alertas excluídos: 4', Artisan::output());
        $this->assertSame(0, Alerta::where('lixeira_id', $lixeira2)->count());
        $this->assertSame($alertasDoReal, Alerta::where('lixeira_id', $lixeiraReal)->orderBy('id')->get()->toArray());
        $this->assertSame($antes, $this->fotografiaDoReal());
        $this->assertSame(6, Leitura::where('instalacao_id', $this->instReal->id)->count());
    }

    public function test_tabela_desconhecida_que_referencia_leituras_aborta_sem_apagar(): void
    {
        // DDL é transacional no PostgreSQL: o RefreshDatabase desfaz esta tabela ao fim do teste.
        Schema::create('tmp_referencia_leituras', function ($tabela) {
            $tabela->id();
            $tabela->bigInteger('leitura_id');
            $tabela->foreign('leitura_id')->references('id')->on('leituras')->restrictOnDelete();
        });

        $this->assertSame(1, $this->limpar(['--confirmar' => true]));

        $this->assertStringContainsString('tmp_referencia_leituras', Artisan::output());
        $this->assertSame(12, Leitura::count());
    }

    public function test_as_fks_continuam_restrict_e_o_banco_recusa_apagar_leitura_referenciada(): void
    {
        // Prova que o comando não depende de CASCADE: apagar direto uma leitura referenciada falha.
        $leitura = Leitura::where('instalacao_id', $this->inst2->id)->firstOrFail();
        $this->alerta($this->inst2->lixeira, $leitura);

        $this->expectException(QueryException::class);

        Leitura::whereKey($leitura->id)->delete();
    }
}
