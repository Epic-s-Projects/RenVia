<?php

namespace Tests\Feature\Simulacao;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Models\Usuario;
use App\Services\SimulacaoManual;
use App\Services\TelemetriaService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Simulador manual (Etapa 30, docs/api/contrato-simulacao.md): o admin envia UMA leitura de um dispositivo
 * SIMULADO pelo dashboard, e ela entra pelo TelemetriaService como qualquer outra. Tudo em renvia_test.
 *
 * O relógio NÃO é congelado aqui: o endpoint exige horário estritamente crescente por lixeira, e o que se
 * prova é justamente o comportamento com o relógio real.
 */
class SimulacaoManualTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private Lixeira $nova;

    private Instalacao $instalacaoNova;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();

        // O exemplo da regra: uma lixeira NOVA e um dispositivo SIMULADO novo, instalado. Sem configuração.
        $this->nova = $this->novaLixeira($this->orgA, 'REN-025');
        $this->instalacaoNova = $this->dispositivoInstaladoEm($this->nova, 'SIM-025', 'simulado');
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function enviar(Lixeira|int $lixeira, array $corpo, ?Usuario $ator = null): TestResponse
    {
        $id = $lixeira instanceof Lixeira ? $lixeira->id : $lixeira;

        return $this->como($ator ?? $this->adminA)->postJson("/api/v1/simulacao/lixeiras/{$id}/leituras", $corpo);
    }

    private function leiturasDa(Instalacao $instalacao)
    {
        return DB::table('leituras')->where('instalacao_id', $instalacao->id)->orderBy('id')->get();
    }

    // ---- sem habilitação por ambiente -------------------------------------------------------------------

    /** O simulador é funcionalidade normal: nada em .env, config, rota ou código decide "ligado/desligado". */
    public function test_o_simulador_nao_depende_de_variavel_de_ativacao_nem_de_configuracao(): void
    {
        $this->assertFileDoesNotExist(base_path('config/renvia.php'));
        $this->assertNull(config('renvia'));
        $this->assertFileDoesNotExist(base_path('app/Services/ConfiguracaoDaSimulacao.php'));

        foreach (['.env.example', 'app', 'routes', 'config'] as $caminho) {
            $arquivos = is_file(base_path($caminho)) ? [base_path($caminho)] : array_map(fn ($f) => $f->getPathname(), iterator_to_array(new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(base_path($caminho), \FilesystemIterator::SKIP_DOTS))));
            foreach ($arquivos as $arquivo) {
                $this->assertDoesNotMatchRegularExpression('/SIMULACAO_MANUAL|simulacao_desabilitada|lixeira_protegida|simulacao_configuracao_invalida|renvia\.simulacao_manual/', (string) file_get_contents($arquivo), $arquivo);
            }
        }
    }

    public function test_o_admin_acessa_o_simulador_sem_nenhuma_configuracao_previa(): void
    {
        $lista = $this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->assertOk();

        $this->assertArrayNotHasKey('habilitada', $lista->json());
        $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();
    }

    // ---- quem pode ----------------------------------------------------------------------------------

    public function test_so_o_admin_da_organizacao_alcanca_o_simulador(): void
    {
        $this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->assertOk();

        foreach ([$this->operadorA, $this->superadmin] as $ator) {
            foreach ([
                $this->como($ator)->getJson('/api/v1/simulacao/lixeiras'),
                $this->como($ator)->getJson("/api/v1/simulacao/lixeiras/{$this->nova->id}"),
                $this->enviar($this->nova, ['ocupacao_pct' => 50], $ator),
            ] as $resposta) {
                $this->assertErroApiSemDetalhes($resposta, 403, 'acesso_negado');
            }
        }
        $this->assertSame(0, $this->leiturasDa($this->instalacaoNova)->count());
    }

    public function test_sem_sessao_e_401(): void
    {
        $this->assertErroApiSemDetalhes($this->outroNavegador()->daSpa()->getJson('/api/v1/simulacao/lixeiras'), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes($this->outroNavegador()->daSpa()->postJson("/api/v1/simulacao/lixeiras/{$this->nova->id}/leituras", ['ocupacao_pct' => 50]), 401, 'nao_autenticado');
    }

    public function test_admin_de_outra_organizacao_recebe_404_idem_a_id_inexistente_e_nada_e_gravado(): void
    {
        $outra = $this->como($this->adminB)->getJson("/api/v1/simulacao/lixeiras/{$this->nova->id}");
        $inexistente = $this->como($this->adminB)->getJson('/api/v1/simulacao/lixeiras/999999');
        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($inexistente->getContent(), $outra->getContent());

        $this->assertErroApiSemDetalhes($this->enviar($this->nova, ['ocupacao_pct' => 50], $this->adminB), 404, 'recurso_nao_encontrado');
        $this->assertSame(0, $this->leiturasDa($this->instalacaoNova)->count());
        // A organização B não enxerga a lixeira da A na lista.
        $this->assertSame([], $this->como($this->adminB)->getJson('/api/v1/simulacao/lixeiras')->assertOk()->json('lixeiras'));
    }

    // ---- elegibilidade: automática, por DADO ----------------------------------------------------------

    public function test_a_lixeira_nova_com_dispositivo_simulado_instalado_aparece_sozinha(): void
    {
        $lista = $this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->assertOk();

        $this->assertSame(['REN-025'], collect($lista->json('lixeiras'))->pluck('codigo')->all());
        $item = $lista->json('lixeiras.0');
        $this->assertSame($this->nova->id, $item['id']);
        $this->assertSame(['id' => $this->instalacaoNova->dispositivo_id, 'codigo' => 'SIM-025', 'tipo' => 'simulado'], $item['dispositivo']);
        $this->assertEquals(['altura_util_mm' => 260, 'zona_morta_mm' => 20, 'volume_util_l' => 10.0], $item['geometria']);
        $this->assertSame(0.42, $item['resolucao_pct']);
        $this->assertNull($item['ultima_leitura']);
        $this->assertSame(['total_leituras' => 0, 'primeira_leitura_em' => null], $item['historico']);
    }

    /** A regra é o `tipo` do dispositivo: o código dele (com ou sem "SIM-") e o da lixeira não decidem nada. */
    public function test_a_decisao_e_pelo_tipo_do_dispositivo_nunca_pelo_codigo(): void
    {
        $semPrefixo = $this->novaLixeira($this->orgA, 'ABC-1');
        $this->dispositivoInstaladoEm($semPrefixo, 'ZZZ-9', 'simulado'); // simulado SEM "SIM-" no código
        $comPrefixoReal = $this->novaLixeira($this->orgA, 'REN-031');
        $this->dispositivoInstaladoEm($comPrefixoReal, 'SIM-031', 'real'); // "SIM-" no código, mas REAL

        $codigos = collect($this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->json('lixeiras'))->pluck('codigo')->sort()->values()->all();

        $this->assertSame(['ABC-1', 'REN-025'], $codigos);
        $this->enviar($semPrefixo, ['ocupacao_pct' => 40])->assertCreated();
        $this->assertErroApiSemDetalhes($this->enviar($comPrefixoReal, ['ocupacao_pct' => 40]), 409, 'lixeira_nao_simulada');
    }

    public function test_nao_aparecem_real_sem_instalacao_dispositivo_inativo_e_instalacao_encerrada(): void
    {
        $real = $this->novaLixeira($this->orgA, 'REN-030');
        $this->dispositivoInstaladoEm($real, 'ESP-030', 'real');
        $semInstalacao = $this->novaLixeira($this->orgA, 'REN-031');
        $inativo = $this->novaLixeira($this->orgA, 'REN-032');
        $this->dispositivoInstaladoEm($inativo, 'SIM-032', 'simulado');
        Dispositivo::where('codigo', 'SIM-032')->update(['ativo' => false]);
        $encerrada = $this->novaLixeira($this->orgA, 'REN-033');
        $instalacao = $this->dispositivoInstaladoEm($encerrada, 'SIM-033', 'simulado');
        $instalacao->forceFill(['encerrada_em' => now()->addSecond()])->save();

        $codigos = collect($this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->json('lixeiras'))->pluck('codigo')->all();

        $this->assertSame(['REN-025'], $codigos);
        // A REN-001 da organização A (seed, sem dispositivo) também não.
        $this->assertNotContains('REN-001', $codigos);
    }

    public function test_cada_recusa_de_elegibilidade_tem_codigo_proprio_no_detalhe_e_no_envio(): void
    {
        $real = $this->novaLixeira($this->orgA, 'REN-030');
        $this->dispositivoInstaladoEm($real, 'ESP-030', 'real');
        $semInstalacao = $this->novaLixeira($this->orgA, 'REN-031');
        $inativa = $this->novaLixeira($this->orgA, 'REN-032');
        $this->dispositivoInstaladoEm($inativa, 'SIM-032', 'simulado');
        Dispositivo::where('codigo', 'SIM-032')->update(['ativo' => false]);
        $encerrada = $this->novaLixeira($this->orgA, 'REN-033');
        $this->dispositivoInstaladoEm($encerrada, 'SIM-033', 'simulado')->forceFill(['encerrada_em' => now()->addSecond()])->save();

        $contatoReal = Dispositivo::where('codigo', 'ESP-030')->value('ultimo_contato_em');
        $antes = DB::table('leituras')->count();

        foreach ([[$real, 'lixeira_nao_simulada'], [$semInstalacao, 'sem_instalacao_ativa'], [$inativa, 'dispositivo_inativo'], [$encerrada, 'sem_instalacao_ativa']] as [$lixeira, $codigo]) {
            $this->assertErroApiSemDetalhes($this->como($this->adminA)->getJson("/api/v1/simulacao/lixeiras/{$lixeira->id}"), 409, $codigo);
            $this->assertErroApiSemDetalhes($this->enviar($lixeira, ['ocupacao_pct' => 50]), 409, $codigo);
        }

        $this->assertSame($antes, DB::table('leituras')->count());
        // Dispositivo REAL: nem o "último contato" muda (a recusa vem antes de qualquer efeito).
        $this->assertSame($contatoReal, Dispositivo::where('codigo', 'ESP-030')->value('ultimo_contato_em'));
    }

    /** A REN-001 (real) de uma organização e uma lixeira com o MESMO código em outra: o que vale é o dado. */
    public function test_mesmo_codigo_em_duas_organizacoes_nao_confunde_nada(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real'); // REN-001 da A, real
        $b = $this->novaLixeira($this->orgB, 'REN-001');
        $this->dispositivoInstaladoEm($b, 'SIM-B1', 'simulado');          // REN-001 da B, simulada

        $this->assertErroApiSemDetalhes($this->enviar($this->lixeiraA, ['ocupacao_pct' => 50]), 409, 'lixeira_nao_simulada');
        $this->enviar($b, ['ocupacao_pct' => 50], $this->adminB)->assertCreated();
    }

    // ---- o envio -----------------------------------------------------------------------------------------

    public function test_envia_uma_leitura_pelo_telemetria_service_e_responde_com_o_resultado(): void
    {
        $resposta = $this->enviar($this->nova, ['ocupacao_pct' => 70])->assertCreated();

        $leitura = $resposta->json('leitura');
        $this->assertSame(SimulacaoManual::BOOT_COUNT, $leitura['boot_count']);
        $this->assertSame(0, $leitura['sequencia']);
        $this->assertSame(92, $leitura['distancia_mm']); // 260 − 0,70 × 240
        $this->assertSame(70, $leitura['ocupacao_pedida']);
        $this->assertSame(70, $leitura['ocupacao_gravada']);
        $this->assertTrue($leitura['exata']);
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $leitura['medido_em']);

        $linha = $this->leiturasDa($this->instalacaoNova)->sole();
        $this->assertSame($leitura['id'], (int) $linha->id);
        $this->assertSame(92, (int) $linha->distancia_mm);
        $this->assertSame(70, (int) $linha->ocupacao_pct); // derivado calculado pelo serviço, não aceito do navegador
        $this->assertSame(SimulacaoManual::BOOT_COUNT, (int) $linha->boot_count);
        // Modo B com atraso zero: medido_em = recebido_em (um relógio só), com microssegundos.
        $this->assertSame($linha->medido_em, $linha->recebido_em);
        $this->assertSame(-61, (int) $linha->rssi); // o RSSI que o dispositivo já tinha (o helper cria com -61)
    }

    public function test_a_resposta_nunca_traz_token_nem_dados_do_dispositivo_alem_do_codigo(): void
    {
        $corpo = $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated()->getContent()
            .$this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->getContent()
            .$this->como($this->adminA)->getJson("/api/v1/simulacao/lixeiras/{$this->nova->id}")->getContent();

        foreach (['token', 'token_hash', self::HASH_SECRETO, 'password'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $corpo);
        }
    }

    public function test_atualiza_o_ultimo_contato_do_dispositivo_como_a_telemetria_real_faz(): void
    {
        $this->assertNull(Dispositivo::where('codigo', 'SIM-025')->value('ultimo_contato_em'));

        $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();

        $contato = CarbonImmutable::parse(Dispositivo::where('codigo', 'SIM-025')->value('ultimo_contato_em'));
        $this->assertLessThan(30, abs($contato->diffInSeconds(now())));
    }

    public function test_dispositivo_sem_rssi_usa_o_valor_neutro_documentado(): void
    {
        Dispositivo::where('codigo', 'SIM-025')->update(['rssi' => null]);

        $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();

        $this->assertSame(SimulacaoManual::RSSI_PADRAO, (int) $this->leiturasDa($this->instalacaoNova)->sole()->rssi);
    }

    public function test_usa_o_rssi_do_dispositivo_quando_ele_existe(): void
    {
        Dispositivo::where('codigo', 'SIM-025')->update(['rssi' => -47]);

        $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();

        $this->assertSame(-47, (int) $this->leiturasDa($this->instalacaoNova)->sole()->rssi);
        $this->assertSame(-47, Dispositivo::where('codigo', 'SIM-025')->value('rssi'));
    }

    /** Lixeira inativa continua recebendo leitura (CLAUDE.md §11.6), como na telemetria real. */
    public function test_lixeira_desativada_continua_aceita(): void
    {
        $this->nova->forceFill(['ativo' => false])->save();

        $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();
    }

    // ---- identificadores do SERVIDOR -------------------------------------------------------------------------

    public function test_a_sequencia_cresce_de_um_em_um_e_o_horario_so_avanca(): void
    {
        foreach (range(0, 4) as $esperada) {
            $this->assertSame($esperada, $this->enviar($this->nova, ['ocupacao_pct' => 10 * $esperada])->assertCreated()->json('leitura.sequencia'));
        }

        $linhas = $this->leiturasDa($this->instalacaoNova);
        $this->assertSame([0, 1, 2, 3, 4], $linhas->pluck('sequencia')->map(fn ($s) => (int) $s)->all());
        $horarios = $linhas->pluck('medido_em')->map(fn ($m) => CarbonImmutable::parse($m)->format('Y-m-d\TH:i:s.u'))->all();
        $ordenados = $horarios;
        sort($ordenados);
        $this->assertSame($ordenados, $horarios);
        $this->assertCount(5, array_unique($horarios), 'cada leitura tem um instante próprio (microssegundos)');
    }

    /** Leituras do histórico simulado anterior (boot_count do relógio) e uma sequência já usada no namespace web NÃO colidem. */
    public function test_nao_colide_com_o_historico_simulado_anterior_nem_com_envios_anteriores(): void
    {
        foreach (range(0, 5) as $s) {
            $this->leitura($this->instalacaoNova, "2026-11-02T18:0{$s}:00.000000Z", 30, ['boot_count' => 27_200_437, 'sequencia' => $s]); // como o histórico simulado anterior
        }
        $this->leitura($this->instalacaoNova, '2026-11-02T19:00:00.000000Z', 30, ['boot_count' => SimulacaoManual::BOOT_COUNT, 'sequencia' => 7]); // um envio web antigo

        $resposta = $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();

        $this->assertSame(8, $resposta->json('leitura.sequencia')); // MAX + 1 no namespace da web
        $this->assertSame(8, $this->leiturasDa($this->instalacaoNova)->count()); // 6 do histórico + 1 antigo + a nova: nada descartado
    }

    /** O mesmo namespace em INSTALAÇÕES diferentes não interfere (a chave inclui instalacao_id). */
    public function test_outra_instalacao_tem_a_propria_sequencia(): void
    {
        $segunda = $this->novaLixeira($this->orgA, 'REN-026');
        $instalacao2 = $this->dispositivoInstaladoEm($segunda, 'SIM-026', 'simulado');
        $this->enviar($this->nova, ['ocupacao_pct' => 10])->assertCreated();
        $this->enviar($this->nova, ['ocupacao_pct' => 10])->assertCreated();

        $this->assertSame(0, $this->enviar($segunda, ['ocupacao_pct' => 10])->assertCreated()->json('leitura.sequencia'));
        $this->assertSame(1, $this->leiturasDa($instalacao2)->count());
    }

    public function test_o_navegador_nao_escolhe_identificadores_horario_origem_nem_distancia(): void
    {
        $antes = DB::table('leituras')->count();

        foreach (['boot_count' => 1, 'sequencia' => 9, 'medido_em' => '2026-01-01T00:00:00Z', 'recebido_em' => '2026-01-01T00:00:00Z', 'dispositivo_id' => 1, 'instalacao_id' => 1,
            'origem' => 'real', 'tipo' => 'real', 'distancia_mm' => 100, 'ocupacao_gravada' => 99, 'rssi' => -1, 'organizacao_id' => 2, 'lixeira_id' => 3, 'token' => 'x'] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->enviar($this->nova, ['ocupacao_pct' => 50, $campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes, $campo);
        }
        $this->assertSame($antes, DB::table('leituras')->count());
    }

    public function test_o_horario_nao_retrocede_e_a_leitura_futura_de_outra_origem_barra_o_envio(): void
    {
        // Uma leitura 2 minutos NO FUTURO (a API aceita até 5): se a simulação entrasse, ficaria "retroativa"
        // para o AlertaService e seria gravada sem poder abrir nem fechar alerta, em silêncio.
        $futuro = CarbonImmutable::now('UTC')->addMinutes(2)->format('Y-m-d\TH:i:s.u\Z');
        $this->leitura($this->instalacaoNova, $futuro, 50, ['boot_count' => 27_000_000, 'sequencia' => 0]);

        $corpo = $this->assertErroApi($this->enviar($this->nova, ['ocupacao_pct' => 50]), 409, 'leitura_anterior_a_mais_recente');

        $this->assertObjectHasProperty('leitura_mais_recente_em', $corpo->erro->detalhes);
        $this->assertSame(1, $this->leiturasDa($this->instalacaoNova)->count());
    }

    public function test_coleta_com_horario_futuro_barra_o_envio_para_a_leitura_nao_ficar_retroativa(): void
    {
        // A coleta manual aceita ocorrida_em até 5 min à frente. Uma leitura simulada "agora" ficaria ANTES da
        // fronteira do AlertaService (que inclui a coleta) e seria gravada sem avaliar alertas.
        DB::table('coletas')->insert([
            'lixeira_id' => $this->nova->id, 'usuario_id' => $this->adminA->id, 'ocorrida_em' => CarbonImmutable::now('UTC')->addMinutes(3)->format('Y-m-d\TH:i:s.u\Z'),
            'origem' => 'manual', 'ocupacao_antes' => 50,
        ]);

        $corpo = $this->assertErroApi($this->enviar($this->nova, ['ocupacao_pct' => 95]), 409, 'leitura_anterior_a_mais_recente');

        $this->assertObjectHasProperty('leitura_mais_recente_em', $corpo->erro->detalhes);
        $this->assertSame(0, $this->leiturasDa($this->instalacaoNova)->count());
    }

    // ---- validação do corpo -------------------------------------------------------------------------------------

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function corposInvalidos(): array
    {
        return [
            'sem ocupação' => [[]],
            'texto' => [['ocupacao_pct' => '50']],
            'decimal' => [['ocupacao_pct' => 50.5]],
            'acima de 100' => [['ocupacao_pct' => 101]],
            'abaixo de 0' => [['ocupacao_pct' => -1]],
            'nulo' => [['ocupacao_pct' => null]],
            'booleano' => [['ocupacao_pct' => true]],
            'lista' => [['ocupacao_pct' => [50]]],
        ];
    }

    /** @param array<string, mixed> $corpo */
    #[\PHPUnit\Framework\Attributes\DataProvider('corposInvalidos')]
    public function test_corpo_invalido_da_422_e_nada_e_gravado(array $corpo): void
    {
        $corpoErro = $this->assertErroApi($this->enviar($this->nova, $corpo), 422, 'validacao_falhou');

        $this->assertObjectHasProperty('ocupacao_pct', $corpoErro->erro->detalhes);
        $this->assertSame(0, $this->leiturasDa($this->instalacaoNova)->count());
    }

    public function test_os_extremos_0_e_100_sao_aceitos(): void
    {
        $this->assertSame(260, $this->enviar($this->nova, ['ocupacao_pct' => 0])->assertCreated()->json('leitura.distancia_mm'));
        $this->assertSame(20, $this->enviar($this->nova, ['ocupacao_pct' => 100])->assertCreated()->json('leitura.distancia_mm'));
    }

    /** Altura útil acima do limite de distância da API (10.000 mm): 422 claro, em vez de o serviço rejeitar. */
    public function test_distancia_acima_do_limite_da_api_e_422(): void
    {
        $alta = $this->novaLixeira($this->orgA, 'REN-040', ['altura_util_mm' => 12000, 'zona_morta_mm' => 20]);
        $this->dispositivoInstaladoEm($alta, 'SIM-040', 'simulado');

        $this->assertErroApi($this->enviar($alta, ['ocupacao_pct' => 10]), 422, 'validacao_falhou');
        $this->assertSame(0, DB::table('leituras')->count());
    }

    // ---- geometria: aproximação ------------------------------------------------------------------------------------

    public function test_geometria_que_nao_permite_o_percentual_exato_avisa_que_e_aproximado(): void
    {
        $curta = $this->novaLixeira($this->orgA, 'REN-041', ['altura_util_mm' => 119, 'zona_morta_mm' => 20]); // curso de 99 mm
        $this->dispositivoInstaladoEm($curta, 'SIM-041', 'simulado');

        $leitura = $this->enviar($curta, ['ocupacao_pct' => 50])->assertCreated()->json('leitura');

        $this->assertSame(50, $leitura['ocupacao_pedida']);
        $this->assertSame(49, $leitura['ocupacao_gravada']);
        $this->assertFalse($leitura['exata']);
        $item = collect($this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->json('lixeiras'))->firstWhere('codigo', 'REN-041');
        $this->assertSame(1.01, $item['resolucao_pct']);
    }

    // ---- alertas: processamento real (Etapa 34: UMA leitura abre ou fecha) ---------------------------------------------

    public function test_uma_leitura_acima_do_limiar_abre_os_alertas_imediatamente_pelo_servico_real(): void
    {
        $r = $this->enviar($this->nova, ['ocupacao_pct' => 95])->assertCreated();
        $alertas = $r->json('alertas');

        $this->assertSame('critico', $alertas['estado']);
        $this->assertSame(['aberto' => true, 'limiar_abre' => 90, 'limiar_fecha' => 85], $alertas['nivel_critico']);
        $this->assertSame(['aberto' => true, 'limiar_abre' => 70, 'limiar_fecha' => 65], $alertas['nivel_atencao']);
        $this->assertArrayNotHasKey('debounce_n', $alertas);
        $this->assertArrayNotHasKey('seguidas_acima', $alertas['nivel_critico']);
        $this->assertArrayNotHasKey('faltam_para_abrir', $alertas['nivel_critico']);

        // Quem abriu foi o AlertaService, dentro do TelemetriaService: o alerta aponta para ESTA leitura.
        $registrados = DB::table('alertas')->where('lixeira_id', $this->nova->id)->orderBy('tipo')->get();
        $this->assertSame(['nivel_atencao', 'nivel_critico'], $registrados->pluck('tipo')->all());
        $this->assertSame([$r->json('leitura.id')], $registrados->pluck('leitura_abertura_id')->unique()->map(fn ($i) => (int) $i)->all());
        $this->assertSame(95, (int) $registrados->first()->valor_disparo);
    }

    /** A sequência de demonstração: 50 → 75 → 95 → 30, cada leitura mudando o estado na hora. */
    public function test_a_sequencia_de_demonstracao_muda_o_estado_a_cada_leitura(): void
    {
        $estados = [];
        foreach ([50, 75, 95, 30] as $pct) {
            $estados[$pct] = $this->enviar($this->nova, ['ocupacao_pct' => $pct])->assertCreated()->json('alertas.estado');
        }

        $this->assertSame([50 => 'normal', 75 => 'atencao', 95 => 'critico', 30 => 'normal'], $estados);
        $this->assertSame(0, DB::table('alertas')->whereNull('resolvido_em')->count());
        $this->assertSame(['histerese', 'histerese'], DB::table('alertas')->orderBy('tipo')->pluck('motivo_resolucao')->all());
    }

    public function test_uma_leitura_abaixo_do_fechamento_resolve_por_histerese_e_a_faixa_de_histerese_mantem(): void
    {
        $this->enviar($this->nova, ['ocupacao_pct' => 95])->assertCreated();
        $this->assertSame(2, DB::table('alertas')->whereNull('resolvido_em')->count());

        // 87 % está entre 85 e 90: o crítico continua aberto (histerese).
        $this->assertSame('critico', $this->enviar($this->nova, ['ocupacao_pct' => 87])->assertCreated()->json('alertas.estado'));
        // 80 % fecha o crítico (< 85) e mantém a atenção (>= 65).
        $this->assertSame('atencao', $this->enviar($this->nova, ['ocupacao_pct' => 80])->assertCreated()->json('alertas.estado'));
        $this->assertSame(['nivel_atencao'], DB::table('alertas')->whereNull('resolvido_em')->pluck('tipo')->all());
        // 60 % fecha a atenção.
        $ultima = $this->enviar($this->nova, ['ocupacao_pct' => 60])->assertCreated()->json('alertas');

        $this->assertSame('normal', $ultima['estado']);
        $this->assertSame(0, DB::table('alertas')->whereNull('resolvido_em')->count());
        $this->assertSame(['histerese', 'histerese'], DB::table('alertas')->pluck('motivo_resolucao')->all());
    }

    public function test_o_detalhe_traz_a_situacao_dos_alertas_antes_de_enviar(): void
    {
        $this->enviar($this->nova, ['ocupacao_pct' => 75])->assertCreated();

        $detalhe = $this->como($this->adminA)->getJson("/api/v1/simulacao/lixeiras/{$this->nova->id}")->assertOk()->json('lixeira');

        $this->assertSame(1, $detalhe['historico']['total_leituras']);
        $this->assertSame(75, $detalhe['ultima_leitura']['ocupacao_pct']);
        $this->assertSame('atencao', $detalhe['alertas']['estado']);
        $this->assertTrue($detalhe['alertas']['nivel_atencao']['aberto']);
        $this->assertFalse($detalhe['alertas']['nivel_critico']['aberto']);
    }

    /** A situação usa os limiares DA LIXEIRA, não números fixos. */
    public function test_a_situacao_respeita_os_limiares_configurados_da_lixeira(): void
    {
        $this->nova->forceFill(['limiar_atencao' => 50, 'limiar_critico' => 60, 'histerese_pct' => 5])->save();

        $r = $this->enviar($this->nova, ['ocupacao_pct' => 55])->assertCreated()->json('alertas');

        $this->assertSame(50, $r['nivel_atencao']['limiar_abre']);
        $this->assertSame(45, $r['nivel_atencao']['limiar_fecha']);
        $this->assertTrue($r['nivel_atencao']['aberto']);
        $this->assertFalse($r['nivel_critico']['aberto']);
        $this->assertSame('atencao', $r['estado']);
    }

    // ---- o TelemetriaService é o único caminho ---------------------------------------------------------------------------

    public function test_o_envio_passa_pelo_telemetria_service(): void
    {
        $chamadas = 0;
        $real = app(TelemetriaService::class);
        $this->instance(TelemetriaService::class, new class($real, function () use (&$chamadas) { $chamadas++; }) extends TelemetriaService {
            public function __construct(private TelemetriaService $real, private \Closure $aoChamar)
            {
                parent::__construct(app(\App\Services\AlertaService::class), app(\App\Services\ConsultaLixeiras::class));
            }

            public function processar(Dispositivo $dispositivo, Instalacao $instalacao, array $envelope): array
            {
                ($this->aoChamar)();

                return $this->real->processar($dispositivo, $instalacao, $envelope);
            }
        });

        $this->enviar($this->nova, ['ocupacao_pct' => 50])->assertCreated();

        $this->assertSame(1, $chamadas);
    }

    /** Barreira estática: o código da simulação NÃO escreve em leituras nem em alertas. */
    public function test_o_codigo_da_simulacao_nao_grava_direto_em_leituras_nem_em_alertas(): void
    {
        foreach (['app/Services/SimulacaoManual.php', 'app/Http/Controllers/Api/V1/SimulacaoController.php'] as $arquivo) {
            $codigo = file_get_contents(base_path($arquivo));
            $this->assertDoesNotMatchRegularExpression('/table\(\s*[\'"](leituras|alertas)(\s+as\s+\w+)?[\'"]\s*\)\s*->\s*(insert|insertGetId|insertOrIgnore|insertOrIgnoreReturning|upsert|update|delete|truncate)/i', $codigo, $arquivo);
            $this->assertDoesNotMatchRegularExpression('/DB::(insert|update|delete|statement)\s*\(/i', $codigo, $arquivo);
            $this->assertDoesNotMatchRegularExpression('/(Leitura|Alerta)::(create|insert|upsert|forceCreate)/', $codigo, $arquivo);
        }
    }

    public function test_duplicada_do_servico_vira_409_e_nao_finge_sucesso(): void
    {
        Log::spy();
        $this->mock(TelemetriaService::class, fn ($m) => $m->shouldReceive('processar')->once()->andReturn([
            'recebido_em' => CarbonImmutable::now(), 'resumo' => [], 'resultados' => [['indice' => 0, 'boot_count' => SimulacaoManual::BOOT_COUNT, 'sequencia' => 0, 'status' => 'duplicada']],
        ]));

        $this->assertErroApiSemDetalhes($this->enviar($this->nova, ['ocupacao_pct' => 50]), 409, 'colisao_de_idempotencia');

        Log::shouldHaveReceived('error')->once();
    }

    public function test_rejeicao_do_servico_vira_erro_e_erro_de_persistencia_vira_500(): void
    {
        $respostas = [
            ['codigo' => 'validacao_falhou', 'mensagem' => 'inválida', 'detalhes' => (object) ['distancia_mm' => ['x']]],
            ['codigo' => 'erro_persistencia', 'mensagem' => 'não gravou', 'detalhes' => (object) []],
        ];
        $this->mock(TelemetriaService::class, fn ($m) => $m->shouldReceive('processar')->twice()->andReturnUsing(function () use (&$respostas) {
            return [
            'recebido_em' => CarbonImmutable::now(), 'resumo' => [],
            'resultados' => [['indice' => 0, 'boot_count' => 1, 'sequencia' => 0, 'status' => 'rejeitada', 'erro' => array_shift($respostas)]],
            ];
        }));

        $this->assertErroApi($this->enviar($this->nova, ['ocupacao_pct' => 50]), 422, 'validacao_falhou');
        $this->assertErroApiSemDetalhes($this->enviar($this->nova, ['ocupacao_pct' => 50]), 500, 'erro_persistencia');
    }

    /** Dispositivos continuam usando POST /telemetria com token, sem mudança. */
    public function test_a_telemetria_de_dispositivo_continua_funcionando_e_registra_contato(): void
    {
        $segredo = 'segredoDeTesteFicticio_0123456789abcdefghij';
        $dispositivo = $this->novoDispositivo($this->orgA, 'ESP-REAL', 'real');
        $dispositivo->forceFill(['token_hash' => Hash::make($segredo)])->save();
        $lixeira = $this->novaLixeira($this->orgA, 'REN-050');
        $this->instalar($dispositivo, $lixeira);

        $resposta = $this->outroNavegador()->withHeaders(['Authorization' => "Bearer {$dispositivo->id}.{$segredo}", 'Accept' => 'application/json'])
            ->postJson('/api/v1/telemetria', ['leituras' => [[
                'boot_count' => 1, 'sequencia' => 0, 'medido_em' => CarbonImmutable::now('UTC')->subMinute()->format('Y-m-d\TH:i:s\Z'), 'distancia_mm' => 140, 'rssi' => -67,
            ]]]);

        $resposta->assertOk()->assertJsonPath('resumo.aceitas', 1);
        $this->assertNotNull(Dispositivo::whereKey($dispositivo->id)->value('ultimo_contato_em'));
    }
}
