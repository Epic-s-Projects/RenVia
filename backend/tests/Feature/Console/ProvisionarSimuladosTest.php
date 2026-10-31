<?php

namespace Tests\Feature\Console;

use App\Console\Commands\ProvisionarSimulados;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use Carbon\CarbonImmutable;
use Database\Seeders\OrganizacaoSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * renvia:provisionar-simulados. Roda em renvia_test (phpunit.xml força DB_DATABASE).
 * O arquivo de credenciais vai para um caminho temporário (--arquivo): nunca para o de desenvolvimento.
 */
class ProvisionarSimuladosTest extends TestCase
{
    use RefreshDatabase;

    private const AGORA = '2026-10-10T14:31:00Z';

    private string $arquivo;

    private Organizacao $organizacao;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(CarbonImmutable::parse(self::AGORA));
        $this->seed(OrganizacaoSeeder::class);
        $this->organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();
        $this->arquivo = sys_get_temp_dir().DIRECTORY_SEPARATOR.'renvia-cred-'.bin2hex(random_bytes(6)).'.json';
    }

    protected function tearDown(): void
    {
        if (is_file($this->arquivo)) {
            unlink($this->arquivo);
        }

        parent::tearDown();
    }

    private function provisionar(array $opcoes = []): int
    {
        return Artisan::call('renvia:provisionar-simulados', ['--arquivo' => $this->arquivo] + $opcoes);
    }

    /** @return array<string, array<string, mixed>> credenciais por código de dispositivo */
    private function credenciais(): array
    {
        $dados = json_decode((string) file_get_contents($this->arquivo), true);

        return array_column($dados['dispositivos'], null, 'dispositivo_codigo');
    }

    public function test_ate_3_cria_lixeiras_dispositivos_e_instalacoes_simulados(): void
    {
        $this->assertSame(0, $this->provisionar(['--ate' => 3]));

        $lixeiras = Lixeira::whereIn('codigo', ['REN-002', 'REN-003'])->orderBy('codigo')->get();
        $this->assertCount(2, $lixeiras);

        foreach ($lixeiras as $lixeira) {
            $this->assertStringStartsWith('[SIMULADA]', $lixeira->descricao);
            $this->assertSame($this->organizacao->id, $lixeira->organizacao_id);
        }

        // N = 2 → corredor (10 L); N = 3 → sala de aula (30 L).
        $this->assertSame([260, 20], [$lixeiras[0]->altura_util_mm, $lixeiras[0]->zona_morta_mm]);
        $this->assertSame([380, 20], [$lixeiras[1]->altura_util_mm, $lixeiras[1]->zona_morta_mm]);

        foreach (['SIM-002' => 'REN-002', 'SIM-003' => 'REN-003'] as $codigo => $codigoLixeira) {
            $dispositivo = Dispositivo::where('codigo', $codigo)->firstOrFail();
            $this->assertSame('simulado', $dispositivo->tipo);
            $this->assertTrue($dispositivo->ativo);

            $instalacao = Instalacao::ativa()->where('dispositivo_id', $dispositivo->id)->firstOrFail();
            $this->assertSame($codigoLixeira, $instalacao->lixeira->codigo);
            // §7 do CLAUDE.md: dispositivo e lixeira na mesma organização.
            $this->assertSame($dispositivo->organizacao_id, $instalacao->lixeira->organizacao_id);
            // Padrão: a instalação começa 180 dias antes (limita o histórico máximo).
            $this->assertTrue($instalacao->iniciada_em->equalTo(CarbonImmutable::parse(self::AGORA)->subDays(180)));
        }
    }

    public function test_credenciais_batem_com_o_banco_e_os_tokens_nao_aparecem_na_saida(): void
    {
        $this->assertSame(0, $this->provisionar(['--ate' => 2]));
        $saida = Artisan::output();

        $entrada = $this->credenciais()['SIM-002'];
        $dispositivo = Dispositivo::where('codigo', 'SIM-002')->firstOrFail();

        $this->assertMatchesRegularExpression('/^\d+\.[A-Za-z0-9_-]{43}$/', $entrada['token']);
        [$id, $segredo] = explode('.', $entrada['token']);

        $this->assertSame($dispositivo->id, (int) $id);
        $this->assertSame($dispositivo->id, $entrada['dispositivo_id']);
        $this->assertTrue(Hash::check($segredo, $dispositivo->token_hash));

        $this->assertSame('simulado', $entrada['tipo']);
        $this->assertSame('REN-002', $entrada['lixeira_codigo']);
        $this->assertSame('corredor', $entrada['perfil']);
        $this->assertSame([260, 20, 900], [$entrada['altura_util_mm'], $entrada['zona_morta_mm'], $entrada['intervalo_envio_s']]);
        $this->assertSame('2026-04-13T14:31:00Z', $entrada['iniciada_em']);

        $this->assertStringNotContainsString($entrada['token'], $saida);
        $this->assertStringNotContainsString($segredo, $saida);
    }

    public function test_o_token_gerado_autentica_na_api(): void
    {
        $this->provisionar(['--ate' => 2]);

        $this->withHeader('Authorization', 'Bearer '.$this->credenciais()['SIM-002']['token'])
            ->getJson('/api/v1/dispositivo')
            ->assertOk()
            ->assertJsonPath('dispositivo.codigo', 'SIM-002')
            ->assertJsonPath('dispositivo.tipo', 'simulado')
            ->assertJsonPath('instalacao.lixeira.codigo', 'REN-002');
    }

    public function test_segunda_execucao_nao_duplica_nem_rotaciona_token(): void
    {
        $this->provisionar(['--ate' => 3]);
        $antes = $this->credenciais();
        $hashes = Dispositivo::orderBy('id')->pluck('token_hash', 'codigo')->all();

        $this->assertSame(0, $this->provisionar(['--ate' => 3]));

        $this->assertSame(2, Lixeira::count());
        $this->assertSame(2, Dispositivo::count());
        $this->assertSame(2, Instalacao::count());
        $this->assertSame($antes, $this->credenciais());
        $this->assertSame($hashes, Dispositivo::orderBy('id')->pluck('token_hash', 'codigo')->all());
    }

    public function test_ampliar_o_alvo_preserva_os_tokens_anteriores(): void
    {
        $this->provisionar(['--ate' => 2]);
        $primeiro = $this->credenciais()['SIM-002'];

        $this->assertSame(0, $this->provisionar(['--ate' => 4]));

        $depois = $this->credenciais();
        $this->assertCount(3, $depois);
        $this->assertSame($primeiro, $depois['SIM-002']);
    }

    public function test_instalacao_existente_nunca_e_alterada(): void
    {
        $this->provisionar(['--ate' => 2, '--iniciada-ha-dias' => 180]);
        $inicio = Instalacao::firstOrFail()->iniciada_em;

        $this->travelTo(CarbonImmutable::parse(self::AGORA)->addDays(10));
        $this->assertSame(0, $this->provisionar(['--ate' => 2, '--iniciada-ha-dias' => 30]));

        $this->assertTrue(Instalacao::firstOrFail()->iniciada_em->equalTo($inicio));
        $this->assertSame('2026-04-13T14:31:00Z', $this->credenciais()['SIM-002']['iniciada_em']);
    }

    public function test_rotacionar_troca_o_token_de_um_dispositivo_simulado(): void
    {
        $this->provisionar(['--ate' => 2]);
        $antigo = $this->credenciais()['SIM-002']['token'];

        $this->assertSame(0, $this->provisionar(['--ate' => 2, '--rotacionar' => ['SIM-002']]));

        $novo = $this->credenciais()['SIM-002']['token'];
        $this->assertNotSame($antigo, $novo);

        $hash = Dispositivo::where('codigo', 'SIM-002')->value('token_hash');
        $this->assertTrue(Hash::check(explode('.', $novo)[1], $hash));
        $this->assertFalse(Hash::check(explode('.', $antigo)[1], $hash));
    }

    public function test_rotacionar_recusa_dispositivo_real(): void
    {
        $real = Dispositivo::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'SIM-009',
            'tipo' => 'real',
            'token_hash' => Hash::make('segredo-real-fictício'),
            'firmware' => 'x',
        ]);

        $this->assertSame(1, $this->provisionar(['--ate' => 2, '--rotacionar' => ['SIM-009']]));

        $this->assertSame($real->token_hash, $real->fresh()->token_hash);
        // Recusa ANTES de mudar qualquer coisa: nem o SIM-002 foi criado.
        $this->assertSame(0, Lixeira::count());
    }

    public function test_codigo_de_dispositivo_real_colidindo_e_recusado(): void
    {
        $real = Dispositivo::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'SIM-003',
            'tipo' => 'real',
            'token_hash' => Hash::make('segredo-real-fictício'),
            'firmware' => 'x',
        ]);

        $this->assertSame(1, $this->provisionar(['--ate' => 3]));

        $this->assertStringContainsString('SIM-003 já existe como dispositivo real', Artisan::output());
        $this->assertSame($real->token_hash, $real->fresh()->token_hash);
        $this->assertSame(0, Instalacao::where('dispositivo_id', $real->id)->count());
    }

    public function test_lixeira_existente_que_nao_e_simulada_e_recusada(): void
    {
        $lixeira = Lixeira::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'REN-002',
            'descricao' => 'Lixeira física de verdade',
            'latitude' => '-22.370000',
            'longitude' => '-47.380000',
            'altura_util_mm' => 300,
            'volume_util_l' => '12.00',
        ]);

        $this->assertSame(1, $this->provisionar(['--ate' => 2]));

        $this->assertSame(0, Dispositivo::count());
        $this->assertSame('Lixeira física de verdade', $lixeira->fresh()->descricao);
    }

    public function test_dispositivo_com_instalacao_ativa_em_outra_lixeira_e_recusado(): void
    {
        $this->provisionar(['--ate' => 2]);
        $dispositivo = Dispositivo::where('codigo', 'SIM-002')->firstOrFail();

        // Move o SIM-002 para outra lixeira: a instalação REN-002 é encerrada e outra começa.
        Instalacao::where('dispositivo_id', $dispositivo->id)->update(['encerrada_em' => now()->subDay()]);
        $outra = Lixeira::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'OUTRA',
            'descricao' => 'outra',
            'latitude' => '1.000000',
            'longitude' => '1.000000',
            'altura_util_mm' => 300,
            'volume_util_l' => '12.00',
        ]);
        Instalacao::create(['dispositivo_id' => $dispositivo->id, 'lixeira_id' => $outra->id, 'iniciada_em' => now()->subHour()]);

        $this->assertSame(1, $this->provisionar(['--ate' => 2]));

        $this->assertSame(2, Instalacao::where('dispositivo_id', $dispositivo->id)->count());
    }

    public function test_recusa_fora_do_ambiente_local(): void
    {
        $this->app->detectEnvironment(fn () => 'production');

        $this->assertSame(1, $this->provisionar(['--ate' => 2]));

        $this->assertSame(0, Dispositivo::count());
        $this->assertFileDoesNotExist($this->arquivo);
    }

    public function test_instalacao_nao_pode_comecar_antes_do_piso_de_2025(): void
    {
        // 2026-10-10 menos 900 dias cai em 2024.
        $this->assertSame(1, $this->provisionar(['--ate' => 2, '--iniciada-ha-dias' => 900]));

        $this->assertSame(0, Instalacao::count());
    }

    public function test_alvo_fora_da_faixa_e_recusado(): void
    {
        $this->assertSame(1, $this->provisionar(['--ate' => 1]));
        $this->assertSame(1, $this->provisionar(['--ate' => 1000]));
        $this->assertSame(0, Lixeira::count());
    }

    public function test_arquivo_ilegivel_nao_e_sobrescrito(): void
    {
        file_put_contents($this->arquivo, 'isto não é json');

        $this->assertSame(1, $this->provisionar(['--ate' => 2]));

        $this->assertSame('isto não é json', file_get_contents($this->arquivo));
        $this->assertSame(0, Dispositivo::count());
    }

    public function test_catalogo_e_deterministico_valido_e_nunca_coincide_com_a_sentinela(): void
    {
        $pontos = [];

        for ($n = 2; $n <= 999; $n++) {
            $cat = ProvisionarSimulados::catalogo($n);

            $this->assertSame($cat, ProvisionarSimulados::catalogo($n));
            $this->assertLessThan($cat['altura_util_mm'], $cat['zona_morta_mm']); // chk_lixeiras_zona_morta
            $this->assertLessThanOrEqual(120, mb_strlen($cat['descricao']));      // VARCHAR(120)
            $this->assertGreaterThan(0.0, (float) $cat['latitude']);
            $this->assertLessThan(90.0, (float) $cat['latitude']);
            $this->assertGreaterThan(0.0, (float) $cat['longitude']);
            $this->assertLessThan(180.0, (float) $cat['longitude']);

            $pontos[$cat['latitude'].','.$cat['longitude']] = true;
        }

        // Nenhum ponto repetido: o mapa do dashboard não empilha lixeiras.
        $this->assertCount(998, $pontos);
        $this->assertSame(['corredor', 'sala_aula', 'refeitorio', 'corredor'], array_map(
            fn (int $n) => ProvisionarSimulados::catalogo($n)['perfil'],
            [2, 3, 4, 5]
        ));
    }
}
