<?php

namespace Tests\Feature\Admin;

use App\Models\Dispositivo;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Administração de dispositivos (Etapa 20): listar, consultar, criar com credencial, atualizar,
 * ativar/desativar e rotacionar o token. A autenticação do ESP32 (AutenticarDispositivo) não muda:
 * os tokens emitidos aqui são provados contra ela.
 */
class DispositivosAdminTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function criar(Usuario $usuario, array $corpo = []): TestResponse
    {
        return $this->como($usuario)->postJson('/api/v1/dispositivos', $corpo + ['codigo' => 'ESP32-NOVO', 'tipo' => 'real']);
    }

    /** O próprio dispositivo chamando a API dele (fluxo do ESP32, sem sessão). */
    private function comoDispositivo(string $token): TestResponse
    {
        $this->outroNavegador();

        return $this->call('GET', '/api/v1/dispositivo', [], [], [], ['HTTP_AUTHORIZATION' => "Bearer {$token}", 'HTTP_ACCEPT' => 'application/json']);
    }

    // ---- criar e credencial -----------------------------------------------------------------------

    public function test_admin_cria_dispositivo_e_recebe_o_token_uma_unica_vez(): void
    {
        $resposta = $this->criar($this->adminA)->assertCreated();

        $id = $resposta->json('dispositivo.id');
        $token = $resposta->json('token');
        $this->assertMatchesRegularExpression('/^'.$id.'\.[A-Za-z0-9_-]{43}$/', $token);
        $this->assertStringContainsString('no-store', (string) $resposta->headers->get('Cache-Control'));

        $resposta->assertJsonPath('dispositivo.codigo', 'ESP32-NOVO')
            ->assertJsonPath('dispositivo.tipo', 'real')
            ->assertJsonPath('dispositivo.ativo', true)
            ->assertJsonPath('dispositivo.firmware', 'nao-reportado')
            ->assertJsonPath('dispositivo.organizacao.id', $this->orgA->id)
            ->assertJsonPath('dispositivo.instalacao_ativa', null);

        // O banco guarda só o bcrypt do segredo.
        $dispositivo = Dispositivo::findOrFail($id);
        $segredo = explode('.', $token, 2)[1];
        $this->assertStringNotContainsString($segredo, $dispositivo->token_hash);
        $this->assertTrue(Hash::check($segredo, $dispositivo->token_hash));

        // O token autentica na API do dispositivo (409: ainda sem instalação, mas NÃO 401).
        $this->assertErroApiSemDetalhes($this->comoDispositivo($token), 409, 'sem_instalacao_ativa');

        // Nenhuma outra resposta devolve o token ou o hash.
        foreach ([
            $this->como($this->adminA)->getJson("/api/v1/dispositivos/{$id}"),
            $this->como($this->adminA)->getJson('/api/v1/dispositivos'),
            $this->como($this->adminA)->patchJson("/api/v1/dispositivos/{$id}", ['codigo' => 'ESP32-RENOMEADO']),
            $this->como($this->adminA)->postJson("/api/v1/dispositivos/{$id}/desativar"),
        ] as $outra) {
            $outra->assertOk();
            foreach ([$segredo, $dispositivo->token_hash, '"token"', 'token_hash'] as $proibido) {
                $this->assertStringNotContainsString($proibido, $outra->getContent());
            }
        }
    }

    /** Simulado: criação simples, sem token na resposta nem em lugar nenhum; real continua igual. */
    public function test_dispositivo_simulado_e_criado_sem_devolver_token(): void
    {
        $resposta = $this->criar($this->adminA, ['codigo' => 'SIM-NOVO', 'tipo' => 'simulado'])->assertCreated();

        $id = $resposta->json('dispositivo.id');
        $resposta->assertJsonPath('dispositivo.tipo', 'simulado')->assertJsonPath('dispositivo.ativo', true);
        $this->assertArrayNotHasKey('token', $resposta->json());
        foreach (['"token"', 'token_hash', 'Bearer', 'segredo'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $resposta->getContent());
        }

        // Há um hash (a coluna é NOT NULL), mas de um segredo que ninguém conhece: nenhum token funciona.
        $hash = Dispositivo::findOrFail($id)->token_hash;
        $this->assertNotEmpty($hash);
        foreach (["{$id}.", "{$id}.x", "{$id}.".str_repeat('A', 43), "{$id}.{$hash}"] as $palpite) {
            $this->assertErroApiSemDetalhes($this->comoDispositivo($palpite), 401, 'nao_autenticado');
        }
    }

    public function test_dispositivo_real_continua_recebendo_o_token_na_criacao(): void
    {
        $resposta = $this->criar($this->adminA, ['codigo' => 'ESP-REAL', 'tipo' => 'real'])->assertCreated();

        $this->assertMatchesRegularExpression('/^'.$resposta->json('dispositivo.id').'\.[A-Za-z0-9_-]{43}$/', $resposta->json('token'));
        $this->assertStringContainsString('no-store', (string) $resposta->headers->get('Cache-Control'));
    }

    /** Um dispositivo simulado nasce sem credencial utilizável; só a rotação explícita emite um token, que funciona como o de qualquer dispositivo. */
    public function test_token_de_dispositivo_simulado_so_existe_apos_a_rotacao_explicita(): void
    {
        $id = $this->criar($this->adminA, ['codigo' => 'SIM-ROT', 'tipo' => 'simulado'])->json('dispositivo.id');
        $hashInicial = Dispositivo::findOrFail($id)->token_hash;

        $rotacao = $this->como($this->adminA)->postJson("/api/v1/dispositivos/{$id}/token")->assertOk();
        $token = $rotacao->json('token');

        $this->assertMatchesRegularExpression('/^'.$id.'\.[A-Za-z0-9_-]{43}$/', $token);
        $this->assertStringContainsString('no-store', (string) $rotacao->headers->get('Cache-Control'));
        $this->assertNotSame($hashInicial, Dispositivo::findOrFail($id)->token_hash);
        $this->assertErroApiSemDetalhes($this->comoDispositivo($token), 409, 'sem_instalacao_ativa'); // autentica (ainda sem instalação)

        // Rotacionar de novo invalida o anterior na hora.
        $novo = $this->como($this->adminA)->postJson("/api/v1/dispositivos/{$id}/token")->assertOk()->json('token');
        $this->assertErroApiSemDetalhes($this->comoDispositivo($token), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes($this->comoDispositivo($novo), 409, 'sem_instalacao_ativa');
    }

    public function test_operador_nao_cria_dispositivo_simulado_nem_rotaciona_o_token_dele(): void
    {
        $this->assertErroApiSemDetalhes($this->criar($this->operadorA, ['codigo' => 'SIM-OP', 'tipo' => 'simulado']), 403, 'acesso_negado');

        $sim = $this->novoDispositivo($this->orgA, 'SIM-X', 'simulado');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->postJson("/api/v1/dispositivos/{$sim->id}/token"), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->adminB)->postJson("/api/v1/dispositivos/{$sim->id}/token"), 404, 'recurso_nao_encontrado');
    }

    public function test_rotacao_invalida_o_token_anterior_na_hora(): void
    {
        $antigo = $this->criar($this->adminA)->json('token');
        $id = (int) explode('.', $antigo)[0];
        $this->instalar(Dispositivo::findOrFail($id), $this->lixeiraA);

        $this->comoDispositivo($antigo)->assertOk();

        $rotacao = $this->como($this->adminA)->postJson("/api/v1/dispositivos/{$id}/token")->assertOk();
        $novo = $rotacao->json('token');
        $this->assertNotSame($antigo, $novo);
        $this->assertStringContainsString('no-store', (string) $rotacao->headers->get('Cache-Control'));

        $this->assertErroApiSemDetalhes($this->comoDispositivo($antigo), 401, 'nao_autenticado');
        $this->comoDispositivo($novo)->assertOk();
    }

    public function test_operador_nao_consulta_nem_administra_dispositivos(): void
    {
        $dispositivo = $this->novoDispositivo($this->orgA, 'ESP-A');
        $deOutraOrganizacao = $this->novoDispositivo($this->orgB, 'ESP-B');

        // Ajuste final: a área administrativa de dispositivos é só do admin. 403, e nunca os dados.
        $lista = $this->como($this->operadorA)->getJson('/api/v1/dispositivos');
        $this->assertErroApiSemDetalhes($lista, 403, 'acesso_negado');
        $this->assertStringNotContainsString('ESP-A', $lista->getContent());
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->getJson("/api/v1/dispositivos/{$dispositivo->id}"), 403, 'acesso_negado');

        // Sem vazar existência: id de outra organização e id inexistente dão o MESMO 403 para o operador.
        $outra = $this->como($this->operadorA)->getJson("/api/v1/dispositivos/{$deOutraOrganizacao->id}");
        $this->assertErroApiSemDetalhes($outra, 403, 'acesso_negado');
        $this->assertSame($this->como($this->operadorA)->getJson('/api/v1/dispositivos/999999')->getContent(), $outra->getContent());

        // O operador da outra organização também recebe 403 na própria (não é questão de organização).
        $this->assertErroApiSemDetalhes($this->como($this->operadorB)->getJson('/api/v1/dispositivos'), 403, 'acesso_negado');

        $this->assertErroApiSemDetalhes($this->criar($this->operadorA), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->postJson("/api/v1/dispositivos/{$dispositivo->id}/token"), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->patchJson("/api/v1/dispositivos/{$dispositivo->id}", ['codigo' => 'X']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->postJson("/api/v1/dispositivos/{$dispositivo->id}/desativar"), 403, 'acesso_negado');
        $this->assertSame(self::HASH_SECRETO, $dispositivo->fresh()->token_hash);
    }

    /**
     * O bloqueio acima NÃO pode tirar do operador o que ele usa: as telas operacionais recebem os dados do
     * dispositivo instalado (origem, conectividade, código) pelas consultas de LIXEIRAS e INSTALAÇÕES, que
     * têm as próprias Policies. O mapa lê os pontos da listagem de lixeiras; alertas e coletas não passam
     * pelo controller de dispositivos.
     */
    public function test_operador_continua_usando_lixeiras_instalacoes_alertas_e_coletas(): void
    {
        $dispositivo = $this->novoDispositivo($this->orgA, 'ESP-A');
        $instalacao = $this->instalar($dispositivo, $this->lixeiraA);
        $this->leitura($instalacao, $this->antes('10 minutes'), 80);
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('5 minutes'));
        $operador = $this->como($this->operadorA);

        $lista = $operador->getJson('/api/v1/lixeiras')->assertOk();
        $item = $this->itemDaLista($lista->json(), $this->lixeiraA->codigo);
        $this->assertSame('real', $item['origem']);
        $this->assertSame('ESP-A', $item['dispositivo']['codigo']);
        $this->assertArrayHasKey('latitude', $item); // o mapa lê o ponto daqui

        $operador->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}")->assertOk()
            ->assertJsonPath('lixeira.instalacao_ativa.dispositivo.codigo', 'ESP-A')
            ->assertJsonPath('lixeira.instalacao_ativa.dispositivo.tipo', 'real');
        $operador->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/leituras")->assertOk();
        $operador->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/instalacoes")->assertOk();
        $operador->getJson("/api/v1/instalacoes/{$instalacao->id}")->assertOk();
        $operador->getJson('/api/v1/alertas')->assertOk()->assertJsonCount(1, 'alertas');
        $operador->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/coletas")->assertOk();
    }

    public function test_organizacao_e_tipo_seguem_as_regras_do_papel(): void
    {
        $this->assertErroApi($this->criar($this->adminA, ['organizacao_id' => $this->orgB->id]), 422, 'validacao_falhou');
        // Etapa 24 (invertido): o superadmin não cria dispositivo (antes: 422 sem organizacao_id, 201 com ela).
        $this->assertErroApiSemDetalhes($this->criar($this->superadmin), 403, 'acesso_negado');
        $this->assertErroApi($this->criar($this->adminA, ['tipo' => 'virtual']), 422, 'validacao_falhou');

        foreach (['token_hash' => 'x', 'firmware' => '1.0', 'rssi' => -50, 'token' => 'x'] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->criar($this->adminA, [$campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        }

        $this->assertErroApiSemDetalhes($this->criar($this->superadmin, ['organizacao_id' => $this->orgB->id]), 403, 'acesso_negado');
        $this->assertSame(0, Dispositivo::count());
    }

    public function test_codigo_e_unico_na_organizacao(): void
    {
        $this->criar($this->adminA)->assertCreated();

        $this->assertErroApi($this->criar($this->adminA), 422, 'validacao_falhou');
        $this->criar($this->adminB)->assertCreated();
    }

    // ---- atualizar ------------------------------------------------------------------------------------

    public function test_so_o_codigo_e_editavel(): void
    {
        $dispositivo = $this->novoDispositivo($this->orgA, 'ESP-A');

        $this->como($this->adminA)->patchJson("/api/v1/dispositivos/{$dispositivo->id}", ['codigo' => 'ESP-A2'])
            ->assertOk()->assertJsonPath('dispositivo.codigo', 'ESP-A2');

        foreach (['tipo' => 'simulado', 'organizacao_id' => $this->orgB->id, 'firmware' => '9', 'ultimo_contato_em' => '2026-11-03T13:00:00Z', 'ativo' => false] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->como($this->adminA)->patchJson("/api/v1/dispositivos/{$dispositivo->id}", [$campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        }

        $atual = $dispositivo->fresh();
        $this->assertSame('real', $atual->tipo);
        $this->assertSame($this->orgA->id, $atual->organizacao_id);
    }

    public function test_desativar_bloqueia_a_api_do_dispositivo_e_ativar_libera(): void
    {
        $token = $this->criar($this->adminA)->json('token');
        $id = (int) explode('.', $token)[0];
        $this->instalar(Dispositivo::findOrFail($id), $this->lixeiraA);

        $this->como($this->adminA)->postJson("/api/v1/dispositivos/{$id}/desativar")->assertOk()->assertJsonPath('dispositivo.ativo', false);
        $this->assertErroApiSemDetalhes($this->comoDispositivo($token), 403, 'dispositivo_inativo');

        $this->como($this->adminA)->postJson("/api/v1/dispositivos/{$id}/ativar")->assertOk()->assertJsonPath('dispositivo.ativo', true);
        $this->comoDispositivo($token)->assertOk();
    }

    // ---- consultar e isolamento ---------------------------------------------------------------------------

    public function test_listagem_e_detalhe_isolados_por_organizacao(): void
    {
        $a = $this->novoDispositivo($this->orgA, 'ESP-A');
        $b = $this->novoDispositivo($this->orgB, 'ESP-B', 'simulado');
        $this->instalar($a, $this->lixeiraA);

        $lista = $this->como($this->adminA)->getJson('/api/v1/dispositivos')->assertOk();
        $this->assertSame(['ESP-A'], $lista->json('dispositivos.*.codigo'));
        $lista->assertJsonPath('dispositivos.0.instalacao_ativa.lixeira.codigo', $this->lixeiraA->codigo);

        // Etapa 24 (invertido): o superadmin não lista nem consulta dispositivos (antes: via os dois).
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson('/api/v1/dispositivos'), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson("/api/v1/dispositivos/{$b->id}"), 403, 'acesso_negado');

        $outra = $this->como($this->adminA)->getJson("/api/v1/dispositivos/{$b->id}");
        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->como($this->adminA)->getJson('/api/v1/dispositivos/999999')->getContent(), $outra->getContent());
        $this->assertErroApiSemDetalhes($this->como($this->adminA)->postJson("/api/v1/dispositivos/{$b->id}/token"), 404, 'recurso_nao_encontrado');
        $this->assertSame(self::HASH_SECRETO, $b->fresh()->token_hash);
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/dispositivos'), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/dispositivos/1'), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes($this->daSpa()->postJson('/api/v1/dispositivos', ['codigo' => 'X', 'tipo' => 'real']), 401, 'nao_autenticado');
    }
}
