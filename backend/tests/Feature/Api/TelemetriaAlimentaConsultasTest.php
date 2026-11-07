<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * Ponta a ponta (Etapa 19): o dispositivo envia telemetria pela API REAL, autenticado pelo token
 * dele, e o dashboard enxerga o resultado pelas consultas do usuário. É o marco do projeto
 * (CLAUDE.md §2): mudar o conteúdo da lixeira e ver a mudança no dashboard.
 *
 * Também prova que as duas autenticações continuam independentes: o token do ESP32 funciona só em
 * /telemetria e a sessão do usuário só nas consultas. O TelemetriaService e o AlertaService não
 * foram alterados; os testes deles (TelemetriaServiceTest, AlertaServiceTest) seguem como estavam.
 *
 * Relógio congelado em PreparaTelemetria::AGORA (2026-10-10T14:31:00Z).
 */
class TelemetriaAlimentaConsultasTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use PreparaTelemetria;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
        $this->prepararTelemetria();
    }

    private function enviarTelemetria(array $leituras): TestResponse
    {
        return $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => $leituras]));
    }

    private function lixeiraNoDashboard(): array
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeira->id}")->assertOk()->json('lixeira');
    }

    public function test_o_que_o_dispositivo_envia_aparece_no_dashboard(): void
    {
        $this->assertNull($this->lixeiraNoDashboard()['ultima_leitura']);

        // 140 mm numa lixeira de 260 mm com zona morta de 20 mm = 50 %.
        $this->enviarTelemetria([$this->leitura()])->assertOk()->assertJsonPath('resumo.aceitas', 1);

        $lixeira = $this->lixeiraNoDashboard();
        $this->assertSame('2026-10-10T14:30:00.000Z', $lixeira['ultima_leitura']['medido_em']);
        $this->assertSame(50, $lixeira['ultima_leitura']['derivado']['ocupacao_pct']);
        $this->assertSame(140, $lixeira['ultima_leitura']['bruto']['distancia_mm']);
        $this->assertSame('TESTE-001', $lixeira['ultima_leitura']['dispositivo']['codigo']);
        $this->assertSame('real', $lixeira['origem']);
        // O contato do dispositivo foi registrado pelo relógio do servidor.
        $this->assertNotNull($lixeira['instalacao_ativa']['dispositivo']['ultimo_contato_em']);
    }

    public function test_conteudo_da_lixeira_mudando_muda_a_ultima_leitura_no_dashboard(): void
    {
        $this->enviarTelemetria([$this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:15:00Z', 'distancia_mm' => 140])])->assertOk();
        $this->assertSame(50, $this->lixeiraNoDashboard()['ultima_leitura']['derivado']['ocupacao_pct']);

        // Alguém joga lixo: a distância cai de 140 para 80 mm (75 %).
        $this->enviarTelemetria([$this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:30:00Z', 'distancia_mm' => 80])])->assertOk();

        $this->assertSame(75, $this->lixeiraNoDashboard()['ultima_leitura']['derivado']['ocupacao_pct']);
    }

    /** A leitura retroativa passa pela ingestão real (regra c) e mesmo assim não vira a "última". */
    public function test_leitura_retroativa_enviada_pela_api_nao_vira_a_ultima_no_dashboard(): void
    {
        $this->enviarTelemetria([$this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z', 'distancia_mm' => 140])])->assertOk();
        // Fila descarregada depois de uma queda: medida há 3 horas, 92 %, gravada agora (id maior).
        $this->enviarTelemetria([$this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T11:30:00Z', 'distancia_mm' => 40])])
            ->assertOk()->assertJsonPath('resumo.aceitas', 1);

        $this->assertSame(50, $this->lixeiraNoDashboard()['ultima_leitura']['derivado']['ocupacao_pct']);

        $this->app['auth']->forgetGuards();
        $historico = $this->actingAs($this->adminA, 'web')
            ->getJson("/api/v1/lixeiras/{$this->lixeira->id}/leituras?de=2026-10-10T00:00:00Z&ate=2026-10-11T00:00:00Z")
            ->assertOk();
        $this->assertSame([50, 92], $historico->json('leituras.*.derivado.ocupacao_pct'));
        $this->assertSame(['2026-10-10T14:30:00.000Z', '2026-10-10T11:30:00.000Z'], $historico->json('leituras.*.medido_em'));
    }

    // ---- as duas autenticações continuam independentes ----------------------------------------------------

    public function test_o_token_do_dispositivo_nao_abre_as_consultas_do_usuario(): void
    {
        foreach (["/api/v1/lixeiras", "/api/v1/lixeiras/{$this->lixeira->id}", "/api/v1/lixeiras/{$this->lixeira->id}/leituras", '/api/v1/alertas'] as $caminho) {
            $resposta = $this->call('GET', $caminho, [], [], [], [
                'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
                'HTTP_ACCEPT' => 'application/json',
            ]);

            $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');
        }
    }

    public function test_a_sessao_do_usuario_nao_abre_a_telemetria(): void
    {
        $this->app['auth']->forgetGuards();

        $resposta = $this->actingAs($this->adminA, 'web')->postJson('/api/v1/telemetria', ['leituras' => [$this->leitura()]]);

        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');
    }
}
