<?php

namespace Tests\Feature\Api;

use App\Models\Dispositivo;
use App\Models\Usuario;
use App\Services\ConsultaLixeiras;
use App\Services\TelemetriaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * Campo `lixeira.ocupacao_pct` da resposta de POST /api/v1/telemetria (contrato-telemetria §5.6.1).
 *
 * É para a OLED do ESP32: o firmware NÃO calcula ocupação, só mostra o que o Laravel devolve, e o valor é o
 * MESMO do dashboard (`ocupacao_operacional.valor_pct`, ConsultaLixeiras::ocupacaoOperacional). Inteiro 0-100
 * quando confirmada; `null` explícito quando desconhecida agora (o firmware mostra "--%", nunca 0 %); omitido
 * só quando a leitura do banco falha. A distância bruta continua sendo gravada como veio.
 *
 * Geometria da lixeira de teste: 260/20 mm (140 mm = 50 %).
 */
class TelemetriaOcupacaoLixeiraTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;

    private int $sequencia = -1;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
    }

    private function enviar(array $leituras): TestResponse
    {
        return $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => $leituras]));
    }

    /** Leitura NOVA com a ocupação pedida, medida um minuto depois da anterior (todas antes de AGORA + 5 min). */
    private function leituraComOcupacao(int $ocupacaoPct): array
    {
        $n = ++$this->sequencia;
        $distancia = $this->lixeira->distanciaPara($ocupacaoPct);
        $this->assertSame($ocupacaoPct, $this->lixeira->ocupacaoPara($distancia));

        return $this->leitura([
            'sequencia' => $n,
            'medido_em' => sprintf('2026-10-10T13:%02d:00Z', $n),
            'distancia_mm' => $distancia,
        ]);
    }

    private function coletaEm(string $ocorridaEm): void
    {
        $usuario = Usuario::create([
            'organizacao_id' => $this->organizacao->id,
            'name' => 'Operador de teste',
            'email' => 'operador-ocupacao@teste.invalid',
            'password' => Hash::make('senha-ficticia-de-teste'),
            'papel' => 'operador',
        ]);

        DB::table('coletas')->insert([
            'lixeira_id' => $this->lixeira->id,
            'usuario_id' => $usuario->id,
            'ocorrida_em' => $ocorridaEm,
            'origem' => 'manual',
            'ocupacao_antes' => 90,
            'created_at' => $ocorridaEm,
            'updated_at' => $ocorridaEm,
        ]);
    }

    public function test_devolve_a_ocupacao_calculada_pelo_laravel_como_inteiro(): void
    {
        $resposta = $this->enviar([$this->leituraComOcupacao(59)])->assertOk();

        $this->assertSame(59, $resposta->json('lixeira.ocupacao_pct'));
        $this->assertIsInt($resposta->json('lixeira.ocupacao_pct'));
    }

    public function test_a_ocupacao_acompanha_a_leitura_mais_recente_por_medido_em(): void
    {
        $this->enviar([$this->leituraComOcupacao(40)]);
        $resposta = $this->enviar([$this->leituraComOcupacao(88)]);

        $this->assertSame(88, $resposta->json('lixeira.ocupacao_pct'));
    }

    public function test_leitura_retroativa_nao_muda_a_ocupacao_atual(): void
    {
        // A leitura mais recente por medido_em é a de 80 %; um envio atrasado (medido antes) não a substitui.
        $this->enviar([$this->leituraComOcupacao(10), $this->leituraComOcupacao(80)]);
        $atrasada = $this->leitura(['sequencia' => 90, 'medido_em' => '2026-10-10T12:00:00Z', 'distancia_mm' => $this->lixeira->distanciaPara(20)]);

        $resposta = $this->enviar([$atrasada])->assertOk()->assertJsonPath('resultados.0.status', 'aceita');

        $this->assertSame(80, $resposta->json('lixeira.ocupacao_pct'));
    }

    public function test_e_exatamente_o_valor_do_dashboard(): void
    {
        $resposta = $this->enviar([$this->leituraComOcupacao(73)])->assertOk();

        $ultima = app(ConsultaLixeiras::class)->ultimasLeituras([$this->lixeira->id])->get($this->lixeira->id);
        $coleta = app(ConsultaLixeiras::class)->ultimasColetas([$this->lixeira->id])->get($this->lixeira->id);
        $dashboard = ConsultaLixeiras::ocupacaoOperacional($ultima, $coleta, 'real');

        $this->assertSame($dashboard['valor_pct'], $resposta->json('lixeira.ocupacao_pct'));
    }

    public function test_sem_leitura_valida_a_ocupacao_e_null_explicito_nunca_zero(): void
    {
        $resposta = $this->enviar([$this->leitura(['distancia_mm' => 'x'])])->assertOk();

        $resposta->assertJsonPath('resumo.rejeitadas', 1);
        $this->assertArrayHasKey('ocupacao_pct', $resposta->json('lixeira'));
        $this->assertNull($resposta->json('lixeira.ocupacao_pct'));
        $this->assertArrayNotHasKey('estado', $resposta->json('lixeira'));
    }

    public function test_coleta_posterior_em_lixeira_real_deixa_a_ocupacao_desconhecida(): void
    {
        $this->enviar([$this->leituraComOcupacao(95)]);
        $this->coletaEm('2026-10-10T14:00:00Z');

        // Duplicada: nada novo foi medido, a coleta é posterior à última medição → "aguardando confirmação".
        $reenvio = $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T13:00:00Z', 'distancia_mm' => $this->lixeira->distanciaPara(95)]);
        $resposta = $this->enviar([$reenvio])->assertOk()->assertJsonPath('resultados.0.status', 'duplicada');

        $this->assertArrayHasKey('ocupacao_pct', $resposta->json('lixeira'));
        $this->assertNull($resposta->json('lixeira.ocupacao_pct'), 'lixeira real: a coleta não vira 0 %, aguarda nova medição do ESP32');
    }

    public function test_nova_leitura_depois_da_coleta_volta_a_ser_a_medicao(): void
    {
        $this->enviar([$this->leituraComOcupacao(95)]);
        $this->coletaEm('2026-10-10T14:00:00Z');

        $depois = $this->leitura(['sequencia' => 50, 'medido_em' => '2026-10-10T14:20:00Z', 'distancia_mm' => $this->lixeira->distanciaPara(7)]);
        $resposta = $this->enviar([$depois])->assertOk();

        $this->assertSame(7, $resposta->json('lixeira.ocupacao_pct'));
    }

    public function test_lixeira_simulada_com_coleta_posterior_fica_em_zero_como_no_dashboard(): void
    {
        $simulado = $this->criarDispositivo('SIM-OCUP', 'simulado');
        $this->instalacao->forceFill(['encerrada_em' => now()])->save();
        $this->instalar($simulado);

        $enviar = fn (array $leituras) => $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$simulado->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => $leituras]));

        $enviar([$this->leituraComOcupacao(95)])->assertOk();
        $this->coletaEm('2026-10-10T14:00:00Z');

        $reenvio = $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T13:00:00Z', 'distancia_mm' => $this->lixeira->distanciaPara(95)]);
        $resposta = $enviar([$reenvio])->assertOk();

        $this->assertSame(0, $resposta->json('lixeira.ocupacao_pct'));
    }

    public function test_o_campo_e_aditivo_e_nao_altera_o_que_o_firmware_ja_usa(): void
    {
        $resposta = $this->enviar([$this->leituraComOcupacao(50)])->assertOk();
        $json = $resposta->json();

        $this->assertSame(['configuracao', 'lixeira', 'recebido_em', 'resultados', 'resumo'], collect(array_keys($json))->sort()->values()->all());
        $this->assertSame(['estado', 'ocupacao_pct'], collect(array_keys($json['lixeira']))->sort()->values()->all());
        $this->assertSame(['intervalo_envio_s' => 900], $json['configuracao']);
    }

    public function test_a_distancia_bruta_continua_gravada_como_veio(): void
    {
        $this->enviar([$this->leitura(['distancia_mm' => 412])])->assertOk();   // além do fundo: ocupação 0, distância intacta

        $linha = DB::table('leituras')->where('instalacao_id', $this->instalacao->id)->first();
        $this->assertSame(412, (int) $linha->distancia_mm);
        $this->assertSame(0, (int) $linha->ocupacao_pct);
    }

    public function test_falha_ao_ler_a_ocupacao_omite_o_campo_sem_derrubar_a_resposta(): void
    {
        $this->app->instance(ConsultaLixeiras::class, new class extends ConsultaLixeiras
        {
            public function ultimasLeituras(array $lixeiraIds): \Illuminate\Support\Collection
            {
                throw new RuntimeException('falha simulada ao ler a ocupação');
            }
        });
        Log::spy();

        $resposta = $this->enviar([$this->leituraComOcupacao(60)])->assertOk();

        $resposta->assertJsonPath('resumo.aceitas', 1);
        $this->assertArrayNotHasKey('ocupacao_pct', $resposta->json('lixeira') ?? []);
        Log::shouldHaveReceived('error')->once()->withArgs(fn (string $mensagem) => str_contains($mensagem, 'ocupação da lixeira'));
    }

    public function test_resposta_de_erro_de_autenticacao_nao_traz_ocupacao(): void
    {
        $resposta = $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.segredoErrado',
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => [$this->leitura()]]));

        $resposta->assertStatus(401);
        $this->assertArrayNotHasKey('lixeira', $resposta->json());
    }

    public function test_o_servico_recebe_a_origem_do_dispositivo_autenticado(): void
    {
        // Contrato do método: dispositivo real → 'real'. (Dispositivo e lixeira vêm do token, nunca do corpo.)
        $this->assertInstanceOf(Dispositivo::class, $this->dispositivo);
        $r = app(TelemetriaService::class)->ocupacaoParaDispositivo($this->lixeira, $this->dispositivo);

        $this->assertTrue($r['lida']);
        $this->assertNull($r['valor'], 'sem nenhuma leitura gravada ainda');
    }
}
