<?php

namespace Tests\Feature\Api;

use App\Models\Dispositivo;
use App\Models\Leitura;
use App\Models\Lixeira;
use App\Services\AlertaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * Campo `lixeira.estado` da resposta de POST /api/v1/telemetria (contrato-telemetria §5.6.1).
 *
 * O firmware acende UM LED por estado e não conhece limiares nem histerese: o estado é o que o Laravel
 * deriva dos alertas abertos DEPOIS de processar o lote. Aqui se prova que o valor é esse (e não outro),
 * que vem da lixeira do próprio dispositivo e que, sem estado confiável, o campo é OMITIDO (nunca "normal").
 *
 * Geometria da lixeira de teste: 260/20 mm, limiares 70/90, histerese 5 (fecha em 65 e 85).
 */
class TelemetriaEstadoLixeiraTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;

    /** Próxima sequência por dispositivo (a chave de idempotência nunca se repete entre envios "novos"). */
    private array $sequencia = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
    }

    private function enviar(array $leituras, ?Dispositivo $dispositivo = null): TestResponse
    {
        $dispositivo ??= $this->dispositivo;

        return $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$dispositivo->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => $leituras]));
    }

    /**
     * Uma leitura NOVA com a ocupação pedida (distância pela inversa da fórmula do próprio backend),
     * um minuto depois da anterior do mesmo dispositivo.
     */
    private function leituraComOcupacao(int $ocupacaoPct, ?Dispositivo $dispositivo = null, ?Lixeira $lixeira = null): array
    {
        $dispositivo ??= $this->dispositivo;
        $lixeira ??= $this->lixeira;
        $n = $this->sequencia[$dispositivo->id] = ($this->sequencia[$dispositivo->id] ?? -1) + 1;
        $distancia = $lixeira->distanciaPara($ocupacaoPct);

        // Confere que a distância escolhida realmente CAI nesse percentual (o limite testado é o do backend).
        $this->assertSame($ocupacaoPct, $lixeira->ocupacaoPara($distancia), "distância {$distancia} mm não dá {$ocupacaoPct} %");

        return $this->leitura([
            'sequencia' => $n,
            'medido_em' => sprintf('2026-10-10T13:%02d:00Z', $n),
            'distancia_mm' => $distancia,
        ]);
    }

    private function estadoDe(TestResponse $resposta): mixed
    {
        return $resposta->assertOk()->json('lixeira.estado');
    }

    // ---------------------------------------------------------------- limites 69 / 70 / 89 / 90

    /** Partindo de lixeira SEM alerta aberto: o que cada leitura isolada resulta (limites de abertura). */
    public static function limitesDeAbertura(): array
    {
        return [
            '69 % fica normal' => [69, 'normal'],
            '70 % abre atenção' => [70, 'atencao'],
            '89 % só atenção' => [89, 'atencao'],
            '90 % abre crítico' => [90, 'critico'],
        ];
    }

    #[DataProvider('limitesDeAbertura')]
    public function test_limites_de_abertura_a_partir_do_normal(int $ocupacao, string $esperado): void
    {
        $resposta = $this->enviar([$this->leituraComOcupacao($ocupacao)]);

        $this->assertSame($esperado, $this->estadoDe($resposta));
    }

    // ---------------------------------------------------------------- histerese

    public function test_subindo_o_estado_acompanha_os_alertas_abertos(): void
    {
        $this->assertSame('normal', $this->estadoDe($this->enviar([$this->leituraComOcupacao(40)])));
        $this->assertSame('normal', $this->estadoDe($this->enviar([$this->leituraComOcupacao(69)])));
        $this->assertSame('atencao', $this->estadoDe($this->enviar([$this->leituraComOcupacao(70)])));
        $this->assertSame('atencao', $this->estadoDe($this->enviar([$this->leituraComOcupacao(89)])));
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(90)])));
    }

    public function test_descendo_a_histerese_segura_o_estado_ate_o_limite_de_fechamento(): void
    {
        $this->estadoDe($this->enviar([$this->leituraComOcupacao(95)]));

        // Crítico fecha só abaixo de 85 %; atenção, só abaixo de 65 %.
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(89)])), '89 % depois de crítico');
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(85)])), '85 % ainda não fecha');
        $this->assertSame('atencao', $this->estadoDe($this->enviar([$this->leituraComOcupacao(84)])), '84 % fecha o crítico');
        $this->assertSame('atencao', $this->estadoDe($this->enviar([$this->leituraComOcupacao(69)])), '69 % depois de atenção NÃO volta a normal');
        $this->assertSame('atencao', $this->estadoDe($this->enviar([$this->leituraComOcupacao(65)])), '65 % ainda não fecha');
        $this->assertSame('normal', $this->estadoDe($this->enviar([$this->leituraComOcupacao(64)])), '64 % fecha a atenção');
    }

    public function test_salto_de_normal_direto_para_critico_e_de_volta_a_normal(): void
    {
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(95)])));
        $this->assertSame('normal', $this->estadoDe($this->enviar([$this->leituraComOcupacao(3)])));
    }

    public function test_leitura_retroativa_nao_muda_o_estado(): void
    {
        // 95 % às 13:00, depois uma leitura MAIS ANTIGA (12:00) com 10 %: está atrás da fronteira temporal,
        // fica no histórico e não fecha o alerta. O estado devolvido continua o dos alertas, não o da leitura.
        $this->estadoDe($this->enviar([$this->leituraComOcupacao(95)]));

        $retroativa = $this->leitura([
            'sequencia' => 500,
            'medido_em' => '2026-10-10T12:00:00Z',
            'distancia_mm' => $this->lixeira->distanciaPara(10),
        ]);
        $resposta = $this->enviar([$retroativa]);

        $resposta->assertOk()->assertJsonPath('resultados.0.status', 'aceita');
        $this->assertSame('critico', $resposta->json('lixeira.estado'));
    }

    // ---------------------------------------------------------------- duplicidade e rejeição

    public function test_lote_so_com_duplicada_reenvia_o_estado_atual(): void
    {
        $leitura = $this->leituraComOcupacao(95);
        $this->assertSame('critico', $this->estadoDe($this->enviar([$leitura])));

        // Resposta perdida: o ESP32 reenvia o mesmo lote. A leitura existe, o estado vale.
        $resposta = $this->enviar([$leitura]);

        $resposta->assertOk()->assertJsonPath('resultados.0.status', 'duplicada');
        $this->assertSame('critico', $resposta->json('lixeira.estado'));
        $this->assertSame(1, Leitura::count());
    }

    public function test_duplicada_nao_reavalia_nem_muda_o_estado(): void
    {
        $this->estadoDe($this->enviar([$this->leituraComOcupacao(95)]));
        $this->estadoDe($this->enviar([$this->leituraComOcupacao(3)]));   // fecha tudo → normal

        // Reenvio da leitura de 95 %: duplicada, não reabre nada.
        $reenvio = $this->leitura([
            'sequencia' => 0,
            'medido_em' => '2026-10-10T13:00:00Z',
            'distancia_mm' => $this->lixeira->distanciaPara(95),
        ]);
        $resposta = $this->enviar([$reenvio]);

        $resposta->assertJsonPath('resultados.0.status', 'duplicada');
        $this->assertSame('normal', $resposta->json('lixeira.estado'));
    }

    public function test_lote_so_com_rejeitadas_nao_afirma_estado(): void
    {
        $this->estadoDe($this->enviar([$this->leituraComOcupacao(95)]));   // há um alerta crítico aberto

        $invalida = $this->leitura(['sequencia' => 900, 'distancia_mm' => '412']);   // string: rejeitada
        $resposta = $this->enviar([$invalida]);

        $resposta->assertOk()->assertJsonPath('resultados.0.status', 'rejeitada');
        $this->assertArrayNotHasKey('estado', $resposta->json('lixeira') ?? [], 'sem estado confiável o campo é omitido; a ocupação é independente');
    }

    public function test_lixeira_sem_nenhuma_leitura_valida_nunca_recebe_normal(): void
    {
        // Sem leitura nenhuma, "não há alerta" também resultaria em "normal" por derivação (§12.1): o campo
        // tem de ser omitido, para o LED verde não acender sem nenhuma medição por trás.
        $resposta = $this->enviar([$this->leitura(['distancia_mm' => 'x'])]);

        $resposta->assertOk()->assertJsonPath('resumo.rejeitadas', 1);
        $this->assertArrayNotHasKey('estado', $resposta->json('lixeira') ?? [], 'sem estado confiável o campo é omitido; a ocupação é independente');
        $this->assertSame(0, Leitura::count());
    }

    public function test_lote_misto_com_uma_aceita_traz_o_estado(): void
    {
        $resposta = $this->enviar([
            $this->leitura(['sequencia' => 800, 'distancia_mm' => 'x']),
            $this->leituraComOcupacao(75),
        ]);

        $resposta->assertOk()->assertJsonPath('resumo.aceitas', 1)->assertJsonPath('resumo.rejeitadas', 1);
        $this->assertSame('atencao', $resposta->json('lixeira.estado'));
    }

    // ---------------------------------------------------------------- dispositivo e lixeira corretos

    public function test_cada_dispositivo_recebe_o_estado_da_propria_lixeira(): void
    {
        $outra = Lixeira::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'REN-777',
            'descricao' => 'Outra lixeira',
            'latitude' => '-22.123456',
            'longitude' => '-47.654321',
            'altura_util_mm' => 260,
            'zona_morta_mm' => 20,
            'volume_util_l' => '10.00',
        ]);
        $dispositivoB = $this->criarDispositivo('TESTE-002');
        $this->instalar($dispositivoB, [], $outra);

        // A (REN-001) fica crítica; B (REN-777) continua normal.
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(95)])));
        $respostaB = $this->enviar([$this->leituraComOcupacao(20, $dispositivoB, $outra)], $dispositivoB);

        $this->assertSame('normal', $this->estadoDe($respostaB));
        // E o contrário: depois de B, A continua vendo o próprio estado.
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(92)])));
    }

    public function test_o_limiar_usado_e_o_da_lixeira_do_dispositivo_nao_um_padrao(): void
    {
        // Limiares da lixeira mudam (60/80, histerese 5): 62 % já é atenção. O firmware não sabe disso.
        $this->lixeira->forceFill(['limiar_atencao' => 60, 'limiar_critico' => 80])->save();

        $this->assertSame('atencao', $this->estadoDe($this->enviar([$this->leituraComOcupacao(62)])));
        $this->assertSame('critico', $this->estadoDe($this->enviar([$this->leituraComOcupacao(80)])));
    }

    // ---------------------------------------------------------------- aditivo e formato

    public function test_o_campo_e_aditivo_e_so_traz_um_dos_tres_valores(): void
    {
        $resposta = $this->enviar([$this->leituraComOcupacao(50)]);

        $json = $resposta->json();
        $this->assertSame(['configuracao', 'lixeira', 'recebido_em', 'resultados', 'resumo'], collect(array_keys($json))->sort()->values()->all());
        $this->assertSame(['estado', 'ocupacao_pct'], collect(array_keys($json['lixeira']))->sort()->values()->all(), 'só estado e ocupação: nada de limiares ou código');
        $this->assertSame(50, $json['lixeira']['ocupacao_pct']);
        $this->assertContains($json['lixeira']['estado'], ['normal', 'atencao', 'critico']);
        // Os campos que o firmware já usa continuam como estavam.
        $this->assertSame(['intervalo_envio_s' => 900], $json['configuracao']);
        $this->assertSame('aceita', $json['resultados'][0]['status']);
    }

    // ---------------------------------------------------------------- falhas

    public function test_falha_na_avaliacao_dos_alertas_omite_o_estado_e_o_lote_continua_200(): void
    {
        $this->app->instance(AlertaService::class, new class extends AlertaService
        {
            public function avaliar(Lixeira $lixeira, array $aceitas): void
            {
                throw new RuntimeException('falha simulada no AlertaService');
            }
        });
        Log::spy();

        $resposta = $this->enviar([$this->leituraComOcupacao(95)]);

        // Leitura gravada, 200 normal, e NENHUM estado: o que seria lido é o anterior à leitura.
        $resposta->assertOk()->assertJsonPath('resultados.0.status', 'aceita');
        $this->assertArrayNotHasKey('estado', $resposta->json('lixeira') ?? [], 'sem estado confiável o campo é omitido; a ocupação é independente');
        $this->assertSame(1, Leitura::count());
    }

    public function test_falha_ao_ler_o_estado_omite_o_campo_sem_derrubar_a_resposta(): void
    {
        $this->app->instance(AlertaService::class, new class extends AlertaService
        {
            public function situacao(Lixeira $lixeira): array
            {
                throw new RuntimeException('falha simulada ao ler o estado');
            }
        });
        Log::spy();

        $resposta = $this->enviar([$this->leituraComOcupacao(95)]);

        $resposta->assertOk()->assertJsonPath('resumo.aceitas', 1);
        $this->assertArrayNotHasKey('estado', $resposta->json('lixeira') ?? [], 'sem estado confiável o campo é omitido; a ocupação é independente');
        Log::shouldHaveReceived('error')->once()->withArgs(fn (string $mensagem) => str_contains($mensagem, 'estado da lixeira'));
    }

    public function test_resposta_de_erro_de_autenticacao_nao_traz_estado(): void
    {
        $resposta = $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.segredoErrado',
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => [$this->leitura()]]));

        $resposta->assertStatus(401);
        $this->assertArrayNotHasKey('lixeira', $resposta->json());
    }
}
