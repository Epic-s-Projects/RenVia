<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * GET /api/v1/lixeiras (Etapa 19, docs/api/contrato-consultas.md §3): a primeira tela do dashboard.
 *
 * Cenário: organização A (lixeira REN-001, do seeder) e B (LXB-001), com usuários dos três papéis.
 * O relógio é congelado em 2026-11-03T14:00:00Z.
 */
class LixeirasListagemTest extends TestCase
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

    private function listar(string $consulta = ''): \Illuminate\Testing\TestResponse
    {
        return $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras'.$consulta);
    }

    // ---- quem vê o quê ---------------------------------------------------------------------------------

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson('/api/v1/lixeiras'), 401, 'nao_autenticado');
    }

    /** Etapa 24 (invertido): o superadmin deixou de ver as duas organizações e recebe 403. */
    public function test_cada_papel_ve_so_a_propria_organizacao_e_o_superadmin_nenhuma(): void
    {
        $this->assertSame(['REN-001'], $this->listar()->json('lixeiras.*.codigo'));
        $this->assertSame(['LXB-001'], $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson('/api/v1/lixeiras')->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-001'], $this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson('/api/v1/lixeiras')->json('lixeiras.*.codigo'));
        $this->assertSame(['LXB-001'], $this->novaRequisicao()->actingAs($this->operadorB, 'web')->getJson('/api/v1/lixeiras')->json('lixeiras.*.codigo'));
        $this->novaRequisicao()->actingAs($this->superadmin, 'web')->getJson('/api/v1/lixeiras')
            ->assertForbidden()->assertJsonPath('erro.codigo', 'acesso_negado')->assertJsonMissingPath('lixeiras');
    }

    // ---- formato ---------------------------------------------------------------------------------------

    public function test_formato_do_item_com_dispositivo_leitura_e_estado(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', $this->antes('-10 minutes'));
        $this->leitura($instalacao, $this->antes('-5 minutes'), 40, ['peso_raw' => 1000]);
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));

        $resposta = $this->listar();
        $resposta->assertOk();

        $item = $resposta->json('lixeiras.0');
        $this->assertSame([
            'id', 'codigo', 'descricao', 'ativo', 'organizacao', 'latitude', 'longitude', 'origem', 'dispositivo',
            'ultima_leitura', 'ultima_coleta_em', 'ocupacao_operacional', 'estado', 'alertas_abertos',
        ], array_keys($item));
        $this->assertSame('REN-001', $item['codigo']);
        $this->assertTrue($item['ativo']);
        $this->assertSame(['id' => $this->orgA->id, 'nome' => $this->orgA->nome], $item['organizacao']);
        $this->assertSame('real', $item['origem']);
        $this->assertSame('atencao', $item['estado']);
        $this->assertSame(1, $item['alertas_abertos']);

        $this->assertSame([
            'id' => $instalacao->dispositivo_id, 'codigo' => 'ESP-A', 'tipo' => 'real',
            'ultimo_contato_em' => '2026-11-03T13:50:00.000Z', 'conectividade' => 'online',
        ], $item['dispositivo']);

        $this->assertSame('2026-11-03T13:55:00.000Z', $item['ultima_leitura']['medido_em']);
        $this->assertSame(40, $item['ultima_leitura']['ocupacao_pct']);
        $this->assertNull($item['ultima_leitura']['peso_kg']);
        $this->assertSame('ESP-A', $item['ultima_leitura']['dispositivo']['codigo']);

        $this->assertSame(
            ['pagina' => 1, 'por_pagina' => 20, 'total' => 1, 'ultima_pagina' => 1],
            $resposta->json('paginacao'),
        );
    }

    /**
     * Ajuste da Etapa 25: o mapa lê o ponto de cada lixeira DIRETO da listagem (antes: 1 detalhe por lixeira).
     * Números JSON (nunca texto), o mesmo valor do detalhe, e (0, 0) continua sendo devolvido como está:
     * a sentinela "sem localização" é decisão do frontend, não do servidor.
     */
    public function test_latitude_e_longitude_vem_como_numero_e_iguais_ao_detalhe(): void
    {
        $campus = $this->novaLixeira($this->orgA, 'CAM-001', ['latitude' => '-22.356789', 'longitude' => '-47.384123']);
        $this->novaLixeira($this->orgA, 'CAM-002', ['latitude' => '0.000000', 'longitude' => '-47.384123']);

        $resposta = $this->listar()->assertOk()->json();

        $item = $this->itemDaLista($resposta, 'CAM-001');
        $this->assertIsFloat($item['latitude']);
        $this->assertIsFloat($item['longitude']);
        $this->assertSame(-22.356789, $item['latitude']);
        $this->assertSame(-47.384123, $item['longitude']);

        $this->assertEquals(0, $this->itemDaLista($resposta, 'REN-001')['latitude']);
        $this->assertEquals(0, $this->itemDaLista($resposta, 'REN-001')['longitude']);
        $this->assertEquals(0, $this->itemDaLista($resposta, 'CAM-002')['latitude']);
        $this->assertSame(-47.384123, $this->itemDaLista($resposta, 'CAM-002')['longitude']);

        // O detalhe devolve exatamente o mesmo ponto: o mapa não precisa dele.
        $detalhe = $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson('/api/v1/lixeiras/'.$campus->id)->json('lixeira');
        $this->assertSame($detalhe['latitude'], $item['latitude']);
        $this->assertSame($detalhe['longitude'], $item['longitude']);
    }

    /** O ponto físico de uma organização não aparece na listagem de outra (o scope continua valendo). */
    public function test_coordenadas_de_outra_organizacao_nao_aparecem_na_listagem(): void
    {
        $this->novaLixeira($this->orgB, 'CAM-B01', ['latitude' => '-10.111111', 'longitude' => '-20.222222']);

        $daA = $this->listar()->assertOk();
        $this->assertNotContains('CAM-B01', $daA->json('lixeiras.*.codigo'));
        $this->assertStringNotContainsString('-10.111111', $daA->getContent());
        $this->assertStringNotContainsString('-20.222222', $daA->getContent());

        $daB = $this->novaRequisicao()->actingAs($this->adminB, 'web')->getJson('/api/v1/lixeiras')->assertOk();
        $this->assertSame(-10.111111, $this->itemDaLista($daB->json(), 'CAM-B01')['latitude']);
    }

    public function test_a_ultima_comunicacao_e_a_ultima_medicao_sao_campos_distintos(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', $this->antes('-2 minutes'));
        $this->leitura($instalacao, $this->antes('-3 hours'), 30);

        $item = $this->listar()->json('lixeiras.0');

        $this->assertSame('2026-11-03T13:58:00.000Z', $item['dispositivo']['ultimo_contato_em']);
        $this->assertSame('2026-11-03T11:00:00.000Z', $item['ultima_leitura']['medido_em']);
    }

    // ---- origem: real x simulado x sem dispositivo -------------------------------------------------------

    public function test_origem_real_simulado_e_sem_dispositivo(): void
    {
        $simulada = $this->novaLixeira($this->orgA, 'REN-002');
        $this->novaLixeira($this->orgA, 'REN-003');
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $this->dispositivoInstaladoEm($simulada, 'SIM-002', 'simulado');

        $lista = $this->listar()->json();

        $this->assertSame('real', $this->itemDaLista($lista, 'REN-001')['origem']);
        $this->assertSame('simulado', $this->itemDaLista($lista, 'REN-002')['origem']);

        $semDispositivo = $this->itemDaLista($lista, 'REN-003');
        // Um texto, nunca null: null é falsy no JavaScript e viraria "—" na tela sem ninguém notar.
        $this->assertSame('sem_dispositivo', $semDispositivo['origem']);
        $this->assertNull($semDispositivo['dispositivo']);
    }

    public function test_instalacao_encerrada_nao_conta_como_dispositivo_atual(): void
    {
        $antigo = $this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real');
        $this->instalar($antigo, $this->lixeiraA, $this->antes('-30 days'), $this->antes('-10 days'));

        $item = $this->listar()->json('lixeiras.0');

        $this->assertSame('sem_dispositivo', $item['origem']);
        $this->assertNull($item['dispositivo']);
    }

    // ---- sem dados -------------------------------------------------------------------------------------

    public function test_lixeira_sem_nenhuma_leitura_tem_ultima_leitura_null_e_estado_normal(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');

        $item = $this->listar()->json('lixeiras.0');

        $this->assertNull($item['ultima_leitura']);
        $this->assertSame('normal', $item['estado']);
        $this->assertSame(0, $item['alertas_abertos']);
    }

    public function test_organizacao_sem_lixeiras_devolve_lista_vazia_e_nao_erro(): void
    {
        $organizacaoC = \App\Models\Organizacao::create([
            'nome' => 'Organização C (teste)', 'cnpj' => '33.333.333/0001-91', 'tipo' => 'universidade',
            'email' => 'c@exemplo.invalid', 'telefone' => '(00) 00000-0000', 'cidade' => 'Araras', 'estado' => 'SP',
        ]);
        $adminC = $this->criarUsuario('admin', $organizacaoC, 'admin-c@teste.invalid');

        $resposta = $this->novaRequisicao()->actingAs($adminC, 'web')->getJson('/api/v1/lixeiras');

        $resposta->assertOk();
        $this->assertSame([], $resposta->json('lixeiras'));
        $this->assertSame(
            ['pagina' => 1, 'por_pagina' => 20, 'total' => 0, 'ultima_pagina' => 1],
            $resposta->json('paginacao'),
        );
    }

    // ---- estado derivado dos alertas abertos -------------------------------------------------------------

    public function test_estado_e_derivado_dos_alertas_abertos(): void
    {
        $critica = $this->novaLixeira($this->orgA, 'REN-002');
        $resolvida = $this->novaLixeira($this->orgA, 'REN-003');

        // REN-001: só atenção aberta. REN-002: crítico aberto (aninhado: atenção também). REN-003: só resolvidos.
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'));
        $this->alerta($critica, 'nivel_atencao', $this->antes('-3 hours'));
        $this->alerta($critica, 'nivel_critico', $this->antes('-1 hour'), null, 95.0);
        $this->alerta($resolvida, 'nivel_critico', $this->antes('-5 hours'), $this->antes('-4 hours'));

        $lista = $this->listar()->json();

        $this->assertSame('atencao', $this->itemDaLista($lista, 'REN-001')['estado']);
        $this->assertSame(1, $this->itemDaLista($lista, 'REN-001')['alertas_abertos']);
        $this->assertSame('critico', $this->itemDaLista($lista, 'REN-002')['estado']);
        $this->assertSame(2, $this->itemDaLista($lista, 'REN-002')['alertas_abertos']);
        $this->assertSame('normal', $this->itemDaLista($lista, 'REN-003')['estado']);
        $this->assertSame(0, $this->itemDaLista($lista, 'REN-003')['alertas_abertos']);
    }

    /** Com 244 episódios todos resolvidos, o dashboard abre assim: nada aberto, tudo normal. */
    public function test_so_alertas_resolvidos_a_lista_funciona_e_tudo_e_normal(): void
    {
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-3 hours'), $this->antes('-2 hours'));
        $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-3 hours'), $this->antes('-2 hours'));

        $item = $this->listar()->assertOk()->json('lixeiras.0');

        $this->assertSame('normal', $item['estado']);
        $this->assertSame(0, $item['alertas_abertos']);
    }

    // ---- conectividade ----------------------------------------------------------------------------------

    public function test_conectividade_online_offline_e_nunca_comunicou(): void
    {
        $offline = $this->novaLixeira($this->orgA, 'REN-002');
        $nunca = $this->novaLixeira($this->orgA, 'REN-003');
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-ON', 'real', $this->antes('-44 minutes'));
        $this->dispositivoInstaladoEm($offline, 'ESP-OFF', 'real', $this->antes('-46 minutes'));
        $this->dispositivoInstaladoEm($nunca, 'ESP-NUNCA', 'real', null);

        $lista = $this->listar()->json();

        // 3 x 900 s = 45 min: 44 min ainda é online, 46 min já é offline.
        $this->assertSame('online', $this->itemDaLista($lista, 'REN-001')['dispositivo']['conectividade']);
        $this->assertSame('offline', $this->itemDaLista($lista, 'REN-002')['dispositivo']['conectividade']);
        $this->assertSame('nunca_comunicou', $this->itemDaLista($lista, 'REN-003')['dispositivo']['conectividade']);
        $this->assertNull($this->itemDaLista($lista, 'REN-003')['dispositivo']['ultimo_contato_em']);
    }

    public function test_o_limite_de_offline_acompanha_o_intervalo_de_envio_da_lixeira(): void
    {
        $rapida = $this->novaLixeira($this->orgA, 'REN-002', ['intervalo_envio_s' => 60]);
        // 5 min sem contato: offline para quem envia a cada 60 s (limite 180 s), online para 900 s.
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-LENTO', 'real', $this->antes('-5 minutes'));
        $this->dispositivoInstaladoEm($rapida, 'ESP-RAPIDO', 'real', $this->antes('-5 minutes'));

        $lista = $this->listar()->json();

        $this->assertSame('online', $this->itemDaLista($lista, 'REN-001')['dispositivo']['conectividade']);
        $this->assertSame('offline', $this->itemDaLista($lista, 'REN-002')['dispositivo']['conectividade']);
    }

    // ---- a última leitura: ordem por medido_em ----------------------------------------------------------

    /**
     * O ponto crítico da etapa. A regra (c) da Etapa 17 permite gravar leituras retroativas: uma
     * leitura de 3 horas atrás pode chegar agora, com id MAIOR e recebido_em recente. Ordenar por
     * recebido_em ou por id mostraria 95 % para uma lixeira que está em 40 %.
     */
    public function test_leitura_retroativa_nao_aparece_como_a_mais_recente(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');

        $atual = $this->leitura($instalacao, $this->antes('-10 minutes'), 40, ['recebido_em' => $this->antes('-10 minutes')]);
        $retroativa = $this->leitura($instalacao, $this->antes('-3 hours'), 95, ['recebido_em' => self::AGORA_CONSULTA]);
        $this->assertGreaterThan($atual, $retroativa, 'cenário: a retroativa tem id maior');

        $item = $this->listar()->json('lixeiras.0');

        $this->assertSame($atual, $item['ultima_leitura']['id']);
        $this->assertSame(40, $item['ultima_leitura']['ocupacao_pct']);
    }

    public function test_empate_de_medido_em_desempata_pelo_maior_id_de_forma_deterministica(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $instante = $this->antes('-10 minutes');

        $this->leitura($instalacao, $instante, 10);
        $maisNova = $this->leitura($instalacao, $instante, 20);

        for ($vez = 0; $vez < 3; $vez++) {
            $this->assertSame($maisNova, $this->listar()->json('lixeiras.0.ultima_leitura.id'));
        }
    }

    // ---- troca de ESP32 --------------------------------------------------------------------------------

    /**
     * A lixeira trocou de dispositivo: a instalação nova ainda não mediu nada. A última leitura da
     * LIXEIRA é a do dispositivo antigo, e a resposta diz qual dispositivo mediu (real), enquanto a
     * origem da lixeira hoje é a da instalação ativa (simulado).
     */
    public function test_troca_de_esp32_a_ultima_leitura_pode_ser_da_instalacao_anterior(): void
    {
        $antiga = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real'), $this->lixeiraA, $this->antes('-30 days'), $this->antes('-1 day'));
        $this->leitura($antiga, $this->antes('-2 days'), 60);
        $this->dispositivoInstaladoEm($this->lixeiraA, 'SIM-NOVO', 'simulado');

        $item = $this->listar()->json('lixeiras.0');

        $this->assertSame('simulado', $item['origem']);
        $this->assertSame('SIM-NOVO', $item['dispositivo']['codigo']);
        $this->assertSame(60, $item['ultima_leitura']['ocupacao_pct']);
        $this->assertSame('ESP-VELHO', $item['ultima_leitura']['dispositivo']['codigo']);
        $this->assertSame('real', $item['ultima_leitura']['dispositivo']['tipo']);
    }

    public function test_troca_de_esp32_vence_a_leitura_de_maior_medido_em_entre_as_instalacoes(): void
    {
        $antiga = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real'), $this->lixeiraA, $this->antes('-30 days'), $this->antes('-1 day'));
        $nova = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-NOVO', 'real');

        // A antiga tem o id maior, mas a nova mediu depois.
        $this->leitura($nova, $this->antes('-1 hour'), 35);
        $this->leitura($antiga, $this->antes('-2 days'), 80);

        $item = $this->listar()->json('lixeiras.0');

        $this->assertSame(35, $item['ultima_leitura']['ocupacao_pct']);
        $this->assertSame('ESP-NOVO', $item['ultima_leitura']['dispositivo']['codigo']);
    }

    // ---- filtros ---------------------------------------------------------------------------------------

    private function cenarioDeFiltros(): void
    {
        $atencao = $this->novaLixeira($this->orgA, 'REN-002');
        $critica = $this->novaLixeira($this->orgA, 'REN-003');
        $inativa = $this->novaLixeira($this->orgA, 'REN-004', ['ativo' => false]);

        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $this->dispositivoInstaladoEm($atencao, 'SIM-2', 'simulado');
        $this->dispositivoInstaladoEm($critica, 'SIM-3', 'simulado');
        // REN-004 fica sem instalação ativa.

        $this->alerta($atencao, 'nivel_atencao', $this->antes('-2 hours'));
        $this->alerta($critica, 'nivel_atencao', $this->antes('-3 hours'));
        $this->alerta($critica, 'nivel_critico', $this->antes('-1 hour'));
        $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-9 hours'), $this->antes('-8 hours'));
    }

    public function test_filtro_por_estado(): void
    {
        $this->cenarioDeFiltros();

        $this->assertSame(['REN-003'], $this->listar('?estado=critico')->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-002'], $this->listar('?estado=atencao')->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-001', 'REN-004'], $this->listar('?estado=normal')->json('lixeiras.*.codigo'));
    }

    public function test_filtro_por_origem(): void
    {
        $this->cenarioDeFiltros();

        $this->assertSame(['REN-001'], $this->listar('?origem=real')->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-002', 'REN-003'], $this->listar('?origem=simulado')->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-004'], $this->listar('?origem=sem_dispositivo')->json('lixeiras.*.codigo'));
    }

    public function test_filtro_por_ativo_e_lixeira_inativa_aparece_por_padrao(): void
    {
        $this->cenarioDeFiltros();

        $this->assertSame(['REN-001', 'REN-002', 'REN-003', 'REN-004'], $this->listar()->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-004'], $this->listar('?ativo=false')->json('lixeiras.*.codigo'));
        $this->assertSame(['REN-001', 'REN-002', 'REN-003'], $this->listar('?ativo=true')->json('lixeiras.*.codigo'));
        $this->assertFalse($this->itemDaLista($this->listar()->json(), 'REN-004')['ativo']);
    }

    public function test_filtros_combinados(): void
    {
        $this->cenarioDeFiltros();

        $this->assertSame(['REN-003'], $this->listar('?estado=critico&origem=simulado&ativo=true')->json('lixeiras.*.codigo'));
        $this->assertSame([], $this->listar('?estado=critico&origem=real')->json('lixeiras'));
    }

    public function test_filtro_invalido_responde_422_no_formato_do_contrato(): void
    {
        foreach (['estado=grave', 'origem=virtual', 'ativo=talvez'] as $consulta) {
            $corpo = $this->assertErroApi($this->listar('?'.$consulta), 422, 'validacao_falhou');
            $this->assertNotEmpty(get_object_vars($corpo->erro->detalhes), $consulta);
        }
    }

    // ---- ordenação e paginação -------------------------------------------------------------------------

    public function test_ordenacao_por_codigo_e_paginacao(): void
    {
        for ($i = 2; $i <= 25; $i++) {
            $this->novaLixeira($this->orgA, sprintf('REN-%03d', $i));
        }

        $pagina3 = $this->listar('?por_pagina=10&pagina=3')->assertOk();
        $this->assertSame(['REN-021', 'REN-022', 'REN-023', 'REN-024', 'REN-025'], $pagina3->json('lixeiras.*.codigo'));
        $this->assertSame(
            ['pagina' => 3, 'por_pagina' => 10, 'total' => 25, 'ultima_pagina' => 3],
            $pagina3->json('paginacao'),
        );

        $this->assertSame('REN-001', $this->listar('?por_pagina=10')->json('lixeiras.0.codigo'));
    }

    public function test_pagina_alem_da_ultima_devolve_lista_vazia_com_200(): void
    {
        $resposta = $this->listar('?pagina=9')->assertOk();

        $this->assertSame([], $resposta->json('lixeiras'));
        $this->assertSame(9, $resposta->json('paginacao.pagina'));
        $this->assertSame(1, $resposta->json('paginacao.total'));
    }

    public function test_limites_de_paginacao_dao_422_e_nunca_ajuste_silencioso(): void
    {
        $this->assertSame(100, $this->listar('?por_pagina=100')->assertOk()->json('paginacao.por_pagina'));

        foreach (['por_pagina=101', 'por_pagina=0', 'por_pagina=-1', 'por_pagina=abc', 'pagina=0', 'pagina=abc', 'pagina=', 'por_pagina='] as $consulta) {
            $this->assertErroApi($this->listar('?'.$consulta), 422, 'validacao_falhou');
        }
    }

    // ---- desempenho: sem N+1 ---------------------------------------------------------------------------

    /** @return list<string> o SQL de cada consulta feita pela requisição */
    private function consultasDaListagem(): array
    {
        // O usuário injetado por actingAs é o MESMO objeto em todas as requisições: o middleware
        // usuario.ativo carrega a organização dele na 1ª e a reaproveita nas seguintes. Carregando
        // antes, as medições ficam comparáveis (em produção cada requisição carrega as duas).
        $this->adminA->loadMissing('organizacao');

        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->listar('?por_pagina=100')->assertOk();
        $sql = array_column(DB::getQueryLog(), 'query');
        DB::disableQueryLog();

        return $sql;
    }

    /**
     * O número de consultas NÃO depende de quantas lixeiras a página tem: instalações, últimas
     * leituras, alertas abertos e últimas coletas vêm em lote (4 consultas), não uma vez por lixeira. A versão
     * ingênua faria 2 + 20 x 5 = 102. Com a autenticação por sessão real são +2 (usuário e
     * organização), medidas à parte: aqui o usuário é injetado por actingAs.
     */
    public function test_numero_de_consultas_e_constante_com_3_ou_20_lixeiras(): void
    {
        $criar = function (int $de, int $ate): void {
            for ($i = $de; $i <= $ate; $i++) {
                $lixeira = $this->novaLixeira($this->orgA, sprintf('LOT-%03d', $i));
                $instalacao = $this->dispositivoInstaladoEm($lixeira, sprintf('DISP-%03d', $i), 'simulado', $this->antes('-5 minutes'));
                $this->leitura($instalacao, $this->antes('-5 minutes'), $i);
                $this->alerta($lixeira, 'nivel_atencao', $this->antes('-1 hour'));
            }
        };

        $criar(1, 2);   // + REN-001 = 3 lixeiras
        $comTres = $this->consultasDaListagem();

        $criar(3, 19);  // 3 + 17 = 20 lixeiras
        $this->assertSame(20, $this->listar('?por_pagina=100')->json('paginacao.total'));
        $comVinte = $this->consultasDaListagem();

        $this->assertSame(
            count($comTres),
            count($comVinte),
            "N+1: o número de consultas cresceu com o número de lixeiras.
3 lixeiras:
".implode("
", $comTres)."
20 lixeiras:
".implode("
", $comVinte),
        );
        // count + página + organizações + instalações + últimas leituras + alertas abertos + últimas coletas.
        // Com a sessão real, a autenticação soma 2 (usuário e organização): 9 no total.
        $this->assertCount(7, $comVinte);
    }
}
