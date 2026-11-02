<?php

namespace Tests\Feature\Auth;

use App\Models\Leitura;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * A autenticação de usuário (Etapa 18) não pode afetar o ESP32. Os dois fluxos são separados
 * (CLAUDE.md §9): o grupo de rotas de dispositivo não passa por sessão, cookie nem CSRF, e uma
 * credencial de um fluxo não vale no outro.
 */
class RegressaoDispositivoTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use PreparaTelemetria;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararTelemetria();
        $this->prepararDuasOrganizacoes();
    }

    private function enviarTelemetria(array $cabecalhos = []): TestResponse
    {
        return $this->withHeaders($cabecalhos + [
            'Authorization' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
        ])->postJson('/api/v1/telemetria', ['leituras' => [$this->leitura()]]);
    }

    private function assertSemCookies(TestResponse $resposta): void
    {
        $this->assertSame([], $resposta->headers->getCookies(), 'A rota de dispositivo não pode criar sessão nem cookie.');
    }

    public function test_telemetria_continua_funcionando_e_nao_cria_sessao(): void
    {
        $resposta = $this->enviarTelemetria();

        $resposta->assertOk()->assertJsonPath('resultados.0.status', 'aceita');
        $this->assertSemCookies($resposta);
        $this->assertSame(1, Leitura::where('instalacao_id', $this->instalacao->id)->count());
    }

    /**
     * Mesmo com Origin do frontend (que liga sessão e CSRF nas rotas de USUÁRIO), o POST de
     * telemetria não passa por CSRF: o stateful do Sanctum não está no grupo de dispositivo.
     * Com statefulApi() no grupo "api" inteiro, este pedido daria 419 fora do PHPUnit.
     */
    public function test_telemetria_com_origin_do_frontend_nao_passa_por_sessao(): void
    {
        $resposta = $this->enviarTelemetria(['Origin' => self::ORIGEM_SPA, 'Referer' => self::ORIGEM_SPA.'/']);

        $resposta->assertOk()->assertJsonPath('resultados.0.status', 'aceita');
        $this->assertSemCookies($resposta);
    }

    public function test_sessao_de_usuario_nao_autentica_rota_de_dispositivo(): void
    {
        $telemetria = $this->actingAs($this->superadmin, 'web')->postJson('/api/v1/telemetria', ['leituras' => [$this->leitura()]]);
        $this->assertErroApiSemDetalhes($telemetria, 401, 'nao_autenticado');
        // A mensagem é a do DISPOSITIVO: o 401 veio do AutenticarDispositivo, não do Sanctum.
        $this->assertSame('Token ausente ou inválido.', $telemetria->json('erro.mensagem'));

        $diagnostico = $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/dispositivo');
        $this->assertErroApiSemDetalhes($diagnostico, 401, 'nao_autenticado');

        $this->assertSame(0, Leitura::count());
    }

    public function test_diagnostico_do_dispositivo_continua_funcionando(): void
    {
        $this->withHeader('Authorization', 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO)
            ->getJson('/api/v1/dispositivo')
            ->assertOk()
            ->assertJsonPath('dispositivo.codigo', 'TESTE-001');
    }
}
