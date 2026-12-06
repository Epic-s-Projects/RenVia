<?php

namespace Tests\Feature\Api;

use App\Models\Alerta;
use App\Models\Dispositivo;
use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Models\Usuario;
use App\Services\ColetaService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\PreparaTelemetria;
use Tests\TestCase;

/**
 * Coleta por RFID: POST /api/v1/eventos com `rfid_lido` (Etapa 41, CLAUDE.md §11.5).
 *
 * Roda em renvia_test (phpunit.xml força DB_DATABASE). UIDs, e-mails e senhas são FICTÍCIOS. Relógio
 * congelado em AGORA = 2026-10-10T14:31:00Z (PreparaTelemetria); dispositivo `real` com instalação ativa
 * na REN-001 (organização dos seeders). A organização B é criada aqui, para os testes de multi-tenant.
 */
class EventosRfidColetaTest extends TestCase
{
    use PreparaTelemetria;
    use RefreshDatabase;
    use VerificaErroApi;

    private const UID = '769F8C06';

    private const OUTRO_UID = '6C12DB06';

    /** Toque 30 s antes de AGORA: depois da leitura de 14:30:00 e dentro da plausibilidade. */
    private const TOQUE = '2026-10-10T14:30:30Z';

    private Usuario $operador;

    protected function setUp(): void
    {
        parent::setUp();

        $this->prepararTelemetria();
        $this->operador = $this->criarUsuario('operador', $this->organizacao, 'operador-rfid@teste.invalid', self::UID);
    }

    // ---------------------------------------------------------------- apoio

    private function criarUsuario(string $papel, ?Organizacao $organizacao, string $email, ?string $uid = null, bool $ativo = true): Usuario
    {
        return Usuario::create([
            'organizacao_id' => $organizacao?->id,
            'name' => "Pessoa {$email}",
            'email' => $email,
            'password' => 'senha-de-teste-123',
            'papel' => $papel,
            'tag_rfid_uid' => $uid,
            'ativo' => $ativo,
        ]);
    }

    private function criarOrganizacaoB(): Organizacao
    {
        return Organizacao::create([
            'nome' => 'Organização B (teste)',
            'cnpj' => '22.222.222/0001-91',
            'tipo' => 'universidade',
            'email' => 'contato-b@exemplo.invalid',
            'telefone' => '(00) 00000-0000',
            'cidade' => 'Limeira',
            'estado' => 'SP',
        ]);
    }

