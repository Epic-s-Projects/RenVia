<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * GET /api/v1/lixeiras/{id}/leituras (Etapa 19, docs/api/contrato-consultas.md §5).
 * Relógio congelado em 2026-11-03T14:00:00Z. Período padrão: as últimas 24 h.
 */
class LeiturasHistoricoTest extends TestCase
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

    private function historico(string $consulta = '', ?int $lixeiraId = null): TestResponse
    {
        $id = $lixeiraId ?? $this->lixeiraA->id;

        return $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$id}/leituras".$consulta);
    }

    /** Ids das leituras na ordem da resposta. */
    private function ids(TestResponse $resposta): array
    {
        return $resposta->json('leituras.*.id');
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes(
            $this->daSpa()->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/leituras"), 401, 'nao_autenticado'
        );
    }

    // ---- formato: bruto x derivado, UTC ----------------------------------------------------------------

    public function test_cada_leitura_separa_dado_bruto_de_dado_derivado_e_traz_o_dispositivo(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $id = $this->leitura($instalacao, '2026-11-03T13:30:00.123456Z', 40, [
            'recebido_em' => '2026-11-03T13:31:00.000000Z',
            'distancia_mm' => 164, 'distancia_desvio_mm' => 3, 'leituras_rejeitadas' => 1,
            'peso_raw' => 600, 'temperatura_c' => '24.5', 'peso_kg' => '1.234', 'rssi' => -70,
        ]);

        $resposta = $this->historico()->assertOk();

        $this->assertEquals([[
            'id' => $id,
            // O banco guarda microssegundos (.123456); a saída trunca para milissegundos.
            'medido_em' => '2026-11-03T13:30:00.123Z',
            'recebido_em' => '2026-11-03T13:31:00.000Z',
            'instalacao_id' => $instalacao->id,
            'dispositivo' => ['id' => $instalacao->dispositivo_id, 'codigo' => 'ESP-A', 'tipo' => 'real'],
            'bruto' => [
                'distancia_mm' => 164, 'distancia_desvio_mm' => 3, 'leituras_rejeitadas' => 1,
                'peso_raw' => 600, 'temperatura_c' => 24.5, 'rssi' => -70,
            ],
            'derivado' => ['ocupacao_pct' => 40, 'peso_kg' => 1.234],
        ]], $resposta->json('leituras'));
    }

    public function test_todos_os_instantes_saem_em_utc_com_milissegundos_e_z(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', $this->antes('-1 minute'));
        $this->leitura($instalacao, $this->antes('-5 minutes'), 40);

        $corpo = $this->historico()->assertOk()->json();
        $instantes = [
            $corpo['leituras'][0]['medido_em'], $corpo['leituras'][0]['recebido_em'],
            $corpo['periodo']['de'], $corpo['periodo']['ate'],
        ];

        foreach ($instantes as $instante) {
            $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $instante);
        }
    }

    // ---- ordem: medido_em, nunca recebido_em nem id ----------------------------------------------------

    public function test_ordem_padrao_e_a_mais_recente_primeiro_e_asc_inverte(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $a = $this->leitura($instalacao, $this->antes('-3 hours'));
        $b = $this->leitura($instalacao, $this->antes('-2 hours'));
        $c = $this->leitura($instalacao, $this->antes('-1 hour'));

        $this->assertSame([$c, $b, $a], $this->ids($this->historico()));
        $this->assertSame([$c, $b, $a], $this->ids($this->historico('?ordem=desc')));
        $this->assertSame([$a, $b, $c], $this->ids($this->historico('?ordem=asc')));
        $this->assertSame('asc', $this->historico('?ordem=asc')->json('ordem'));
    }

    /**
     * A leitura retroativa (regra c da Etapa 17) chega agora, com id MAIOR e recebido_em recente, mas
     * foi medida há 3 horas. No histórico ela é a 2ª, não a 1ª: ordenar por id ou recebido_em
     * colocaria a leitura de 95 % no topo de uma lixeira que está em 40 %.
     */
    public function test_leitura_retroativa_nao_vai_para_o_topo_do_historico(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $atual = $this->leitura($instalacao, $this->antes('-10 minutes'), 40, ['recebido_em' => $this->antes('-10 minutes')]);
        $retroativa = $this->leitura($instalacao, $this->antes('-3 hours'), 95, ['recebido_em' => self::AGORA_CONSULTA]);

        $resposta = $this->historico();

        $this->assertSame([$atual, $retroativa], $this->ids($resposta));
        $this->assertSame(40, $resposta->json('leituras.0.derivado.ocupacao_pct'));
        $this->assertSame([$retroativa, $atual], $this->ids($this->historico('?ordem=asc')));
    }

    public function test_empate_de_medido_em_e_desempatado_pelo_id_de_forma_deterministica(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $instante = $this->antes('-1 hour');
        $primeira = $this->leitura($instalacao, $instante, 10);
        $segunda = $this->leitura($instalacao, $instante, 20);
        $terceira = $this->leitura($instalacao, $instante, 30);

        for ($vez = 0; $vez < 3; $vez++) {
            $this->assertSame([$terceira, $segunda, $primeira], $this->ids($this->historico()));
            $this->assertSame([$primeira, $segunda, $terceira], $this->ids($this->historico('?ordem=asc')));
        }
    }

    /** Com empate de medido_em na fronteira entre páginas, cada leitura aparece UMA vez: sem repetir nem pular. */
    public function test_paginando_um_a_um_com_empate_cada_leitura_aparece_exatamente_uma_vez(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $empatadas = $this->antes('-1 hour');
        $esperadas = [
            $this->leitura($instalacao, $this->antes('-30 minutes')),
            $this->leitura($instalacao, $empatadas),
            $this->leitura($instalacao, $empatadas),
            $this->leitura($instalacao, $empatadas),
            $this->leitura($instalacao, $this->antes('-2 hours')),
        ];

        $vistas = [];
        for ($pagina = 1; $pagina <= 5; $pagina++) {
            $vistas = array_merge($vistas, $this->ids($this->historico("?por_pagina=1&pagina={$pagina}")));
        }

        $this->assertCount(5, $vistas);
        $this->assertSame([], array_diff($esperadas, $vistas));
        $this->assertSame($vistas, array_values(array_unique($vistas)), 'leitura repetida entre páginas');
    }

    // ---- instalações históricas --------------------------------------------------------------------------

    public function test_lixeira_que_trocou_de_esp32_traz_as_leituras_das_duas_instalacoes_com_o_dispositivo_certo(): void
    {
        $antiga = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real'), $this->lixeiraA, $this->antes('-30 days'), $this->antes('-5 hours'));
        $nova = $this->dispositivoInstaladoEm($this->lixeiraA, 'SIM-NOVO', 'simulado');

        $daAntiga1 = $this->leitura($antiga, $this->antes('-8 hours'), 20);
        $daNova1 = $this->leitura($nova, $this->antes('-4 hours'), 30);
        $daAntiga2 = $this->leitura($antiga, $this->antes('-6 hours'), 25);
        $daNova2 = $this->leitura($nova, $this->antes('-1 hour'), 35);

        $resposta = $this->historico('?ordem=asc&de=2026-11-03T00:00:00Z')->assertOk();

        // Intercalado por medido_em, e cada leitura com o dispositivo da SUA instalação.
        $this->assertSame([$daAntiga1, $daAntiga2, $daNova1, $daNova2], $this->ids($resposta));
        $this->assertSame(
            ['ESP-VELHO', 'ESP-VELHO', 'SIM-NOVO', 'SIM-NOVO'],
            $resposta->json('leituras.*.dispositivo.codigo'),
        );
        $this->assertSame(['real', 'real', 'simulado', 'simulado'], $resposta->json('leituras.*.dispositivo.tipo'));
        $this->assertSame(
            [$antiga->id, $antiga->id, $nova->id, $nova->id],
            $resposta->json('leituras.*.instalacao_id'),
        );
        $this->assertSame(4, $resposta->json('paginacao.total'));
    }

    // ---- período ---------------------------------------------------------------------------------------

    public function test_sem_parametros_o_periodo_e_as_ultimas_24_horas(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $dentro = $this->leitura($instalacao, $this->antes('-23 hours'));
        $this->leitura($instalacao, $this->antes('-25 hours'));

        $resposta = $this->historico()->assertOk();

        $this->assertSame([$dentro], $this->ids($resposta));
        $this->assertSame(
            ['de' => '2026-11-02T14:00:00.000Z', 'ate' => '2026-11-03T14:00:00.000Z'],
            $resposta->json('periodo'),
        );
    }

    /** [de, ate): "de" inclusive, "ate" exclusivo, para duas janelas seguidas não repetirem a fronteira. */
    public function test_periodo_e_inclusivo_em_de_e_exclusivo_em_ate_com_precisao_de_milissegundos(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $antes = $this->leitura($instalacao, '2026-11-03T10:00:00.499Z');
        $noDe = $this->leitura($instalacao, '2026-11-03T10:00:00.500Z');
        $dentro = $this->leitura($instalacao, '2026-11-03T11:00:00.000Z');
        $noAte = $this->leitura($instalacao, '2026-11-03T12:00:00.500Z');
        $this->leitura($instalacao, '2026-11-03T12:00:00.501Z');

        $resposta = $this->historico('?de=2026-11-03T10:00:00.500Z&ate=2026-11-03T12:00:00.500Z&ordem=asc')->assertOk();

        $this->assertSame([$noDe, $dentro], $this->ids($resposta));
        $this->assertNotContains($antes, $this->ids($resposta));
        $this->assertNotContains($noAte, $this->ids($resposta));
    }

    /** O "periodo" devolvido pode ser reenviado nas próximas páginas e a lista não anda. */
    public function test_o_periodo_devolvido_pode_ser_reenviado_e_da_o_mesmo_resultado(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        foreach (['-5 minutes', '-2 hours', '-10 hours'] as $quando) {
            $this->leitura($instalacao, $this->antes($quando));
        }

        $primeira = $this->historico()->assertOk();
        $periodo = $primeira->json('periodo');
        $segunda = $this->historico('?de='.$periodo['de'].'&ate='.$periodo['ate'])->assertOk();

        $this->assertSame($this->ids($primeira), $this->ids($segunda));
        $this->assertSame($periodo, $segunda->json('periodo'));
    }

    public function test_so_o_de_informado_vai_ate_agora_e_so_o_ate_pega_as_24_horas_anteriores(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $recente = $this->leitura($instalacao, $this->antes('-1 hour'));
        $antigo = $this->leitura($instalacao, $this->antes('-3 days'));

        $this->assertSame([$recente], $this->ids($this->historico('?de=2026-11-02T14:00:00Z')));
        $this->assertSame([$antigo], $this->ids($this->historico('?ate=2026-11-01T14:00:00Z&de=2026-10-31T14:00:00Z')));
        $so_ate = $this->historico('?ate=2026-11-01T14:00:00Z')->assertOk();
        $this->assertSame('2026-10-31T14:00:00.000Z', $so_ate->json('periodo.de'));
    }

    public function test_periodo_de_exatamente_31_dias_e_aceito(): void
    {
        $this->historico('?de=2026-10-03T00:00:00Z&ate=2026-11-03T00:00:00Z')->assertOk();
    }

    public function test_periodos_invalidos_dao_422_no_formato_do_contrato(): void
    {
        $casos = [
            'de depois de ate' => ['?de=2026-11-03T10:00:00Z&ate=2026-11-03T09:00:00Z', 'de'],
            'de igual a ate' => ['?de=2026-11-03T10:00:00Z&ate=2026-11-03T10:00:00Z', 'de'],
            'mais de 31 dias' => ['?de=2026-10-03T00:00:00Z&ate=2026-11-03T00:00:00.001Z', 'ate'],
            'só de, mais de 31 dias atrás' => ['?de=2026-09-01T00:00:00Z', 'ate'],
            'sem o Z' => ['?de=2026-11-03T10:00:00', 'de'],
            'com offset' => ['?de=2026-11-03T10:00:00%2B00:00', 'de'],
            'data inexistente' => ['?de=2026-02-30T10:00:00Z', 'de'],
            'texto' => ['?ate=ontem', 'ate'],
            'microssegundos' => ['?de=2026-11-03T10:00:00.123456Z', 'de'],
            'ordem inválida' => ['?ordem=cima', 'ordem'],
        ];

        foreach ($casos as $nome => [$consulta, $campo]) {
            $corpo = $this->assertErroApi($this->historico($consulta), 422, 'validacao_falhou');
            $this->assertArrayHasKey($campo, get_object_vars($corpo->erro->detalhes), $nome);
        }
    }

    // ---- paginação -------------------------------------------------------------------------------------

    public function test_paginacao_com_total_e_limites(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        for ($i = 1; $i <= 7; $i++) {
            $this->leitura($instalacao, $this->antes("-{$i} hours"));
        }

        $pagina2 = $this->historico('?por_pagina=3&pagina=2')->assertOk();

        $this->assertCount(3, $pagina2->json('leituras'));
        $this->assertSame(
            ['pagina' => 2, 'por_pagina' => 3, 'total' => 7, 'ultima_pagina' => 3],
            $pagina2->json('paginacao'),
        );
        $this->assertCount(1, $this->historico('?por_pagina=3&pagina=3')->json('leituras'));
        $this->assertSame([], $this->historico('?por_pagina=3&pagina=4')->assertOk()->json('leituras'));
    }

    public function test_por_pagina_maximo_e_500_e_acima_disso_e_422_nunca_ajuste_silencioso(): void
    {
        $this->assertSame(50, $this->historico()->json('paginacao.por_pagina'));
        $this->assertSame(500, $this->historico('?por_pagina=500')->assertOk()->json('paginacao.por_pagina'));

        foreach (['por_pagina=501', 'por_pagina=0', 'por_pagina=-5', 'por_pagina=muitas', 'pagina=0', 'pagina=1.5'] as $consulta) {
            $this->assertErroApi($this->historico('?'.$consulta), 422, 'validacao_falhou');
        }
    }

    // ---- sem dados -------------------------------------------------------------------------------------

    public function test_lixeira_sem_leituras_devolve_lista_vazia_com_200(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');

        $resposta = $this->historico()->assertOk();

        $this->assertSame([], $resposta->json('leituras'));
        $this->assertSame(
            ['pagina' => 1, 'por_pagina' => 50, 'total' => 0, 'ultima_pagina' => 1],
            $resposta->json('paginacao'),
        );
    }

    public function test_lixeira_que_nunca_teve_instalacao_devolve_lista_vazia_com_200(): void
    {
        $resposta = $this->historico()->assertOk();

        $this->assertSame([], $resposta->json('leituras'));
        $this->assertSame(0, $resposta->json('paginacao.total'));
    }

    // ---- isolamento ------------------------------------------------------------------------------------

    public function test_historico_de_lixeira_de_outra_organizacao_e_404_identico_a_id_inexistente(): void
    {
        $instalacaoB = $this->dispositivoInstaladoEm($this->lixeiraB, 'ESP-B', 'real');
        $this->leitura($instalacaoB, $this->antes('-1 hour'));

        $deOutra = $this->historico('', $this->lixeiraB->id);
        $this->assertErroApiSemDetalhes($deOutra, 404, 'recurso_nao_encontrado');

        $inexistente = $this->historico('', 999999);
        $this->assertSame($inexistente->getContent(), $deOutra->getContent());
    }

    /** Etapa 24 (invertido): o superadmin não consulta o histórico de nenhuma lixeira (403). */
    public function test_leituras_de_b_nunca_aparecem_no_historico_de_a_e_o_superadmin_nao_ve_nenhuma(): void
    {
        $instalacaoA = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $instalacaoB = $this->dispositivoInstaladoEm($this->lixeiraB, 'ESP-B', 'real');
        $deA = $this->leitura($instalacaoA, $this->antes('-1 hour'), 10);
        $deB = $this->leitura($instalacaoB, $this->antes('-1 hour'), 90);

        $this->assertSame([$deA], $this->ids($this->historico()));

        $super = fn (int $lixeiraId) => $this->novaRequisicao()->actingAs($this->superadmin, 'web')
            ->getJson("/api/v1/lixeiras/{$lixeiraId}/leituras");
        $this->assertNotSame($deA, $deB);
        foreach ([$this->lixeiraA->id, $this->lixeiraB->id] as $lixeiraId) {
            $super($lixeiraId)->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado')->assertJsonMissingPath('leituras');
        }
    }

    public function test_operador_ve_o_historico_da_propria_organizacao(): void
    {
        $instalacaoA = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $id = $this->leitura($instalacaoA, $this->antes('-1 hour'));

        $resposta = $this->novaRequisicao()->actingAs($this->operadorA, 'web')
            ->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/leituras")->assertOk();

        $this->assertSame([$id], $this->ids($resposta));
    }
}
