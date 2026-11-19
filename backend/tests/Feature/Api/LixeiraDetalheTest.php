<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * GET /api/v1/lixeiras/{id} (Etapa 19, docs/api/contrato-consultas.md §4).
 *
 * O isolamento por ID entre organizações (404 idêntico a id inexistente; desde a Etapa 24 o superadmin
 * recebe 403 em todas) também é provado em tests/Feature/Auth/IsolamentoOrganizacaoTest.php, contra esta
 * mesma rota.
 */
class LixeiraDetalheTest extends TestCase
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

    private function detalhe(int|string $id): TestResponse
    {
        return $this->novaRequisicao()->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$id}");
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}"), 401, 'nao_autenticado');
    }

    public function test_formato_completo_com_cadastro_geometria_limiares_instalacoes_leitura_e_alertas(): void
    {
        $velha = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real'), $this->lixeiraA, $this->antes('-30 days'), $this->antes('-10 days'));
        $ativa = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', $this->antes('-5 minutes'), ['peso_offset' => 100, 'peso_escala' => '2.5000']);
        $leituraId = $this->leitura($ativa, $this->antes('-5 minutes'), 40, [
            'distancia_mm' => 164, 'distancia_desvio_mm' => 3, 'leituras_rejeitadas' => 1,
            'peso_raw' => 600, 'temperatura_c' => '24.5', 'peso_kg' => '200.000', 'rssi' => -70,
        ]);
        $alerta = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'), null, 72.0);

        $resposta = $this->detalhe($this->lixeiraA->id)->assertOk();
        $l = $resposta->json('lixeira');

        // cadastro
        $this->assertSame($this->lixeiraA->id, $l['id']);
        $this->assertSame('REN-001', $l['codigo']);
        $this->assertSame(['id' => $this->orgA->id, 'nome' => $this->orgA->nome], $l['organizacao']);
        // Em JSON 0.0 e 0 são o mesmo número: os decimais são comparados com assertEquals.
        $this->assertEquals(0, $l['latitude']);
        $this->assertEquals(0, $l['longitude']);
        $this->assertSame('2026-11-03T14:00:00.000Z', $l['criado_em']);

        // geometria e limiares (com o fechamento da histerese)
        $this->assertSame(260, $l['altura_util_mm']);
        $this->assertSame(20, $l['zona_morta_mm']);
        $this->assertEquals(10.0, $l['volume_util_l']);
        $this->assertSame(900, $l['intervalo_envio_s']);
        $this->assertSame([
            'atencao' => ['abre' => 70, 'fecha' => 65],
            'critico' => ['abre' => 90, 'fecha' => 85],
            'histerese_pct' => 5,
        ], $l['limiares']);

        // instalação e dispositivo
        $this->assertSame('real', $l['origem']);
        $this->assertSame($ativa->id, $l['instalacao_ativa']['id']);
        $this->assertTrue($l['instalacao_ativa']['peso_calibrado']);
        $this->assertSame([
            'id' => $ativa->dispositivo_id, 'codigo' => 'ESP-A', 'tipo' => 'real',
            'ultimo_contato_em' => '2026-11-03T13:55:00.000Z', 'conectividade' => 'online',
            'firmware' => 'fw-teste', 'rssi' => -61, 'ativo' => true,
        ], $l['instalacao_ativa']['dispositivo']);
        $this->assertCount(1, $l['instalacoes_anteriores']);
        $this->assertSame($velha->id, $l['instalacoes_anteriores'][0]['id']);
        $this->assertSame('ESP-VELHO', $l['instalacoes_anteriores'][0]['dispositivo']['codigo']);
        $this->assertSame('2026-10-24T14:00:00.000Z', $l['instalacoes_anteriores'][0]['encerrada_em']);

        // última leitura completa: bruto separado de derivado
        $this->assertEquals([
            'id' => $leituraId,
            'medido_em' => '2026-11-03T13:55:00.000Z',
            'recebido_em' => '2026-11-03T14:00:00.000Z',
            'instalacao_id' => $ativa->id,
            'dispositivo' => ['id' => $ativa->dispositivo_id, 'codigo' => 'ESP-A', 'tipo' => 'real'],
            'bruto' => [
                'distancia_mm' => 164, 'distancia_desvio_mm' => 3, 'leituras_rejeitadas' => 1,
                'peso_raw' => 600, 'temperatura_c' => 24.5, 'rssi' => -70,
            ],
            'derivado' => ['ocupacao_pct' => 40, 'peso_kg' => 200.0],
        ], $l['ultima_leitura']);

        // estado e alertas abertos
        $this->assertSame('atencao', $l['estado']);
        $this->assertEquals([[
            'id' => $alerta->id, 'tipo' => 'nivel_atencao', 'severidade' => 'atencao',
            'aberto_em' => '2026-11-03T13:00:00.000Z', 'valor_disparo' => 72.0,
        ]], $l['alertas_abertos']);
    }

    public function test_a_calibracao_de_peso_nao_sai_so_o_peso_calibrado(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real', null, ['peso_offset' => 123456, 'peso_escala' => '7.7777']);

        $corpo = $this->detalhe($this->lixeiraA->id)->assertOk()->getContent();

        $this->assertStringNotContainsString('peso_offset', $corpo);
        $this->assertStringNotContainsString('peso_escala', $corpo);
        $this->assertStringNotContainsString('123456', $corpo);
        $this->assertStringNotContainsString('7.7777', $corpo);
    }

    public function test_instalacao_sem_calibracao_tem_peso_calibrado_false(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');

        $this->assertFalse($this->detalhe($this->lixeiraA->id)->json('lixeira.instalacao_ativa.peso_calibrado'));
    }

    // ---- sem dados -------------------------------------------------------------------------------------

    public function test_lixeira_sem_instalacao_ativa(): void
    {
        $l = $this->detalhe($this->lixeiraA->id)->assertOk()->json('lixeira');

        $this->assertSame('sem_dispositivo', $l['origem']);
        $this->assertNull($l['instalacao_ativa']);
        $this->assertSame([], $l['instalacoes_anteriores']);
        $this->assertNull($l['ultima_leitura']);
        $this->assertSame('normal', $l['estado']);
        $this->assertSame([], $l['alertas_abertos']);
    }

    public function test_instalacao_ativa_sem_nenhuma_leitura(): void
    {
        $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'simulado');

        $l = $this->detalhe($this->lixeiraA->id)->assertOk()->json('lixeira');

        $this->assertSame('simulado', $l['origem']);
        $this->assertNull($l['ultima_leitura']);
        $this->assertSame('nunca_comunicou', $l['instalacao_ativa']['dispositivo']['conectividade']);
    }

    public function test_lixeira_sem_instalacao_ativa_mas_com_leitura_de_instalacao_encerrada(): void
    {
        $antiga = $this->instalar($this->novoDispositivo($this->orgA, 'ESP-VELHO', 'real'), $this->lixeiraA, $this->antes('-30 days'), $this->antes('-1 day'));
        $this->leitura($antiga, $this->antes('-2 days'), 55);

        $l = $this->detalhe($this->lixeiraA->id)->assertOk()->json('lixeira');

        $this->assertSame('sem_dispositivo', $l['origem']);
        $this->assertSame(55, $l['ultima_leitura']['derivado']['ocupacao_pct']);
        $this->assertSame('ESP-VELHO', $l['ultima_leitura']['dispositivo']['codigo']);
    }

    // ---- última leitura: ordem por medido_em -------------------------------------------------------------

    public function test_leitura_retroativa_nao_aparece_como_a_mais_recente(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $atual = $this->leitura($instalacao, $this->antes('-10 minutes'), 40, ['recebido_em' => $this->antes('-10 minutes')]);
        $this->leitura($instalacao, $this->antes('-3 hours'), 95, ['recebido_em' => self::AGORA_CONSULTA]);

        $l = $this->detalhe($this->lixeiraA->id)->json('lixeira');

        $this->assertSame($atual, $l['ultima_leitura']['id']);
        $this->assertSame(40, $l['ultima_leitura']['derivado']['ocupacao_pct']);
    }

    public function test_alertas_resolvidos_nao_entram_nos_alertas_abertos(): void
    {
        $this->alerta($this->lixeiraA, 'nivel_critico', $this->antes('-5 hours'), $this->antes('-4 hours'));

        $l = $this->detalhe($this->lixeiraA->id)->assertOk()->json('lixeira');

        $this->assertSame([], $l['alertas_abertos']);
        $this->assertSame('normal', $l['estado']);
    }

    // ---- isolamento e erros ------------------------------------------------------------------------------

    public function test_lixeira_de_outra_organizacao_e_404_identico_a_id_inexistente(): void
    {
        $deOutra = $this->detalhe($this->lixeiraB->id);
        $this->assertErroApiSemDetalhes($deOutra, 404, 'recurso_nao_encontrado');

        $inexistente = $this->detalhe(999999);
        $this->assertErroApiSemDetalhes($inexistente, 404, 'recurso_nao_encontrado');

        $this->assertSame($inexistente->getContent(), $deOutra->getContent());
    }

    public function test_operador_tambem_recebe_404_para_outra_organizacao_e_200_para_a_propria(): void
    {
        $this->assertErroApiSemDetalhes(
            $this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}"),
            404, 'recurso_nao_encontrado'
        );
        $this->novaRequisicao()->actingAs($this->operadorA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}")->assertOk();
    }

    public function test_dados_de_b_nunca_aparecem_no_detalhe_de_a(): void
    {
        $instalacaoB = $this->dispositivoInstaladoEm($this->lixeiraB, 'ESP-DA-B', 'real');
        $this->leitura($instalacaoB, $this->antes('-5 minutes'), 99);
        $this->alerta($this->lixeiraB, 'nivel_critico', $this->antes('-1 hour'));

        $corpo = $this->detalhe($this->lixeiraA->id)->assertOk()->getContent();

        $this->assertStringNotContainsString('ESP-DA-B', $corpo);
        $this->assertStringNotContainsString('LXB-001', $corpo);
        $this->assertNull(json_decode($corpo, true)['lixeira']['ultima_leitura']);
    }

    public function test_id_nao_numerico_ou_zero_nao_casa_com_a_rota(): void
    {
        foreach (['abc', '0', '01', '-1'] as $id) {
            $this->assertErroApiSemDetalhes($this->detalhe($id), 404, 'rota_nao_encontrada');
        }
    }
}
