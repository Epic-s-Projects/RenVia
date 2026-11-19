<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * GET /api/v1/alertas (Etapa 19, docs/api/contrato-consultas.md §6). Só a listagem: o reconhecimento
 * tem teste próprio (ReconhecerAlertaTest) e não existe resolução manual. Relógio congelado em
 * 2026-11-03T14:00:00Z.
 */
class AlertasListagemTest extends TestCase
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

    private function alertas(string $consulta = ''): TestResponse
    {
        return $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/alertas'.$consulta);
    }

    private function ids(TestResponse $resposta): array
    {
        return $resposta->json('alertas.*.id');
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/alertas'), 401, 'nao_autenticado');
    }

    // ---- o dashboard abre sem nenhum alerta aberto ---------------------------------------------------------

    /** Hoje há 244 episódios, todos resolvidos: a API precisa funcionar com a lista de ativos vazia. */
    public function test_so_alertas_resolvidos_a_lista_de_abertos_e_vazia_e_nao_e_erro(): void
    {
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-5 hours'), $this->antes('-4 hours'));
        $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-5 hours'), $this->antes('-4 hours'));

        $abertos = $this->alertas('?situacao=aberto')->assertOk();

        $this->assertSame([], $abertos->json('alertas'));
        $this->assertSame(
            ['pagina' => 1, 'por_pagina' => 20, 'total' => 0, 'ultima_pagina' => 1],
            $abertos->json('paginacao'),
        );
        // O histórico, por outro lado, inclui os episódios encerrados.
        $this->assertSame(2, $this->alertas()->assertOk()->json('paginacao.total'));
    }

    public function test_banco_sem_nenhum_alerta_responde_lista_vazia_com_200(): void
    {
        foreach (['', '?situacao=aberto', '?situacao=resolvido'] as $consulta) {
            $resposta = $this->alertas($consulta)->assertOk();
            $this->assertSame([], $resposta->json('alertas'), $consulta);
            $this->assertSame(0, $resposta->json('paginacao.total'), $consulta);
        }
    }

    // ---- formato -----------------------------------------------------------------------------------------

    public function test_formato_de_um_episodio_resolvido_e_de_um_aberto(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $resolvido = $this->alerta($this->lixeiraA, 'nivel_critico', '2026-11-03T08:00:00Z', '2026-11-03T09:30:00Z', 91.5);
        $aberto = $this->alerta($this->lixeiraA, 'nivel_atencao', '2026-11-03T12:00:00Z', null, 72.0);

        $resposta = $this->alertas()->assertOk();

        $this->assertEquals([
            [
                'id' => $aberto->id, 'tipo' => 'nivel_atencao', 'severidade' => 'atencao', 'estado' => 'aberto',
                'aberto_em' => '2026-11-03T12:00:00.000Z', 'reconhecido_em' => null, 'resolvido_em' => null,
                'motivo_resolucao' => null, 'valor_disparo' => 72.0, 'duracao_s' => null,
                'lixeira' => ['id' => $this->lixeiraA->id, 'codigo' => 'REN-001', 'descricao' => $this->lixeiraA->descricao, 'origem' => 'real'],
            ],
            [
                'id' => $resolvido->id, 'tipo' => 'nivel_critico', 'severidade' => 'critico', 'estado' => 'resolvido',
                'aberto_em' => '2026-11-03T08:00:00.000Z', 'reconhecido_em' => null, 'resolvido_em' => '2026-11-03T09:30:00.000Z',
                'motivo_resolucao' => 'histerese', 'valor_disparo' => 91.5, 'duracao_s' => 5400,
                'lixeira' => ['id' => $this->lixeiraA->id, 'codigo' => 'REN-001', 'descricao' => $this->lixeiraA->descricao, 'origem' => 'real'],
            ],
        ], $resposta->json('alertas'));
    }

    public function test_a_origem_da_lixeira_vem_da_instalacao_ativa_e_e_sem_dispositivo_sem_ela(): void
    {
        $simulada = $this->novaLixeira($this->orgA, 'REN-002');
        $this->dispositivoInstaladoEm($simulada, 'SIM-2', 'simulado');
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-3 hours'));
        $this->alerta($simulada, 'nivel_atencao', $this->antes('-2 hours'));

        $resposta = $this->alertas()->assertOk();

        $this->assertSame(['simulado', 'sem_dispositivo'], $resposta->json('alertas.*.lixeira.origem'));
    }

    // ---- ordem -----------------------------------------------------------------------------------------

    public function test_ordem_e_aberto_em_decrescente_com_desempate_pelo_id(): void
    {
        $velho = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-5 hours'), $this->antes('-4 hours'));
        $empate1 = $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-2 hours'), $this->antes('-1 hour'));
        $empate2 = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'), $this->antes('-1 hour'));
        $novo = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-10 minutes'));

        $esperado = [$novo->id, $empate2->id, $empate1->id, $velho->id];

        for ($vez = 0; $vez < 3; $vez++) {
            $this->assertSame($esperado, $this->ids($this->alertas()));
        }
    }

    // ---- filtros ---------------------------------------------------------------------------------------

    private function cenarioDeFiltros(): array
    {
        $segunda = $this->novaLixeira($this->orgA, 'REN-002');

        return [
            'a_atencao_resolvida' => $this->alerta($this->lixeiraA, 'nivel_atencao', '2026-11-01T10:00:00Z', '2026-11-01T11:00:00Z'),
            'a_critico_resolvido' => $this->alerta($this->lixeiraA, 'nivel_critico', '2026-11-02T10:00:00Z', '2026-11-02T11:00:00Z'),
            'a_atencao_aberta' => $this->alerta($this->lixeiraA, 'nivel_atencao', '2026-11-03T10:00:00Z'),
            'b_critico_aberto' => $this->alerta($segunda, 'nivel_critico', '2026-11-03T11:00:00Z'),
            'segunda' => $segunda,
        ];
    }

    public function test_filtro_por_situacao(): void
    {
        $c = $this->cenarioDeFiltros();

        $this->assertSame([$c['b_critico_aberto']->id, $c['a_atencao_aberta']->id], $this->ids($this->alertas('?situacao=aberto')));
        $this->assertSame([$c['a_critico_resolvido']->id, $c['a_atencao_resolvida']->id], $this->ids($this->alertas('?situacao=resolvido')));
    }

    public function test_filtro_por_tipo_e_por_severidade(): void
    {
        $c = $this->cenarioDeFiltros();

        $this->assertSame([$c['b_critico_aberto']->id, $c['a_critico_resolvido']->id], $this->ids($this->alertas('?tipo=nivel_critico')));
        $this->assertSame([$c['b_critico_aberto']->id, $c['a_critico_resolvido']->id], $this->ids($this->alertas('?severidade=critico')));
        $this->assertSame([$c['a_atencao_aberta']->id, $c['a_atencao_resolvida']->id], $this->ids($this->alertas('?severidade=atencao')));
        $this->assertSame([], $this->ids($this->alertas('?tipo=dispositivo_silencioso')));
    }

    public function test_filtro_por_lixeira(): void
    {
        $c = $this->cenarioDeFiltros();

        $this->assertSame([$c['b_critico_aberto']->id], $this->ids($this->alertas('?lixeira_id='.$c['segunda']->id)));
        $this->assertSame(3, $this->alertas('?lixeira_id='.$this->lixeiraA->id)->json('paginacao.total'));
    }

    /** O período filtra aberto_em, [de, ate): "de" inclusive, "ate" exclusivo. */
    public function test_filtro_por_periodo_sobre_aberto_em(): void
    {
        $c = $this->cenarioDeFiltros();

        $apenasODiaDois = $this->alertas('?de=2026-11-02T10:00:00Z&ate=2026-11-03T10:00:00Z');
        $this->assertSame([$c['a_critico_resolvido']->id], $this->ids($apenasODiaDois));

        $this->assertSame(
            [$c['b_critico_aberto']->id, $c['a_atencao_aberta']->id],
            $this->ids($this->alertas('?de=2026-11-03T10:00:00Z')),
        );
    }

    public function test_filtros_combinados(): void
    {
        $c = $this->cenarioDeFiltros();

        $this->assertSame(
            [$c['a_atencao_aberta']->id],
            $this->ids($this->alertas('?situacao=aberto&tipo=nivel_atencao&lixeira_id='.$this->lixeiraA->id.'&de=2026-11-03T00:00:00Z')),
        );
        $this->assertSame([], $this->ids($this->alertas('?situacao=resolvido&severidade=critico&lixeira_id='.$c['segunda']->id)));
    }

    public function test_filtros_invalidos_dao_422_no_formato_do_contrato(): void
    {
        foreach ([
            'tipo=outro', 'severidade=grave', 'situacao=talvez', 'lixeira_id=abc', 'lixeira_id=0',
            'de=ontem', 'ate=2026-02-30T00:00:00Z', 'de=2026-11-03T10:00:00Z&ate=2026-11-03T10:00:00Z',
        ] as $consulta) {
            $corpo = $this->assertErroApi($this->alertas('?'.$consulta), 422, 'validacao_falhou');
            $this->assertNotEmpty(get_object_vars($corpo->erro->detalhes), $consulta);
        }
    }

    // ---- paginação -------------------------------------------------------------------------------------

    public function test_paginacao_e_limites(): void
    {
        for ($i = 1; $i <= 25; $i++) {
            $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes("-{$i} hours"), $this->antes('-'.($i - 1).' hours'));
        }

        $pagina2 = $this->alertas('?por_pagina=10&pagina=2')->assertOk();
        $this->assertCount(10, $pagina2->json('alertas'));
        $this->assertSame(
            ['pagina' => 2, 'por_pagina' => 10, 'total' => 25, 'ultima_pagina' => 3],
            $pagina2->json('paginacao'),
        );

        $this->assertSame(100, $this->alertas('?por_pagina=100')->assertOk()->json('paginacao.por_pagina'));
        foreach (['por_pagina=101', 'por_pagina=0', 'pagina=0', 'pagina=x'] as $consulta) {
            $this->assertErroApi($this->alertas('?'.$consulta), 422, 'validacao_falhou');
        }
    }

    // ---- isolamento ------------------------------------------------------------------------------------

    /** Etapa 24 (invertido): o superadmin não vê os alertas de nenhuma organização (403). */
    public function test_alertas_de_b_nunca_aparecem_para_a_e_o_superadmin_nao_ve_nenhum(): void
    {
        $deA = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'));
        $deB = $this->alerta($this->lixeiraB, 'nivel_critico', $this->antes('-1 hour'));

        $this->assertSame([$deA->id], $this->ids($this->alertas()));
        $this->assertSame(
            [$deB->id],
            $this->ids($this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson('/api/v1/alertas')),
        );
        $this->novaRequisicao()->actingAs($this->superadmin, 'web')->getJson('/api/v1/alertas')
            ->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado')->assertJsonMissingPath('alertas');
        $this->novaRequisicao()->actingAs($this->superadmin, 'web')->getJson('/api/v1/alertas?situacao=aberto')
            ->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado');
        $this->assertSame(
            [$deA->id],
            $this->ids($this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson('/api/v1/alertas')),
        );
    }

    /**
     * O filtro lixeira_id é uma INTERSEÇÃO com o scope, não um atalho para fora dele: o id de uma
     * lixeira de outra organização devolve lista vazia, idêntica à de um id que não existe (um 404
     * ou 403 aqui revelaria que a lixeira existe).
     */
    public function test_filtro_por_lixeira_de_outra_organizacao_e_identico_a_lixeira_inexistente(): void
    {
        $this->alerta($this->lixeiraB, 'nivel_critico', $this->antes('-1 hour'));

        $deOutra = $this->alertas('?lixeira_id='.$this->lixeiraB->id)->assertOk();
        $inexistente = $this->alertas('?lixeira_id=999999')->assertOk();

        $this->assertSame([], $deOutra->json('alertas'));
        $this->assertSame($inexistente->getContent(), $deOutra->getContent());
    }
}
