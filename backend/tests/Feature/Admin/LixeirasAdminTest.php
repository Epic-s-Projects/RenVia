<?php

namespace Tests\Feature\Admin;

use App\Models\Lixeira;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Cadastro de lixeiras (Etapa 20): POST /lixeiras, PATCH /lixeiras/{id}, ativar e desativar.
 */
class LixeirasAdminTest extends TestCase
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

    private function nova(array $campos = []): array
    {
        return array_merge([
            'codigo' => 'NOVA-001',
            'descricao' => 'Bloco C, térreo',
            'latitude' => -22.5678,
            'longitude' => -47.401234,
            'altura_util_mm' => 500,
            'volume_util_l' => 50.5,
        ], $campos);
    }

    private function criar(Usuario $usuario, array $corpo): TestResponse
    {
        return $this->como($usuario)->postJson('/api/v1/lixeiras', $corpo);
    }

    private function atualizar(Usuario $usuario, Lixeira|int $lixeira, array $corpo): TestResponse
    {
        $id = $lixeira instanceof Lixeira ? $lixeira->id : $lixeira;

        return $this->como($usuario)->patchJson("/api/v1/lixeiras/{$id}", $corpo);
    }

    // ---- criar -----------------------------------------------------------------------------------

    public function test_admin_cria_lixeira_na_propria_organizacao_com_os_defaults_do_banco(): void
    {
        $resposta = $this->criar($this->adminA, $this->nova())->assertCreated();

        $resposta->assertJsonPath('lixeira.codigo', 'NOVA-001')
            ->assertJsonPath('lixeira.organizacao.id', $this->orgA->id)
            ->assertJsonPath('lixeira.ativo', true)
            ->assertJsonPath('lixeira.zona_morta_mm', 20)
            ->assertJsonPath('lixeira.intervalo_envio_s', 900)
            ->assertJsonPath('lixeira.limiares', ['atencao' => ['abre' => 70, 'fecha' => 65], 'critico' => ['abre' => 90, 'fecha' => 85], 'histerese_pct' => 5])
            ->assertJsonPath('lixeira.origem', 'sem_dispositivo')
            ->assertJsonPath('lixeira.latitude', -22.5678);

        $lixeira = Lixeira::findOrFail($resposta->json('lixeira.id'));
        $this->assertSame($this->orgA->id, $lixeira->organizacao_id);
        $this->assertSame('50.50', $lixeira->volume_util_l);
    }

    public function test_admin_nao_escolhe_a_organizacao(): void
    {
        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->nova(['organizacao_id' => $this->orgB->id])), 422, 'validacao_falhou');

        $this->assertObjectHasProperty('organizacao_id', $corpo->erro->detalhes);
        $this->assertSame(0, Lixeira::where('codigo', 'NOVA-001')->count());
    }

    /** Etapa 24 (invertido): o superadmin não cadastra lixeira em nenhuma organização (antes: informava qual). */
    public function test_superadmin_nao_cadastra_lixeira(): void
    {
        foreach ([$this->nova(), $this->nova(['organizacao_id' => $this->orgB->id])] as $corpo) {
            $this->assertErroApiSemDetalhes($this->criar($this->superadmin, $corpo), 403, 'acesso_negado');
        }
        $this->assertSame(0, Lixeira::where('codigo', 'NOVA-001')->count());
    }

    public function test_operador_nao_administra_lixeiras(): void
    {
        $this->assertErroApiSemDetalhes($this->criar($this->operadorA, $this->nova()), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->atualizar($this->operadorA, $this->lixeiraA, ['descricao' => 'x']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->postJson("/api/v1/lixeiras/{$this->lixeiraA->id}/desativar"), 403, 'acesso_negado');
        $this->assertTrue($this->lixeiraA->fresh()->ativo);
    }

    public function test_codigo_e_unico_dentro_da_organizacao(): void
    {
        $this->criar($this->adminA, $this->nova())->assertCreated();

        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->nova()), 422, 'validacao_falhou');
        $this->assertObjectHasProperty('codigo', $corpo->erro->detalhes);

        // Outra organização pode usar o mesmo código (uq_lixeiras_org_codigo).
        $this->criar($this->adminB, $this->nova())->assertCreated();
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function camposInvalidos(): array
    {
        return [
            'latitude fora' => [['latitude' => 90.5], 'latitude'],
            'latitude com 7 casas' => [['latitude' => -22.1234567], 'latitude'],
            'altura zero' => [['altura_util_mm' => 0], 'altura_util_mm'],
            'altura em texto' => [['altura_util_mm' => '500'], 'altura_util_mm'],
            'volume zero' => [['volume_util_l' => 0], 'volume_util_l'],
            'volume acima de NUMERIC(6,2)' => [['volume_util_l' => 10000], 'volume_util_l'],
            'zona morta >= altura' => [['zona_morta_mm' => 500], 'zona_morta_mm'],
            'atenção >= crítico' => [['limiar_atencao' => 90], 'limiar_atencao'],
            'limiar acima de 100' => [['limiar_critico' => 101], 'limiar_critico'],
            'histerese acima de 20' => [['histerese_pct' => 21], 'histerese_pct'],
            'histerese que desaninha os alertas' => [['limiar_atencao' => 80, 'limiar_critico' => 84, 'histerese_pct' => 5], 'histerese_pct'],
            'intervalo zero' => [['intervalo_envio_s' => 0], 'intervalo_envio_s'],
            'ativo no corpo' => [['ativo' => false], 'ativo'],
            'código vazio' => [['codigo' => ''], 'codigo'],
            'código longo' => [['codigo' => str_repeat('X', 33)], 'codigo'],
        ];
    }

    #[DataProvider('camposInvalidos')]
    public function test_valores_que_violariam_os_checks_respondem_422(array $campos, string $campo): void
    {
        $corpo = $this->assertErroApi($this->criar($this->adminA, $this->nova($campos)), 422, 'validacao_falhou');

        $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        $this->assertSame(0, Lixeira::where('codigo', $campos['codigo'] ?? 'NOVA-001')->count());
    }

    // ---- atualizar -------------------------------------------------------------------------------

    public function test_atualizacao_parcial_muda_so_os_campos_enviados(): void
    {
        $resposta = $this->atualizar($this->adminA, $this->lixeiraA, ['descricao' => 'Nova descrição', 'limiar_atencao' => 60])->assertOk();

        $resposta->assertJsonPath('lixeira.descricao', 'Nova descrição')
            ->assertJsonPath('lixeira.limiares.atencao', ['abre' => 60, 'fecha' => 55]);
        $this->assertSame($this->lixeiraA->codigo, $this->lixeiraA->fresh()->codigo);
    }

    public function test_regras_entre_campos_usam_os_valores_atuais(): void
    {
        // Atual: 70/90/5. Crítico 74 com histerese 5 fecha em 69 <= 70: desaninharia os alertas.
        $corpo = $this->assertErroApi($this->atualizar($this->adminA, $this->lixeiraA, ['limiar_critico' => 74]), 422, 'validacao_falhou');

        $this->assertObjectHasProperty('histerese_pct', $corpo->erro->detalhes);
        $this->assertSame(90, (int) $this->lixeiraA->fresh()->limiar_critico);
    }

    public function test_geometria_muda_enquanto_nao_ha_leituras(): void
    {
        $this->atualizar($this->adminA, $this->lixeiraA, ['altura_util_mm' => 300, 'zona_morta_mm' => 30])
            ->assertOk()->assertJsonPath('lixeira.altura_util_mm', 300)->assertJsonPath('lixeira.zona_morta_mm', 30);
    }

    public function test_geometria_nao_muda_numa_lixeira_com_leituras(): void
    {
        $instalacao = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A');
        $this->leitura($instalacao, $this->antes('-15 minutes'), 50);

        foreach ([['altura_util_mm' => 300], ['zona_morta_mm' => 30]] as $mudanca) {
            $this->assertErroApiSemDetalhes($this->atualizar($this->adminA, $this->lixeiraA, $mudanca + ['descricao' => 'x']), 409, 'geometria_com_leituras');
        }

        $atual = $this->lixeiraA->fresh();
        $this->assertSame(260, (int) $atual->altura_util_mm);
        $this->assertNotSame('x', $atual->descricao);

        // Reenviar o MESMO valor não é mudança; limiares podem mudar.
        $this->atualizar($this->adminA, $this->lixeiraA, ['altura_util_mm' => 260, 'limiar_critico' => 95])->assertOk();
    }

    public function test_organizacao_nao_muda(): void
    {
        $this->assertErroApi($this->atualizar($this->adminA, $this->lixeiraA, ['organizacao_id' => $this->orgB->id]), 422, 'validacao_falhou');
        $this->assertSame($this->orgA->id, $this->lixeiraA->fresh()->organizacao_id);
    }

    public function test_lixeira_de_outra_organizacao_responde_404_identico_a_inexistente(): void
    {
        $outra = $this->atualizar($this->adminA, $this->lixeiraB, ['descricao' => 'invadida']);

        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->atualizar($this->adminA, 999999, ['descricao' => 'invadida'])->getContent(), $outra->getContent());
        $this->assertErroApiSemDetalhes($this->como($this->adminA)->postJson("/api/v1/lixeiras/{$this->lixeiraB->id}/desativar"), 404, 'recurso_nao_encontrado');
        $this->assertNotSame('invadida', $this->lixeiraB->fresh()->descricao);

        // Etapa 24 (invertido): o superadmin também não edita nem desativa (antes: editava).
        $this->assertErroApiSemDetalhes($this->atualizar($this->superadmin, $this->lixeiraB, ['descricao' => 'pelo superadmin']), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->postJson("/api/v1/lixeiras/{$this->lixeiraB->id}/desativar"), 403, 'acesso_negado');
        $this->assertNotSame('pelo superadmin', $this->lixeiraB->fresh()->descricao);
        $this->assertTrue($this->lixeiraB->fresh()->ativo);
    }

    // ---- ativar / desativar -------------------------------------------------------------------------

    public function test_desativar_e_ativar_sao_idempotentes(): void
    {
        $this->como($this->adminA)->postJson("/api/v1/lixeiras/{$this->lixeiraA->id}/desativar")->assertOk()->assertJsonPath('lixeira.ativo', false);
        $this->como($this->adminA)->postJson("/api/v1/lixeiras/{$this->lixeiraA->id}/desativar")->assertOk()->assertJsonPath('lixeira.ativo', false);
        $this->assertFalse($this->lixeiraA->fresh()->ativo);

        $this->como($this->adminA)->postJson("/api/v1/lixeiras/{$this->lixeiraA->id}/ativar")->assertOk()->assertJsonPath('lixeira.ativo', true);
    }

    public function test_sem_sessao_responde_401_e_id_invalido_404_de_rota(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->postJson('/api/v1/lixeiras', $this->nova()), 401, 'nao_autenticado');
        $this->assertErroApiSemDetalhes($this->como($this->adminA)->patchJson('/api/v1/lixeiras/abc', []), 404, 'rota_nao_encontrada');
    }
}
