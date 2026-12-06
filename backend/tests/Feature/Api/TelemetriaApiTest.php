<?php

namespace Tests\Feature\Api;

use App\Http\Middleware\ExigirCorpoJson;
use App\Models\Dispositivo;
use App\Models\Leitura;
use App\Models\Lixeira;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * POST /api/v1/telemetria pela rota: formato da resposta, códigos HTTP do contrato
 * (§4.2, §4.4, §5.5) e ordem dos middlewares. As regras de negócio em detalhe ficam no
 * TelemetriaServiceTest, que chama o Service sem HTTP.
 */
class TelemetriaApiTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
    }

    /**
     * Envia o corpo CRU (string), para testar JSON malformado e tamanho exato.
     * Um array é convertido com json_encode. Content-Type null = sem o cabeçalho.
     */
    private function enviar(
        array|string $corpo,
        ?string $contentType = 'application/json',
        ?Dispositivo $dispositivo = null,
        ?string $segredo = null,
    ): TestResponse {
        $servidor = [
            'HTTP_AUTHORIZATION' => 'Bearer '.($dispositivo ?? $this->dispositivo)->id.'.'.($segredo ?? self::SEGREDO),
            'HTTP_ACCEPT' => 'application/json',
        ];

        if ($contentType !== null) {
            $servidor['CONTENT_TYPE'] = $contentType;
        }

        return $this->call('POST', '/api/v1/telemetria', [], [], [], $servidor, is_string($corpo) ? $corpo : json_encode($corpo));
    }

    // ---------------------------------------------------------------- sucesso

    public function test_lote_com_uma_leitura_responde_200_com_a_estrutura_completa(): void
    {
        $response = $this->enviar(['leituras' => [$this->leitura()]]);

        $response->assertOk()->assertExactJson([
            'resumo' => ['recebidas' => 1, 'aceitas' => 1, 'duplicadas' => 0, 'rejeitadas' => 0],
            'resultados' => [
                ['indice' => 0, 'boot_count' => 1, 'sequencia' => 0, 'status' => 'aceita'],
            ],
            'configuracao' => ['intervalo_envio_s' => 900],
            // Campo aditivo (§5.6.1): 140 mm = 50 % → nenhum alerta aberto. Detalhes em TelemetriaEstadoLixeiraTest.
            'lixeira' => ['estado' => 'normal', 'ocupacao_pct' => 50],
            'recebido_em' => self::AGORA,
        ]);
        $this->assertSame(1, Leitura::where('instalacao_id', $this->instalacao->id)->count());
    }

    public function test_lote_com_varias_leituras(): void
    {
        $leituras = array_map(fn (int $i) => $this->leitura([
            'sequencia' => $i,
            'medido_em' => sprintf('2026-10-10T14:%02d:00Z', $i),
        ]), range(0, 9));

        $response = $this->enviar(['firmware' => '0.3.1', 'leituras' => $leituras]);

        $response->assertOk()->assertJsonPath('resumo', ['recebidas' => 10, 'aceitas' => 10, 'duplicadas' => 0, 'rejeitadas' => 0]);
        $this->assertSame(10, Leitura::count());
    }

    public function test_lote_parcialmente_invalido_grava_os_validos_e_rejeita_o_invalido(): void
    {
        $response = $this->enviar(['leituras' => [
            $this->leitura(['sequencia' => 0]),
            $this->leitura(['sequencia' => 1, 'distancia_mm' => '412']),
            $this->leitura(['sequencia' => 2]),
        ]]);

        $response->assertOk()
            ->assertJsonPath('resumo', ['recebidas' => 3, 'aceitas' => 2, 'duplicadas' => 0, 'rejeitadas' => 1])
            ->assertJsonPath('resultados.1.status', 'rejeitada')
            ->assertJsonPath('resultados.1.erro.codigo', 'validacao_falhou')
            ->assertJsonPath('resultados.1.erro.detalhes.distancia_mm.0', 'O campo distancia_mm deve ser um número inteiro.');
        $this->assertSame([0, 2], Leitura::orderBy('sequencia')->pluck('sequencia')->all());
        // Item aceito não traz "erro"; o rejeitado traz o formato do §4.1.
        $this->assertArrayNotHasKey('erro', $response->json('resultados.0'));
        $this->assertSame(['codigo', 'mensagem', 'detalhes'], array_keys($response->json('resultados.1.erro')));
    }

    public function test_leitura_duplicada_responde_200_com_status_duplicada(): void
    {
        $this->enviar(['leituras' => [$this->leitura()]])->assertOk();

        $this->enviar(['leituras' => [$this->leitura()]])
            ->assertOk()
            ->assertJsonPath('resultados.0.status', 'duplicada')
            ->assertJsonPath('resumo.duplicadas', 1);
        $this->assertSame(1, Leitura::count());
    }

    public function test_resultados_seguem_a_ordem_do_envio(): void
    {
        // Processados por medido_em (1, 2, 0), respondidos na ordem do envio (0, 1, 2).
        $response = $this->enviar(['leituras' => [
            $this->leitura(['sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z']),
            $this->leitura(['sequencia' => 1, 'medido_em' => '2026-10-10T14:10:00Z', 'rssi' => 5]),
            $this->leitura(['sequencia' => 2, 'medido_em' => '2026-10-10T14:20:00Z']),
        ]]);

        $this->assertSame(
            [[0, 0, 'aceita'], [1, 1, 'rejeitada'], [2, 2, 'aceita']],
            array_map(fn ($r) => [$r['indice'], $r['sequencia'], $r['status']], $response->json('resultados'))
        );
    }

    public function test_ocupacao_e_peso_enviados_pelo_dispositivo_sao_ignorados(): void
    {
        $this->enviar(['leituras' => [$this->leitura(['ocupacao_pct' => 99, 'peso_kg' => 5.5, 'campo_novo' => 'x'])]])
            ->assertOk()
            ->assertJsonPath('resultados.0.status', 'aceita');

        $leitura = Leitura::sole();
        $this->assertSame(50, $leitura->ocupacao_pct);
        $this->assertNull($leitura->peso_kg);
    }

    public function test_content_type_com_charset_e_aceito(): void
    {
        $this->enviar(['leituras' => [$this->leitura()]], 'application/json; charset=utf-8')->assertOk();
    }

    // ---------------------------------------------------------------- 422 do envelope

    public static function envelopesInvalidos(): array
    {
        $item = ['boot_count' => 1, 'sequencia' => 0, 'medido_em' => '2026-10-10T14:30:00Z', 'distancia_mm' => 140, 'rssi' => -67];

        return [
            'leituras ausente' => [['firmware' => '0.3.1'], 'leituras'],
            'lote vazio' => [['leituras' => []], 'leituras'],
            'mais de 50 itens' => [['leituras' => array_fill(0, 51, $item)], 'leituras'],
            'leituras é objeto' => [['leituras' => ['a' => $item]], 'leituras'],
            'leituras é texto' => [['leituras' => 'x'], 'leituras'],
            'corpo é uma lista JSON' => [[$item], 'leituras'],
            'firmware numérico' => [['firmware' => 3, 'leituras' => [$item]], 'firmware'],
            'firmware com 33 caracteres' => [['firmware' => str_repeat('a', 33), 'leituras' => [$item]], 'firmware'],
            'uptime_envio_ms como texto' => [['uptime_envio_ms' => '600000', 'leituras' => [$item]], 'uptime_envio_ms'],
            'uptime_envio_ms negativo' => [['uptime_envio_ms' => -1, 'leituras' => [$item]], 'uptime_envio_ms'],
        ];
    }

    #[DataProvider('envelopesInvalidos')]
    public function test_envelope_invalido_responde_422_e_nao_grava_nada(array $corpo, string $campo): void
    {
        $corpoErro = $this->assertErroApi($this->enviar($corpo), 422, 'validacao_falhou');

        $this->assertSame([$campo], array_keys(get_object_vars($corpoErro->erro->detalhes)));
        $this->assertSame(0, Leitura::count());
        $this->assertSame('teste', $this->dispositivo->fresh()->firmware);
    }

    public function test_exatamente_50_itens_e_aceito(): void
    {
        $leituras = array_map(fn (int $i) => $this->leitura(['sequencia' => $i]), range(0, 49));

        $this->enviar(['leituras' => $leituras])->assertOk()->assertJsonPath('resumo.aceitas', 50);
    }

    // ---------------------------------------------------------------- 400, 413, 415

    public static function corposInvalidos(): array
    {
        return [
            'vazio' => [''],
            'só espaços' => ['   '],
            'JSON quebrado' => ['{"leituras":[{'],
            'texto qualquer' => ['leituras'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_vazio_ou_json_malformado_responde_400(string $corpo): void
    {
        $this->assertErroApiSemDetalhes($this->enviar($corpo), 400, 'json_invalido');
    }

    public static function contentTypesInvalidos(): array
    {
        return [
            'ausente' => [null],
            'text/plain' => ['text/plain'],
            'form' => ['application/x-www-form-urlencoded'],
            'variante +json' => ['application/vnd.renvia+json'],
        ];
    }

    #[DataProvider('contentTypesInvalidos')]
    public function test_content_type_diferente_de_application_json_responde_415(?string $contentType): void
    {
        $response = $this->enviar(['leituras' => [$this->leitura()]], $contentType);

        $this->assertErroApiSemDetalhes($response, 415, 'tipo_nao_suportado');
        $this->assertSame(0, Leitura::count());
    }

    /** Corpo JSON válido com exatamente $bytes bytes (um campo desconhecido serve de enchimento). */
    private function corpoComTamanho(int $bytes): string
    {
        $base = json_encode(['leituras' => [$this->leitura()], 'enchimento' => '']);

        return json_encode(['leituras' => [$this->leitura()], 'enchimento' => str_repeat('a', $bytes - strlen($base))]);
    }

    public function test_corpo_acima_de_16_kb_responde_413_e_16_kb_exatos_sao_aceitos(): void
    {
        $limite = $this->corpoComTamanho(ExigirCorpoJson::TAMANHO_MAXIMO_BYTES);
        $acima = $this->corpoComTamanho(ExigirCorpoJson::TAMANHO_MAXIMO_BYTES + 1);
        $this->assertSame(16384, strlen($limite));

        $this->assertErroApiSemDetalhes($this->enviar($acima), 413, 'corpo_grande_demais');
        $this->enviar($limite)->assertOk();
    }

    public function test_autenticacao_vem_antes_da_checagem_do_corpo(): void
    {
        $outroSegredo = 'outroSegredoFicticioXYZ-0123456789abcdefghi';

        $this->assertErroApiSemDetalhes($this->enviar('{', 'text/plain', segredo: $outroSegredo), 401, 'nao_autenticado');
    }

    public function test_corpo_invalido_de_dispositivo_autenticado_ainda_registra_contato(): void
    {
        $this->assertNull($this->dispositivo->fresh()->ultimo_contato_em);

        $this->enviar('{')->assertStatus(400);

        $this->assertNotNull($this->dispositivo->fresh()->ultimo_contato_em);
    }

    // ---------------------------------------------------------------- 429

    public function test_decima_primeira_requisicao_no_minuto_responde_429_com_retry_after(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->enviar(['leituras' => [$this->leitura(['sequencia' => $i])]])->assertOk();
        }

        $response = $this->enviar(['leituras' => [$this->leitura(['sequencia' => 10])]]);

        $this->assertErroApiSemDetalhes($response, 429, 'limite_excedido');
        $retryAfter = $response->headers->get('Retry-After');
        $this->assertMatchesRegularExpression('/^\d+$/', (string) $retryAfter);
        $this->assertGreaterThan(0, (int) $retryAfter);
        $this->assertLessThanOrEqual(60, (int) $retryAfter);
        $this->assertSame(10, Leitura::count());
    }

    public function test_limite_e_por_dispositivo(): void
    {
        for ($i = 0; $i < 11; $i++) {
            $this->enviar(['leituras' => [$this->leitura(['sequencia' => $i])]]);
        }

        $outro = $this->criarDispositivo('TESTE-002');
        $this->instalar($outro, lixeira: Lixeira::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'REN-002',
            'descricao' => 'Segunda lixeira de teste',
            'latitude' => 0,
            'longitude' => 0,
            'altura_util_mm' => 260,
            'volume_util_l' => 50,
        ]));

        $this->enviar(['leituras' => [$this->leitura()]], dispositivo: $outro)->assertOk();
    }

    /** Regressão: o Laravel reordenava o throttle para antes da autenticação (bootstrap/app.php). */
    public function test_throttle_roda_depois_da_autenticacao(): void
    {
        $outroSegredo = 'outroSegredoFicticioXYZ-0123456789abcdefghi';

        for ($i = 0; $i < 12; $i++) {
            $this->assertErroApiSemDetalhes(
                $this->enviar(['leituras' => [$this->leitura()]], segredo: $outroSegredo), 401, 'nao_autenticado'
            );
        }

        // As falhas de autenticação não consumiram o balde do dispositivo.
        $this->enviar(['leituras' => [$this->leitura()]])->assertOk();
    }

    public function test_o_limite_vale_para_todas_as_rotas_do_dispositivo(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->get('/api/v1/dispositivo', ['Authorization' => "Bearer {$this->dispositivo->id}.".self::SEGREDO])->assertOk();
        }

        $this->assertErroApiSemDetalhes($this->enviar(['leituras' => [$this->leitura()]]), 429, 'limite_excedido');
    }
}
