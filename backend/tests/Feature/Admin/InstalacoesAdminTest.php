<?php

namespace Tests\Feature\Admin;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Usuario;
use App\Services\InstalacaoService;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Instalações (Etapa 20): criar, consultar, histórico da lixeira e encerrar.
 */
class InstalacoesAdminTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private Dispositivo $dispositivoA;

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();
        $this->dispositivoA = $this->novoDispositivo($this->orgA, 'ESP-A');
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function criar(Usuario $usuario, array $corpo): TestResponse
    {
        return $this->como($usuario)->postJson('/api/v1/instalacoes', $corpo);
    }

    private function encerrar(Usuario $usuario, int $id): TestResponse
    {
        return $this->como($usuario)->postJson("/api/v1/instalacoes/{$id}/encerrar");
    }

    // ---- criar -----------------------------------------------------------------------------------

    public function test_admin_instala_dispositivo_na_lixeira_da_propria_organizacao(): void
    {
        $resposta = $this->criar($this->adminA, [
            'dispositivo_id' => $this->dispositivoA->id,
            'lixeira_id' => $this->lixeiraA->id,
            'peso_offset' => 8123,
            'peso_escala' => 21.5,
            'observacao' => 'Instalado no suporte novo',
        ])->assertCreated();

        $resposta->assertExactJson(['instalacao' => [
            'id' => $resposta->json('instalacao.id'),
            'ativa' => true,
            'iniciada_em' => '2026-11-03T14:00:00.000Z',
            'encerrada_em' => null,
            'lixeira' => ['id' => $this->lixeiraA->id, 'codigo' => $this->lixeiraA->codigo],
            'dispositivo' => ['id' => $this->dispositivoA->id, 'codigo' => 'ESP-A', 'tipo' => 'real'],
            'peso_offset' => 8123,
            'peso_escala' => 21.5,
            'observacao' => 'Instalado no suporte novo',
        ]]);

        // O dashboard já enxerga a instalação ativa.
        $this->como($this->operadorA)->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}")
            ->assertOk()
            ->assertJsonPath('lixeira.origem', 'real')
            ->assertJsonPath('lixeira.instalacao_ativa.dispositivo.codigo', 'ESP-A')
            ->assertJsonPath('lixeira.instalacao_ativa.peso_calibrado', true);
    }

    public function test_dispositivo_e_lixeira_de_organizacoes_diferentes_sao_recusados(): void
    {
        $dispositivoB = $this->novoDispositivo($this->orgB, 'ESP-B');

        // Etapa 24: o superadmin (que antes enxergava os dois e chegava à regra da mesma organização)
        // agora recebe 403 antes de qualquer busca. A regra continua no InstalacaoService, provada
        // direto em test_service_recusa_dispositivo_e_lixeira_de_organizacoes_diferentes.
        $this->assertErroApiSemDetalhes($this->criar($this->superadmin, ['dispositivo_id' => $dispositivoB->id, 'lixeira_id' => $this->lixeiraA->id]), 403, 'acesso_negado');

        // O admin nem enxerga o dispositivo da outra organização: mesma resposta de um id inexistente.
        $outra = $this->criar($this->adminA, ['dispositivo_id' => $dispositivoB->id, 'lixeira_id' => $this->lixeiraA->id]);
        $inexistente = $this->criar($this->adminA, ['dispositivo_id' => 999999, 'lixeira_id' => $this->lixeiraA->id]);
        $this->assertErroApi($outra, 422, 'validacao_falhou');
        $this->assertSame($inexistente->getContent(), $outra->getContent());

        $this->assertSame(0, Instalacao::count());
    }

    public function test_no_maximo_uma_instalacao_ativa_por_lixeira_e_por_dispositivo(): void
    {
        $this->instalar($this->dispositivoA, $this->lixeiraA);
        $outroDispositivo = $this->novoDispositivo($this->orgA, 'ESP-A2');
        $outraLixeira = $this->novaLixeira($this->orgA, 'REN-A2');

        $this->assertErroApiSemDetalhes(
            $this->criar($this->adminA, ['dispositivo_id' => $outroDispositivo->id, 'lixeira_id' => $this->lixeiraA->id]),
            409, 'lixeira_com_instalacao_ativa',
        );
        $this->assertErroApiSemDetalhes(
            $this->criar($this->adminA, ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $outraLixeira->id]),
            409, 'dispositivo_com_instalacao_ativa',
        );
        $this->assertSame(1, Instalacao::count());
    }

    public function test_os_indices_unicos_parciais_sao_a_ultima_barreira(): void
    {
        $this->instalar($this->dispositivoA, $this->lixeiraA);
        $outroDispositivo = $this->novoDispositivo($this->orgA, 'ESP-A2');
        $outraLixeira = $this->novaLixeira($this->orgA, 'REN-A2');

        foreach ([
            'uq_instalacoes_lixeira_ativa' => [$outroDispositivo->id, $this->lixeiraA->id],
            'uq_instalacoes_dispositivo_ativo' => [$this->dispositivoA->id, $outraLixeira->id],
        ] as $indice => [$dispositivoId, $lixeiraId]) {
            try {
                DB::transaction(fn () => DB::table('instalacoes')->insert(['dispositivo_id' => $dispositivoId, 'lixeira_id' => $lixeiraId]));
                $this->fail("O índice {$indice} deveria ter recusado.");
            } catch (UniqueConstraintViolationException $e) {
                $this->assertStringContainsString($indice, $e->getMessage());
            }
        }
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function calibracoesInvalidas(): array
    {
        return [
            'escala negativa' => [['peso_offset' => 0, 'peso_escala' => -2.5], 'peso_escala'],
            'escala zero' => [['peso_offset' => 0, 'peso_escala' => 0], 'peso_escala'],
            'só offset' => [['peso_offset' => 100], 'peso_escala'],
            'só escala' => [['peso_escala' => 2.5], 'peso_offset'],
            'escala com 5 casas' => [['peso_offset' => 0, 'peso_escala' => 1.12345], 'peso_escala'],
            'início informado' => [['iniciada_em' => '2026-11-01T00:00:00Z'], 'iniciada_em'],
            'dispositivo em texto' => [['dispositivo_id' => '1'], 'dispositivo_id'],
        ];
    }

    #[DataProvider('calibracoesInvalidas')]
    public function test_corpo_invalido_responde_422(array $campos, string $campo): void
    {
        $corpo = $this->assertErroApi(
            $this->criar($this->adminA, $campos + ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $this->lixeiraA->id]),
            422, 'validacao_falhou',
        );

        $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        $this->assertSame(0, Instalacao::count());
    }

    public function test_dispositivo_ou_lixeira_desativados_nao_sao_instalados(): void
    {
        $this->dispositivoA->forceFill(['ativo' => false])->save();
        $this->assertErroApi($this->criar($this->adminA, ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $this->lixeiraA->id]), 422, 'validacao_falhou');

        $this->dispositivoA->forceFill(['ativo' => true])->save();
        $this->lixeiraA->forceFill(['ativo' => false])->save();
        $this->assertErroApi($this->criar($this->adminA, ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $this->lixeiraA->id]), 422, 'validacao_falhou');

        $this->assertSame(0, Instalacao::count());
    }

    // ---- encerrar ---------------------------------------------------------------------------------

    public function test_encerrar_libera_a_lixeira_e_o_historico_e_preservado(): void
    {
        $id = $this->criar($this->adminA, ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $this->lixeiraA->id])->json('instalacao.id');

        $this->travel(1)->hours();
        $this->encerrar($this->adminA, $id)->assertOk()
            ->assertJsonPath('instalacao.ativa', false)
            ->assertJsonPath('instalacao.encerrada_em', '2026-11-03T15:00:00.000Z');

        $this->assertErroApiSemDetalhes($this->encerrar($this->adminA, $id), 409, 'instalacao_encerrada');

        // A lixeira aceita outra instalação, e as duas aparecem no histórico (a ativa primeiro).
        $novo = $this->novoDispositivo($this->orgA, 'ESP-A2');
        $this->travel(1)->minutes();
        $this->criar($this->adminA, ['dispositivo_id' => $novo->id, 'lixeira_id' => $this->lixeiraA->id])->assertCreated();

        $historico = $this->como($this->operadorA)->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}/instalacoes")->assertOk();
        $this->assertSame(['ESP-A2', 'ESP-A'], $historico->json('instalacoes.*.dispositivo.codigo'));
        $this->assertSame([true, false], $historico->json('instalacoes.*.ativa'));
    }

    public function test_encerramento_no_mesmo_instante_do_inicio_responde_409_e_nao_viola_o_check(): void
    {
        $id = $this->criar($this->adminA, ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $this->lixeiraA->id])->json('instalacao.id');

        // Relógio congelado: encerrada_em seria igual a iniciada_em (chk_instalacoes_periodo exige >).
        $this->assertErroApiSemDetalhes($this->encerrar($this->adminA, $id), 409, 'periodo_invalido');
        $this->assertNull(Instalacao::findOrFail($id)->encerrada_em);
    }

    // ---- papéis e isolamento ---------------------------------------------------------------------------

    public function test_operador_consulta_mas_nao_cria_nem_encerra(): void
    {
        $instalacao = $this->instalar($this->dispositivoA, $this->lixeiraA);

        $this->como($this->operadorA)->getJson("/api/v1/instalacoes/{$instalacao->id}")->assertOk()->assertJsonPath('instalacao.ativa', true);
        $this->assertErroApiSemDetalhes($this->criar($this->operadorA, ['dispositivo_id' => $this->dispositivoA->id, 'lixeira_id' => $this->lixeiraA->id]), 403, 'acesso_negado');
        $this->travel(1)->hours();
        $this->assertErroApiSemDetalhes($this->encerrar($this->operadorA, $instalacao->id), 403, 'acesso_negado');
        $this->assertNull($instalacao->fresh()->encerrada_em);
    }

    public function test_instalacao_de_outra_organizacao_responde_404_identico_a_inexistente(): void
    {
        $instalacaoB = $this->instalar($this->novoDispositivo($this->orgB, 'ESP-B'), $this->lixeiraB);
        $this->travel(1)->hours();

        $outra = $this->como($this->adminA)->getJson("/api/v1/instalacoes/{$instalacaoB->id}");
        $this->assertErroApiSemDetalhes($outra, 404, 'recurso_nao_encontrado');
        $this->assertSame($this->como($this->adminA)->getJson('/api/v1/instalacoes/999999')->getContent(), $outra->getContent());
        $this->assertErroApiSemDetalhes($this->encerrar($this->adminA, $instalacaoB->id), 404, 'recurso_nao_encontrado');
        $this->assertErroApiSemDetalhes($this->como($this->adminA)->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}/instalacoes"), 404, 'recurso_nao_encontrado');
        $this->assertNull($instalacaoB->fresh()->encerrada_em);

        // Etapa 24 (invertido): o superadmin também não encerra nem consulta (antes: encerrava).
        $this->assertErroApiSemDetalhes($this->encerrar($this->superadmin, $instalacaoB->id), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson("/api/v1/instalacoes/{$instalacaoB->id}"), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}/instalacoes"), 403, 'acesso_negado');
        $this->assertNull($instalacaoB->fresh()->encerrada_em);
    }

    /**
     * CLAUDE.md §7, regra obrigatória: o schema não garante que dispositivo e lixeira sejam da mesma
     * organização. Pela API nenhum papel chega mais a esta checagem (o scope barra antes), então ela é
     * provada direto no Service, que é a barreira se algum caminho futuro esquecer o scope.
     */
    public function test_service_recusa_dispositivo_e_lixeira_de_organizacoes_diferentes(): void
    {
        $dispositivoB = $this->novoDispositivo($this->orgB, 'ESP-B');

        $resultado = app(InstalacaoService::class)->criar($dispositivoB, $this->lixeiraA, []);

        $this->assertSame(422, $resultado['status']);
        $this->assertSame('O dispositivo e a lixeira devem pertencer à mesma organização.', $resultado['mensagem']);
        $this->assertSame(0, Instalacao::count());
    }

    public function test_sem_sessao_responde_401(): void
    {
        $this->assertErroApiSemDetalhes($this->daSpa()->postJson('/api/v1/instalacoes', []), 401, 'nao_autenticado');
    }
}