    private function enviar(array|string $corpo, ?Dispositivo $dispositivo = null): TestResponse
    {
        return $this->call('POST', '/api/v1/eventos', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.($dispositivo ?? $this->dispositivo)->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], is_string($corpo) ? $corpo : json_encode($corpo));
    }

    private function toque(string $uid = self::UID, string $quando = self::TOQUE, ?Dispositivo $dispositivo = null): TestResponse
    {
        return $this->enviar(['tipo' => 'rfid_lido', 'ocorrido_em' => $quando, 'payload' => ['uid' => $uid]], $dispositivo);
    }

    /** Leitura direta na instalação ativa (a ingestão normal tem testes próprios). */
    private function leituraEm(string $medidoEm, int $ocupacao = 92, ?int $instalacaoId = null, int $sequencia = 0): void
    {
        DB::table('leituras')->insert([
            'instalacao_id' => $instalacaoId ?? $this->instalacao->id,
            'medido_em' => $medidoEm,
            'recebido_em' => $medidoEm,
            'boot_count' => 1,
            'sequencia' => $sequencia,
            'distancia_mm' => 140,
            'rssi' => -67,
            'ocupacao_pct' => $ocupacao,
        ]);
    }

    private function alertaAberto(string $tipo, string $abertoEm): Alerta
    {
        return Alerta::create([
            'lixeira_id' => $this->lixeira->id,
            'tipo' => $tipo,
            'severidade' => $tipo === 'nivel_critico' ? 'critico' : 'atencao',
            'aberto_em' => $abertoEm,
            'valor_disparo' => 91.0,
        ]);
    }

    private function coletaDo(int $eventoId): ?object
    {
        return DB::table('coletas')
            ->selectRaw("*, to_char(ocorrida_em AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS ocorrida_iso")
            ->where('evento_id', $eventoId)
            ->first();
    }

    private function totais(): array
    {
        return [
            'eventos' => DB::table('eventos')->count(),
            'coletas' => DB::table('coletas')->count(),
        ];
    }

    // ---------------------------------------------------------------- registro

    public function test_cartao_de_operador_registra_coleta_rfid_ligada_ao_evento(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z', 92);

        $resposta = $this->toque()->assertCreated();
        $eventoId = $resposta->json('evento.id');

        $resposta->assertExactJson([
            'evento' => [
                'id' => $eventoId,
                'tipo' => 'rfid_lido',
                'ocorrido_em' => self::TOQUE,
                'recebido_em' => self::AGORA,
            ],
            'coleta' => ['resultado' => 'registrada'],
        ]);

        $coleta = $this->coletaDo($eventoId);
        $this->assertNotNull($coleta);
        $this->assertSame('rfid', $coleta->origem);
        $this->assertSame($this->operador->id, (int) $coleta->usuario_id);
        $this->assertSame($this->lixeira->id, (int) $coleta->lixeira_id);
        $this->assertSame(self::UID, $coleta->tag_rfid_uid);
        $this->assertSame(92, (int) $coleta->ocupacao_antes);
        // O instante da coleta é o do EVENTO (mundo físico), não o de chegada.
        $this->assertSame('2026-10-10T14:30:30.000000Z', $coleta->ocorrida_iso);
        $this->assertSame($this->instalacao->id, (int) DB::table('eventos')->where('id', $eventoId)->value('instalacao_id'));
    }

    public function test_admin_tambem_registra_coleta_por_cartao(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $this->criarUsuario('admin', $this->organizacao, 'admin-rfid@teste.invalid', self::OUTRO_UID);

        $this->toque(self::OUTRO_UID)->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');
        $this->assertSame(1, DB::table('coletas')->where('origem', 'rfid')->count());
    }

    public function test_uid_em_minusculas_e_normalizado_para_maiusculas(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');

        $resposta = $this->toque('769f8c06')->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');

        $this->assertSame(self::UID, $this->coletaDo($resposta->json('evento.id'))->tag_rfid_uid);
    }

    public function test_coleta_resolve_alertas_abertos_ate_o_toque_e_preserva_o_que_abriu_depois(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $critico = $this->alertaAberto('nivel_critico', '2026-10-10T14:10:00Z');
        // Um alerta por tipo aberto (uq_alertas_aberto): o de depois do toque é de OUTRO tipo.
        $depois = $this->alertaAberto('nivel_atencao', '2026-10-10T14:30:45Z');

        $this->toque()->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');

        $critico->refresh();
        $this->assertSame('coleta', $critico->motivo_resolucao);
        $this->assertSame('2026-10-10 14:30:30', $critico->resolvido_em->utc()->format('Y-m-d H:i:s'));

        $this->assertNull($depois->fresh()->resolvido_em, 'Alerta aberto depois do toque não foi resolvido por ele.');
    }

    public function test_resposta_nao_traz_dado_pessoal(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');

        $resposta = $this->toque()->assertCreated();
        $texto = $resposta->getContent();

        foreach ([$this->operador->name, $this->operador->email, self::UID, 'usuario', 'email', 'name', 'tag'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $texto, "A resposta não pode conter '{$proibido}'.");
        }

        // Só o resultado: nenhuma outra chave (id de usuário, de coleta, uid...).
        $this->assertSame(['resultado'], array_keys($resposta->json('coleta')));
    }

    public function test_telemetria_continua_normal_e_leitura_posterior_ao_toque_avalia_alertas(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z', 92);
        $this->alertaAberto('nivel_critico', '2026-10-10T14:10:00Z');
        $this->toque()->assertCreated();

        // 30 mm: ocupação 96 %, medida DEPOIS do toque (14:30:45 > 14:30:30).
        $resposta = $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => [$this->leitura(['boot_count' => 2, 'medido_em' => '2026-10-10T14:30:45Z', 'distancia_mm' => 30])]]));

        $resposta->assertOk()->assertJsonPath('resumo.aceitas', 1)->assertJsonPath('lixeira.estado', 'critico');
    }

    public function test_corpo_exato_enviado_pelo_firmware_0_2_0_registra_a_coleta(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z', 92);

        // Texto compacto que ClienteApi::enviarEventoRfid() monta (ArduinoJson, firmware 0.2.0): modo B, sem lixeira,
        // usuario, organizacao, firmware nem horario de coleta. uptime_envio_ms - uptime_ms = 2000 ms => 14:30:58.
        $corpo = '{"tipo":"rfid_lido","uptime_ms":123456,"uptime_envio_ms":125456,"payload":{"uid":"769F8C06"}}';

        $resposta = $this->enviar($corpo)->assertCreated();

        $resposta->assertJsonPath('evento.tipo', 'rfid_lido')
            ->assertJsonPath('evento.ocorrido_em', '2026-10-10T14:30:58Z')
            ->assertJsonPath('coleta', ['resultado' => 'registrada']);

        $coleta = $this->coletaDo($resposta->json('evento.id'));
        $this->assertSame('rfid', $coleta->origem);
        $this->assertSame($this->operador->id, (int) $coleta->usuario_id);
        $this->assertSame($this->lixeira->id, (int) $coleta->lixeira_id);
        $this->assertSame('2026-10-10T14:30:58.000000Z', $coleta->ocorrida_iso);
    }

    // ---------------------------------------------------------------- o que NUNCA registra coleta

    public function test_cartao_desconhecido_grava_o_evento_e_nenhuma_coleta(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $alerta = $this->alertaAberto('nivel_critico', '2026-10-10T14:10:00Z');

        $resposta = $this->toque(self::OUTRO_UID)->assertCreated();

        $resposta->assertJsonPath('coleta', ['resultado' => 'cartao_desconhecido']);
        $this->assertSame(['eventos' => 1, 'coletas' => 0], $this->totais());
        $this->assertNull($alerta->fresh()->resolvido_em, 'Cartão desconhecido não encerra alerta.');
    }

    public function test_uid_cadastrado_so_em_outra_organizacao_e_desconhecido(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $orgB = $this->criarOrganizacaoB();
        $this->criarUsuario('operador', $orgB, 'operador-b@teste.invalid', self::OUTRO_UID);

        // O dispositivo é da organização A: o cartão da B não vale aqui, e a resposta não revela que existe.
        $this->toque(self::OUTRO_UID)->assertCreated()->assertJsonPath('coleta', ['resultado' => 'cartao_desconhecido']);

        $this->assertSame(0, DB::table('coletas')->count());
    }

    public function test_mesmo_uid_em_duas_organizacoes_usa_o_usuario_da_organizacao_da_lixeira(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $orgB = $this->criarOrganizacaoB();
        $deB = $this->criarUsuario('operador', $orgB, 'operador-b@teste.invalid', self::UID);

        $resposta = $this->toque()->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');

        $coleta = $this->coletaDo($resposta->json('evento.id'));
        $this->assertSame($this->operador->id, (int) $coleta->usuario_id);
        $this->assertNotSame($deB->id, (int) $coleta->usuario_id);
    }

    public function test_dispositivo_de_outra_organizacao_na_lixeira_recusa_sem_procurar_cartao(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $orgB = $this->criarOrganizacaoB();
        // Situação que o schema não impede (CLAUDE.md §7): dispositivo da B instalado na lixeira da A.
        $this->instalacao->forceFill(['encerrada_em' => now()])->save();
        $deB = Dispositivo::create([
            'organizacao_id' => $orgB->id,
            'codigo' => 'DISP-B',
            'tipo' => 'real',
            'token_hash' => Hash::make(self::SEGREDO),
            'firmware' => 'teste',
        ]);
        $this->instalar($deB);

        $resposta = $this->toque(self::UID, self::TOQUE, $deB)->assertCreated();

        $resposta->assertJsonPath('coleta', ['resultado' => 'recusada', 'motivo' => 'inconsistencia_organizacao']);
        $this->assertSame(0, DB::table('coletas')->count());
        $this->assertSame(1, DB::table('eventos')->count());
    }

    public function test_usuario_inativo_e_recusado(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $this->operador->forceFill(['ativo' => false])->save();

        $this->toque()->assertCreated()->assertJsonPath('coleta', ['resultado' => 'recusada', 'motivo' => 'cartao_nao_autorizado']);

        $this->assertSame(['eventos' => 1, 'coletas' => 0], $this->totais());
    }

    public function test_organizacao_inativa_e_recusada(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $this->organizacao->forceFill(['ativo' => false])->save();

        $this->toque()->assertCreated()->assertJsonPath('coleta', ['resultado' => 'recusada', 'motivo' => 'cartao_nao_autorizado']);

        $this->assertSame(0, DB::table('coletas')->count());
    }

    /** @return array<string, array{0: mixed}> */
    public static function uidsInvalidos(): array
    {
        return [
            'curto demais' => ['769F8C0'],
            'tamanho 9' => ['769F8C061'],
            'não hexadecimal' => ['GGGGGGGG'],
            'com separador' => ['76:9F:8C:06'],
            'com espaço no fim' => ['769F8C06 '],
            'com quebra de linha no fim' => ["769F8C06\n"],
            'vazio' => [''],
            'número' => [76988006],
            'lista' => [['769F8C06']],
            'objeto' => [['uid' => '769F8C06']],
            'booleano' => [true],
        ];
    }

    #[DataProvider('uidsInvalidos')]
    public function test_uid_invalido_grava_o_evento_e_nunca_registra_coleta(mixed $uid): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');

        $this->enviar(['tipo' => 'rfid_lido', 'ocorrido_em' => self::TOQUE, 'payload' => ['uid' => $uid]])
            ->assertCreated()
            ->assertJsonPath('coleta', ['resultado' => 'uid_invalido']);

        $this->assertSame(['eventos' => 1, 'coletas' => 0], $this->totais());
    }

    public function test_evento_sem_uid_preserva_o_comportamento_antigo(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');

        $semPayload = $this->enviar(['tipo' => 'rfid_lido', 'ocorrido_em' => self::TOQUE])->assertCreated();
        $comNull = $this->enviar('{"tipo":"rfid_lido","ocorrido_em":"2026-10-10T14:30:30Z","payload":{"uid":null}}')->assertCreated();
        $outroCampo = $this->enviar(['tipo' => 'rfid_lido', 'ocorrido_em' => self::TOQUE, 'payload' => ['x' => 1]])->assertCreated();

        foreach ([$semPayload, $comNull, $outroCampo] as $resposta) {
            $resposta->assertJsonPath('coleta', ['resultado' => 'sem_uid']);
        }

        $this->assertSame(['eventos' => 3, 'coletas' => 0], $this->totais());
    }

    public function test_outros_tipos_de_evento_nao_ganham_o_campo_coleta(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');

        foreach (['boot', 'wifi_reconectado', 'erro_sensor', 'tampa_aberta', 'aproximacao_pir'] as $tipo) {
            $resposta = $this->enviar(['tipo' => $tipo, 'ocorrido_em' => self::TOQUE, 'payload' => ['uid' => self::UID]])->assertCreated();
            $this->assertArrayNotHasKey('coleta', $resposta->json(), "Tipo {$tipo} não pode ganhar o campo coleta.");
        }

        $this->assertSame(0, DB::table('coletas')->count(), 'Só rfid_lido gera coleta, mesmo com um uid cadastrado no payload.');
    }

    // ---------------------------------------------------------------- regras do núcleo da coleta

    public function test_segundo_toque_dentro_de_60_s_e_duplicada_e_nao_cria_outra_coleta(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');

        $primeiro = $this->toque(self::UID, '2026-10-10T14:30:00Z')->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');
        $segundo = $this->toque(self::UID, '2026-10-10T14:30:59Z')->assertCreated()->assertJsonPath('coleta', ['resultado' => 'duplicada']);

        $this->assertSame(['eventos' => 2, 'coletas' => 1], $this->totais());
        $this->assertNotNull($this->coletaDo($primeiro->json('evento.id')));
        $this->assertNull($this->coletaDo($segundo->json('evento.id')), 'O evento duplicado não ganha coleta.');
    }

    public function test_cartao_de_outra_pessoa_dentro_da_janela_tambem_e_duplicada(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $this->criarUsuario('operador', $this->organizacao, 'segundo@teste.invalid', self::OUTRO_UID);

        $this->toque(self::UID, '2026-10-10T14:30:00Z')->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');
        $this->toque(self::OUTRO_UID, '2026-10-10T14:30:30Z')->assertCreated()->assertJsonPath('coleta.resultado', 'duplicada');

        $this->assertSame(1, DB::table('coletas')->count(), 'A janela é por lixeira, como na coleta manual.');
    }

    public function test_coleta_manual_recente_torna_o_toque_duplicado(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        app(ColetaService::class)->registrarManual($this->operador, $this->lixeira, CarbonImmutable::parse('2026-10-10T14:30:10Z'));

        $this->toque()->assertCreated()->assertJsonPath('coleta', ['resultado' => 'duplicada']);

        $this->assertSame(1, DB::table('coletas')->count());
        $this->assertSame(1, DB::table('coletas')->where('origem', 'manual')->count());
    }

    public function test_sem_leitura_recusa_a_coleta_mas_mantem_o_evento(): void
    {
        $this->toque()->assertCreated()->assertJsonPath('coleta', ['resultado' => 'recusada', 'motivo' => 'sem_leitura']);

        $this->assertSame(['eventos' => 1, 'coletas' => 0], $this->totais());
    }

    public function test_lixeira_real_com_coleta_posterior_a_ultima_medicao_exige_nova_medicao(): void
    {
        $this->leituraEm('2026-10-10T14:00:00Z', 92);

        $this->toque(self::UID, '2026-10-10T14:10:00Z')->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');
        $segunda = $this->toque(self::UID, '2026-10-10T14:20:00Z')->assertCreated();

        $segunda->assertJsonPath('coleta', ['resultado' => 'recusada', 'motivo' => 'sem_medicao_apos_coleta']);
        $this->assertSame(['eventos' => 2, 'coletas' => 1], $this->totais());

        // Com uma NOVA medição depois da primeira coleta, a segunda é aceita.
        $this->leituraEm('2026-10-10T14:15:00Z', 80, null, 1);
        $this->toque(self::UID, '2026-10-10T14:25:00Z')->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');
        $this->assertSame(2, DB::table('coletas')->count());
    }

    public function test_lixeira_simulada_registra_a_segunda_coleta_com_ocupacao_zero(): void
    {
        // Dispositivo simulado: a ocupação operacional depois da primeira coleta já é 0 %.
        $this->instalacao->forceFill(['encerrada_em' => now()])->save();
        $simulado = $this->criarDispositivo('SIM-RFID', 'simulado');
        $instalacao = $this->instalar($simulado);
        $this->leituraEm('2026-10-10T14:00:00Z', 92, $instalacao->id);

        $this->toque(self::UID, '2026-10-10T14:10:00Z', $simulado)->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');
        $segunda = $this->toque(self::UID, '2026-10-10T14:20:00Z', $simulado)->assertCreated()->assertJsonPath('coleta.resultado', 'registrada');

        $coleta = $this->coletaDo($segunda->json('evento.id'));
        $this->assertSame(0, (int) $coleta->ocupacao_antes);
        $this->assertNull($coleta->peso_antes_kg);
    }

    // ---------------------------------------------------------------- falhas

    public function test_falha_inesperada_na_coleta_desfaz_o_evento_na_mesma_transacao(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $this->app->instance(ColetaService::class, new class extends ColetaService
        {
            public function registrarPorRfid(Usuario $usuario, Lixeira $lixeira, CarbonImmutable $ocorridaEm, int $eventoId, string $uid): array
            {
                throw new \RuntimeException('falha simulada no meio da coleta');
            }
        });

        $this->toque()->assertStatus(500);

        $this->assertSame(['eventos' => 0, 'coletas' => 0], $this->totais(), 'Nem evento sem coleta, nem coleta sem evento.');
    }

    public function test_nenhuma_coleta_rfid_sem_evento_ou_sem_uid_existe_no_banco(): void
    {
        $this->leituraEm('2026-10-10T14:30:00Z');
        $this->toque()->assertCreated();

        // Os dois CHECKs do schema continuam sendo a última barreira (chk_coletas_rfid_dados).
        $this->expectException(\Illuminate\Database\QueryException::class);
        DB::table('coletas')->insert([
            'lixeira_id' => $this->lixeira->id,
            'usuario_id' => $this->operador->id,
            'evento_id' => null,
            'tag_rfid_uid' => self::UID,
            'ocorrida_em' => '2026-10-10T13:00:00Z',
            'origem' => 'rfid',
            'ocupacao_antes' => 50,
        ]);
    }

    public function test_toque_nao_impede_a_telemetria_quando_o_cartao_e_desconhecido(): void
    {
        $this->toque(self::OUTRO_UID)->assertCreated();

        $this->call('POST', '/api/v1/telemetria', [], [], [], [
            'HTTP_AUTHORIZATION' => 'Bearer '.$this->dispositivo->id.'.'.self::SEGREDO,
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/json',
        ], json_encode(['leituras' => [$this->leitura()]]))->assertOk()->assertJsonPath('resumo.aceitas', 1);
    }
}
