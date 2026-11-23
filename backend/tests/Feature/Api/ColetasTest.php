<?php

namespace Tests\Feature\Api;

use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Usuario;
use App\Services\ColetaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Coletas manuais: POST e GET /api/v1/lixeiras/{id}/coletas (Etapa 20). Relógio congelado em
 * 2026-11-03T14:00:00Z.
 */
class ColetasTest extends TestCase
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

    private function registrar(Usuario $usuario, Lixeira|int $lixeira, array $corpo = []): TestResponse
    {
        $id = $lixeira instanceof Lixeira ? $lixeira->id : $lixeira;

        return $this->outroNavegador()->actingAs($usuario, 'web')->postJson("/api/v1/lixeiras/{$id}/coletas", $corpo);
    }

    private function listar(Usuario $usuario, Lixeira|int $lixeira, string $consulta = ''): TestResponse
    {
        $id = $lixeira instanceof Lixeira ? $lixeira->id : $lixeira;

        return $this->outroNavegador()->actingAs($usuario, 'web')->getJson("/api/v1/lixeiras/{$id}/coletas{$consulta}");
    }

    private function comLeituras(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A');
        $this->leitura($instalacao, $this->antes('-30 minutes'), 80);
        $this->leitura($instalacao, $this->antes('-15 minutes'), 92, ['peso_kg' => '4.250']);
    }

    // ---- registro --------------------------------------------------------------------------------

    public function test_operador_registra_coleta_manual_com_snapshot_da_ultima_leitura(): void
    {
        $this->comLeituras();

        $resposta = $this->registrar($this->operadorA, $this->lixeiraA)->assertCreated();

        $resposta->assertExactJson(['coleta' => [
            'id' => $resposta->json('coleta.id'),
            'lixeira_id' => $this->lixeiraA->id,
            'origem' => 'manual',
            'ocorrida_em' => '2026-11-03T14:00:00.000Z',
            'ocupacao_antes' => 92,
            'peso_antes_kg' => 4.25,
            'usuario' => ['id' => $this->operadorA->id, 'name' => $this->operadorA->name],
            'evento_id' => null,
            'registrada_em' => '2026-11-03T14:00:00.000Z',
        ]]);

        $linha = DB::table('coletas')->sole();
        $this->assertSame('manual', $linha->origem);
        $this->assertSame($this->operadorA->id, (int) $linha->usuario_id);
        $this->assertNull($linha->evento_id);
        $this->assertNull($linha->tag_rfid_uid);
    }

    public function test_snapshot_usa_a_ultima_leitura_ate_ocorrida_em_entre_todas_as_instalacoes(): void
    {
        $antiga = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO'), $this->lixeiraA, $this->antes('-10 days'), $this->antes('-2 hours'));
        $this->leitura($antiga, $this->antes('-3 hours'), 71);
        $this->comLeituras();

        // Coleta às 13:00: a última leitura até ali é a da instalação ANTIGA (-3 h, 71 %).
        $this->registrar($this->adminA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:00:00Z'])
            ->assertCreated()
            ->assertJsonPath('coleta.ocupacao_antes', 71)
            ->assertJsonPath('coleta.ocorrida_em', '2026-11-03T13:00:00.000Z')
            ->assertJsonPath('coleta.peso_antes_kg', null);
    }

    public function test_sem_leitura_ate_o_instante_responde_422_sem_leitura_e_nao_grava(): void
    {
        $this->assertErroApiSemDetalhes($this->registrar($this->operadorA, $this->lixeiraA), 422, 'sem_leitura');

        $this->comLeituras();
        // Antes da primeira leitura (-30 min) também não há snapshot.
        $this->assertErroApiSemDetalhes(
            $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:00:00Z']),
            422, 'sem_leitura',
        );
        $this->assertSame(0, DB::table('coletas')->count());
    }

    // ---- alertas ---------------------------------------------------------------------------------

    public function test_coleta_resolve_os_alertas_abertos_ate_ela_com_motivo_coleta(): void
    {
        $this->comLeituras();
        $atencao = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'));
        $critico = $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-1 hour'));
        $resolvido = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-9 hours'), $this->antes('-8 hours'));
        $deOutraLixeira = $this->alerta($this->lixeiraB, 'nivel_atencao', $this->antes('-2 hours'));

        $this->registrar($this->operadorA, $this->lixeiraA)->assertCreated();

        foreach ([$atencao, $critico] as $alerta) {
            $alerta->refresh();
            $this->assertSame('coleta', $alerta->motivo_resolucao);
            $this->assertSame('2026-11-03 14:00:00', $alerta->resolvido_em->utc()->format('Y-m-d H:i:s'));
        }

        $this->assertSame('histerese', $resolvido->fresh()->motivo_resolucao);
        $this->assertNull($deOutraLixeira->fresh()->resolvido_em);
    }

    public function test_alerta_aberto_depois_da_coleta_continua_aberto(): void
    {
        $this->comLeituras();
        $depois = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-5 minutes'));

        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:50:00Z'])->assertCreated();

        $this->assertNull($depois->fresh()->resolvido_em);
    }

    public function test_alerta_reconhecido_depois_do_instante_da_coleta_fecha_sem_violar_o_check(): void
    {
        $this->comLeituras();
        $alerta = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'));
        DB::table('alertas')->where('id', $alerta->id)->update(['reconhecido_em' => $this->antes('-5 minutes')]);

        // Coleta registrada com atraso, às 13:50, antes do reconhecimento (13:55).
        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:50:00Z'])->assertCreated();

        $this->assertTrue(DB::selectOne(
            "SELECT resolvido_em = '2026-11-03T13:55:00Z'::timestamptz AS ok, motivo_resolucao FROM alertas WHERE id = ?",
            [$alerta->id],
        )->ok);
    }

    // ---- deduplicação (CLAUDE.md §11.5) ------------------------------------------------------------

    public function test_segunda_coleta_dentro_da_janela_devolve_a_existente_com_200(): void
    {
        $this->comLeituras();

        $primeira = $this->registrar($this->operadorA, $this->lixeiraA)->assertCreated();
        $this->travel(ColetaService::JANELA_DEDUPLICACAO_S)->seconds();
        $repetida = $this->registrar($this->adminA, $this->lixeiraA)->assertOk();

        $this->assertSame($primeira->json('coleta'), $repetida->json('coleta'));
        $this->assertSame(1, DB::table('coletas')->count());
    }

    public function test_coleta_fora_da_janela_e_nova(): void
    {
        $this->comLeituras();

        $this->registrar($this->operadorA, $this->lixeiraA)->assertCreated();
        $this->travel(ColetaService::JANELA_DEDUPLICACAO_S + 1)->seconds();
        // Etapa 35: entre duas coletas precisa existir uma medição nova (senão a ocupação "antes" da 2ª é desconhecida).
        $this->leitura(Instalacao::where('lixeira_id', $this->lixeiraA->id)->firstOrFail(), '2026-11-03T14:00:30Z', 50);
        $this->registrar($this->operadorA, $this->lixeiraA)->assertCreated();

        $this->assertSame(2, DB::table('coletas')->count());
    }

    public function test_janela_compara_ocorrida_em_e_nao_o_instante_do_pedido(): void
    {
        $this->comLeituras();

        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:58:00Z'])->assertCreated();
        // Pedido 2 min depois, mas descrevendo o mesmo esvaziamento (13:58:30): é duplicata.
        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:58:30.000Z'])->assertOk();

        $this->assertSame(1, DB::table('coletas')->count());
    }

    // ---- validação ---------------------------------------------------------------------------------

    public function test_campos_definidos_pelo_servidor_sao_proibidos(): void
    {
        $this->comLeituras();

        foreach (['origem' => 'rfid', 'usuario_id' => $this->adminA->id, 'ocupacao_antes' => 10, 'tag_rfid_uid' => 'X', 'evento_id' => 1] as $campo => $valor) {
            $corpo = $this->assertErroApi($this->registrar($this->operadorA, $this->lixeiraA, [$campo => $valor]), 422, 'validacao_falhou');
            $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        }

        $this->assertSame(0, DB::table('coletas')->count());
    }

    public function test_ocorrida_em_fora_da_faixa_ou_mal_formatada_responde_422(): void
    {
        $this->comLeituras();

        foreach (['2026-11-03T14:05:00.001Z', '2026-10-04T13:59:59Z', '2026-11-03 13:00:00', '2026-11-03T13:00:00+00:00'] as $valor) {
            $this->assertErroApi($this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => $valor]), 422, 'validacao_falhou');
        }

        // Limites inclusivos: exatamente 5 min à frente é aceito.
        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T14:05:00Z'])->assertCreated();
    }

    // ---- isolamento e autenticação ---------------------------------------------------------------------

    public function test_lixeira_de_outra_organizacao_responde_404_identico_a_inexistente(): void
    {
        $instalacaoB = $this->dispositivoInstaladoEm($this->lixeiraB, 'ESP-B');
        $this->leitura($instalacaoB, $this->antes('-15 minutes'), 50);

        $outra = $this->registrar($this->operadorA, $this->lixeiraB);
        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->registrar($this->operadorA, 999999)->getContent(), $outra->getContent());

        $this->assertErroApiSemDetalhes($this->listar($this->adminA, $this->lixeiraB), 404, 'recurso_nao_encontrado');
        $this->assertSame(0, DB::table('coletas')->count());

        // Etapa 24 (invertido): o superadmin não registra nem lista coletas de nenhuma organização.
        $this->registrar($this->superadmin, $this->lixeiraB)->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado');
        $this->listar($this->superadmin, $this->lixeiraB)->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado');
        $this->assertSame(0, DB::table('coletas')->count());
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->postJson("/api/v1/lixeiras/{$this->lixeiraA->id}/coletas"), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/coletas"), 401, 'nao_autenticado');
    }

    // ---- histórico ---------------------------------------------------------------------------------------

    public function test_historico_em_ordem_decrescente_paginado_e_sem_dados_sensiveis(): void
    {
        $this->comLeituras();
        $this->operadorA->forceFill(['tag_rfid_uid' => 'TAG-SECRETA'])->save();

        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:50:00Z'])->assertCreated();
        $this->leitura(Instalacao::where('lixeira_id', $this->lixeiraA->id)->firstOrFail(), '2026-11-03T13:52:00Z', 40); // medição entre as duas coletas (Etapa 35)
        $this->registrar($this->operadorA, $this->lixeiraA, ['ocorrida_em' => '2026-11-03T13:55:00Z'])->assertCreated();
        DB::table('coletas')->where('ocorrida_em', '2026-11-03T13:55:00Z')->update(['tag_rfid_uid' => 'TAG-NA-COLETA']);

        $resposta = $this->listar($this->operadorA, $this->lixeiraA, '?por_pagina=1')->assertOk();

        $this->assertSame(['2026-11-03T13:55:00.000Z'], $resposta->json('coletas.*.ocorrida_em'));
        $this->assertSame(['pagina' => 1, 'por_pagina' => 1, 'total' => 2, 'ultima_pagina' => 2], $resposta->json('paginacao'));

        $bruto = $resposta->getContent();
        // (O "name" dos usuários de teste contém o e-mail, então a checagem é pela CHAVE "email".)
        foreach (['TAG-SECRETA', 'TAG-NA-COLETA', 'tag_rfid_uid', '"email"'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $bruto);
        }

        $this->assertErroApi($this->listar($this->operadorA, $this->lixeiraA, '?por_pagina=101'), 422, 'validacao_falhou');
    }
}
