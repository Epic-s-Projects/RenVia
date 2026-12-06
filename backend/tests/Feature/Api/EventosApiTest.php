<?php

namespace Tests\Feature\Api;

use App\Models\Dispositivo;
use App\Models\Lixeira;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * POST /api/v1/eventos (contrato de telemetria §6, Etapa 20). Relógio congelado em AGORA
 * (PreparaTelemetria), dispositivo `real` com instalação ativa na REN-001.
 */
class EventosApiTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
    }

    /** Corpo CRU (string) ou array convertido com json_encode. */
    private function enviar(array|string $corpo, ?Dispositivo $dispositivo = null, ?string $contentType = 'application/json'): TestResponse
    {
        $servidor = [
            'HTTP_AUTHORIZATION' => 'Bearer '.($dispositivo ?? $this->dispositivo)->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
        ];

        if ($contentType !== null) {
            $servidor['CONTENT_TYPE'] = $contentType;
        }

        return $this->call('POST', '/api/v1/eventos', [], [], [], $servidor, is_string($corpo) ? $corpo : json_encode($corpo));
    }

    private function boot(array $campos = []): array
    {
        return array_merge([
            'tipo' => 'boot',
            'ocorrido_em' => '2026-10-10T14:00:05Z',
            'payload' => ['boot_count' => 3, 'firmware' => '0.3.1', 'motivo_reset' => 'power_on', 'relogio_sincronizado' => true, 'fonte_relogio' => 'ntp'],
        ], $campos);
    }

    private function eventoGravado(int $id): object
    {
        return DB::table('eventos')
            ->select('*', DB::raw("to_char(ocorrido_em AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS ocorrido_iso"))
            ->selectRaw("to_char(recebido_em AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS recebido_iso")
            ->selectRaw('jsonb_typeof(payload) AS tipo_payload')
            ->where('id', $id)
            ->first();
    }

    // ---------------------------------------------------------------- sucesso

    public function test_evento_boot_responde_201_com_a_estrutura_do_contrato_e_grava_na_instalacao_ativa(): void
    {
        $resposta = $this->enviar($this->boot());

        $id = $resposta->json('evento.id');
        $resposta->assertCreated()->assertExactJson(['evento' => [
            'id' => $id,
            'tipo' => 'boot',
            'ocorrido_em' => '2026-10-10T14:00:05Z',
            'recebido_em' => self::AGORA,
        ]]);

        $evento = $this->eventoGravado($id);
        $this->assertSame($this->instalacao->id, (int) $evento->instalacao_id);
        $this->assertSame('boot', $evento->tipo);
        $this->assertSame('2026-10-10T14:00:05.000000Z', $evento->ocorrido_iso);
        $this->assertSame('2026-10-10T14:31:00.000000Z', $evento->recebido_iso);
        // O jsonb reordena as chaves: compara sem depender da ordem.
        $this->assertEquals($this->boot()['payload'], json_decode($evento->payload, true));
    }

    public function test_fracao_de_segundo_do_ocorrido_em_e_preservada(): void
    {
        $id = $this->enviar($this->boot(['ocorrido_em' => '2026-10-10T14:00:05.123456Z']))->assertCreated()->json('evento.id');

        $this->assertSame('2026-10-10T14:00:05.123456Z', $this->eventoGravado($id)->ocorrido_iso);
    }

    public function test_payload_omitido_vira_objeto_vazio(): void
    {
        $id = $this->enviar(['tipo' => 'wifi_reconectado', 'ocorrido_em' => '2026-10-10T14:30:00Z'])->assertCreated()->json('evento.id');

        $evento = $this->eventoGravado($id);
        $this->assertSame('object', $evento->tipo_payload);
        $this->assertSame('{}', $evento->payload);
    }

    public function test_payload_objeto_vazio_e_aceito_e_objetos_aninhados_continuam_objetos(): void
    {
        $id = $this->enviar('{"tipo":"tampa_aberta","ocorrido_em":"2026-10-10T14:30:00Z","payload":{}}')->assertCreated()->json('evento.id');
        $this->assertSame('{}', $this->eventoGravado($id)->payload);

        $id = $this->enviar('{"tipo":"erro_sensor","ocorrido_em":"2026-10-10T14:30:00Z","payload":{"sensor":"hc_sr04","extra":{}}}')->assertCreated()->json('evento.id');
        $this->assertSame('object', DB::selectOne("SELECT jsonb_typeof(payload->'extra') AS t FROM eventos WHERE id = ?", [$id])->t);
    }

    public function test_todos_os_tipos_do_check_sao_aceitos(): void
    {
        foreach (['boot', 'rfid_lido', 'aproximacao_pir', 'tampa_aberta', 'erro_sensor', 'wifi_reconectado'] as $tipo) {
            $this->enviar(['tipo' => $tipo, 'ocorrido_em' => '2026-10-10T14:30:00Z'])->assertCreated();
        }

        $this->assertSame(6, DB::table('eventos')->count());
    }

    public function test_modo_b_calcula_ocorrido_em_a_partir_do_uptime(): void
    {
        $resposta = $this->enviar(['tipo' => 'boot', 'uptime_ms' => 1800, 'uptime_envio_ms' => 61800]);

        // 60 s antes de AGORA.
        $resposta->assertCreated()->assertJsonPath('evento.ocorrido_em', '2026-10-10T14:30:00Z');
        $this->assertSame('2026-10-10T14:30:00.000000Z', $this->eventoGravado($resposta->json('evento.id'))->ocorrido_iso);
    }

    // ---------------------------------------------------------------- decisões da Etapa 20

    public function test_boot_nao_atualiza_o_firmware_do_dispositivo(): void
    {
        $this->enviar($this->boot(['payload' => ['firmware' => '9.9.9']]))->assertCreated();

        $this->assertSame('teste', $this->dispositivo->fresh()->firmware);
    }

    /**
     * Etapa 41: `rfid_lido` com UID válido passou a tentar uma coleta (EventosRfidColetaTest). Aqui fica
     * o que continua valendo: sem usuário com aquele cartão, o evento é gravado e NENHUMA coleta nasce.
     */
    public function test_rfid_lido_de_cartao_nao_cadastrado_so_registra_o_evento(): void
    {
        $this->enviar(['tipo' => 'rfid_lido', 'ocorrido_em' => '2026-10-10T14:30:00Z', 'payload' => ['uid' => '04A3B2C1']])
            ->assertCreated()
            ->assertJsonPath('coleta.resultado', 'cartao_desconhecido');

        $this->assertSame(1, DB::table('eventos')->where('tipo', 'rfid_lido')->count());
        $this->assertSame(0, DB::table('coletas')->count());
    }

    public function test_evento_registra_contato_do_dispositivo(): void
    {
        $this->assertNull($this->dispositivo->fresh()->ultimo_contato_em);

        $this->enviar($this->boot())->assertCreated();

        $this->assertNotNull($this->dispositivo->fresh()->ultimo_contato_em);
    }

    // ---------------------------------------------------------------- payload

    /** @return array<string, array{0: string}> */
    public static function payloadsQueNaoSaoObjeto(): array
    {
        return [
            'lista vazia' => ['[]'],
            'lista' => ['[1,2,3]'],
            'texto' => ['"texto"'],
            'número' => ['42'],
            'null' => ['null'],
            'booleano' => ['true'],
        ];
    }

    #[DataProvider('payloadsQueNaoSaoObjeto')]
    public function test_payload_que_nao_e_objeto_responde_422(string $payload): void
    {
        $resposta = $this->enviar('{"tipo":"boot","ocorrido_em":"2026-10-10T14:00:05Z","payload":'.$payload.'}');

        $corpo = $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $this->assertSame(['O payload deve ser um objeto JSON.'], $corpo->erro->detalhes->payload);
        $this->assertSame(0, DB::table('eventos')->count());
    }

    public function test_payload_de_ate_2_kb_e_aceito_e_acima_responde_422(): void
    {
        // {"x":"aaa..."} = 8 bytes de estrutura + o texto.
        $this->enviar($this->boot(['payload' => ['x' => str_repeat('a', 2048 - 8)]]))->assertCreated();

        $resposta = $this->enviar($this->boot(['payload' => ['x' => str_repeat('a', 2048 - 7)]]));
        $corpo = $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $this->assertSame(['O payload deve ter no máximo 2 KB.'], $corpo->erro->detalhes->payload);
        $this->assertSame(1, DB::table('eventos')->count());
    }

    public function test_payload_com_caractere_nulo_responde_422_e_nao_500(): void
    {
        $resposta = $this->enviar('{"tipo":"boot","ocorrido_em":"2026-10-10T14:00:05Z","payload":{"x":"a\u0000b"}}');

        $corpo = $this->assertErroApi($resposta, 422, 'validacao_falhou');
        $this->assertObjectHasProperty('payload', $corpo->erro->detalhes);
    }

    // ---------------------------------------------------------------- validação

    /** @return array<string, array{0: array<string, mixed>, 1: string, 2: string}> */
    public static function corposInvalidos(): array
    {
        return [
            'sem tipo' => [['ocorrido_em' => '2026-10-10T14:00:05Z'], 'tipo', 'O campo tipo é obrigatório.'],
            'tipo inexistente' => [['tipo' => 'alarme', 'ocorrido_em' => '2026-10-10T14:00:05Z'], 'tipo', 'O campo tipo deve ser um de: boot, rfid_lido, aproximacao_pir, tampa_aberta, erro_sensor, wifi_reconectado.'],
            'sem tempo' => [['tipo' => 'boot'], 'ocorrido_em', 'Informe ocorrido_em ou uptime_ms.'],
            'os dois modos' => [['tipo' => 'boot', 'ocorrido_em' => '2026-10-10T14:00:05Z', 'uptime_ms' => 1, 'uptime_envio_ms' => 2], 'ocorrido_em', 'Informe apenas um entre ocorrido_em e uptime_ms.'],
            'offset +00:00' => [['tipo' => 'boot', 'ocorrido_em' => '2026-10-10T14:00:05+00:00'], 'ocorrido_em', 'O campo ocorrido_em deve estar no formato ISO 8601 em UTC com sufixo Z (ex.: 2026-10-10T14:30:00Z).'],
            'data inexistente' => [['tipo' => 'boot', 'ocorrido_em' => '2026-02-30T14:00:05Z'], 'ocorrido_em', 'O campo ocorrido_em não é uma data válida.'],
            'uptime sem envio' => [['tipo' => 'boot', 'uptime_ms' => 10], 'uptime_ms', 'uptime_ms exige uptime_envio_ms no corpo.'],
            'uptime maior que envio' => [['tipo' => 'boot', 'uptime_ms' => 10, 'uptime_envio_ms' => 5], 'uptime_ms', 'uptime_ms não pode ser maior que uptime_envio_ms.'],
            'uptime em texto' => [['tipo' => 'boot', 'uptime_ms' => '10', 'uptime_envio_ms' => 20], 'uptime_ms', 'O campo uptime_ms deve ser um número inteiro.'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_responde_422_validacao_falhou(array $corpo, string $campo, string $mensagem): void
    {
        $resultado = $this->assertErroApi($this->enviar($corpo), 422, 'validacao_falhou');

        $this->assertContains($mensagem, $resultado->erro->detalhes->{$campo});
        $this->assertSame(0, DB::table('eventos')->count());
    }

    // ---------------------------------------------------------------- plausibilidade (§11.6)

    public function test_dispositivo_real_fora_da_faixa_responde_422_tempo_invalido(): void
    {
        $passado = $this->assertErroApi($this->enviar($this->boot(['ocorrido_em' => '2026-09-10T14:30:59Z'])), 422, 'tempo_invalido');
        $this->assertSame(['O horário resultante deve estar de 2026-09-10T14:31:00Z a 2026-10-10T14:36:00Z (limites inclusivos).'], $passado->erro->detalhes->ocorrido_em);

        $this->assertErroApi($this->enviar($this->boot(['ocorrido_em' => '2026-10-10T14:36:00.000001Z'])), 422, 'tempo_invalido');
        $modoB = $this->assertErroApi($this->enviar(['tipo' => 'boot', 'uptime_ms' => 0, 'uptime_envio_ms' => 31 * 86400 * 1000]), 422, 'tempo_invalido');
        $this->assertObjectHasProperty('uptime_ms', $modoB->erro->detalhes);

        $this->assertSame(0, DB::table('eventos')->count());
    }

    public function test_limites_sao_inclusivos(): void
    {
        $this->enviar($this->boot(['ocorrido_em' => '2026-09-10T14:31:00Z']))->assertCreated();
        $this->enviar($this->boot(['ocorrido_em' => '2026-10-10T14:36:00Z']))->assertCreated();
    }

    public function test_dispositivo_simulado_aceita_desde_2025(): void
    {
        $simulado = $this->criarDispositivo('SIM-EV', 'simulado');
        $this->instalar($simulado, [], $this->novaLixeiraDeTeste());

        $this->enviar($this->boot(['ocorrido_em' => '2025-01-01T00:00:00Z']), $simulado)->assertCreated();
        $this->assertErroApi($this->enviar($this->boot(['ocorrido_em' => '2024-12-31T23:59:59Z']), $simulado), 422, 'tempo_invalido');
    }

    // ---------------------------------------------------------------- autenticação e corpo

    public function test_sem_token_responde_401_e_nao_grava(): void
    {
        $resposta = $this->call('POST', '/api/v1/eventos', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], json_encode($this->boot()));

        $this->assertErroApiSemDetalhes($resposta, 401, 'nao_autenticado');
        $this->assertSame(0, DB::table('eventos')->count());
    }

    public function test_dispositivo_sem_instalacao_ativa_responde_409(): void
    {
        $semInstalacao = $this->criarDispositivo('SEM-INST');

        $this->assertErroApiSemDetalhes($this->enviar($this->boot(), $semInstalacao), 409, 'sem_instalacao_ativa');
    }

    public function test_dispositivo_inativo_responde_403(): void
    {
        $this->dispositivo->forceFill(['ativo' => false])->save();

        $this->assertErroApiSemDetalhes($this->enviar($this->boot()), 403, 'dispositivo_inativo');
    }

    public function test_json_malformado_responde_400_e_content_type_errado_415(): void
    {
        $this->assertErroApiSemDetalhes($this->enviar('{"tipo":'), 400, 'json_invalido');
        $this->assertErroApiSemDetalhes($this->enviar(json_encode($this->boot()), null, 'text/plain'), 415, 'tipo_nao_suportado');
    }

    public function test_eventos_e_telemetria_dividem_o_mesmo_balde_de_10_por_minuto(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->enviar($this->boot())->assertCreated();
        }

        $telemetria = $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => [$this->leitura()]]));

        $this->assertErroApiSemDetalhes($telemetria, 429, 'limite_excedido');
    }

    private function novaLixeiraDeTeste(): Lixeira
    {
        return Lixeira::create([
            'organizacao_id' => $this->organizacao->id,
            'codigo' => 'LX-EV',
            'descricao' => 'Lixeira dos testes de eventos',
            'latitude' => '0',
            'longitude' => '0',
            'altura_util_mm' => 260,
            'volume_util_l' => '10.00',
        ]);
    }
}
