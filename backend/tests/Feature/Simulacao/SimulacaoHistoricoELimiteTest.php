<?php

namespace Tests\Feature\Simulacao;

use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Usuario;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Simulador manual: a elegibilidade é UMA regra de dado (organização + instalação ativa + dispositivo
 * simulado + dispositivo ativo). Aqui se prova que o HISTÓRICO não entra nela (lixeiras antigas, como as
 * REN-002 a REN-020 de uma demonstração, recebem leituras normalmente, sem apagar nem alterar nada do
 * que já existe) e o limite de 20 envios por minuto por usuário. Tudo em renvia_test.
 */
class SimulacaoHistoricoELimiteTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private Lixeira $a1;

    private Lixeira $a2;

    private Lixeira $b1;

    private Instalacao $instalacaoA1;

    private Instalacao $instalacaoA2;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();

        // Lixeiras de "demonstração": a b1 tem o MESMO código da a1, em outra organização.
        $this->a1 = $this->novaLixeira($this->orgA, 'REN-002');
        $this->instalacaoA1 = $this->dispositivoInstaladoEm($this->a1, 'SIM-002', 'simulado');
        $this->a2 = $this->novaLixeira($this->orgA, 'REN-003');
        $this->instalacaoA2 = $this->dispositivoInstaladoEm($this->a2, 'SIM-003', 'simulado');
        $this->b1 = $this->novaLixeira($this->orgB, 'REN-002');
        $this->dispositivoInstaladoEm($this->b1, 'SIM-B2', 'simulado');
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function enviar(Lixeira $lixeira, ?Usuario $ator = null, int $ocupacao = 50): TestResponse
    {
        return $this->como($ator ?? $this->adminA)->postJson("/api/v1/simulacao/lixeiras/{$lixeira->id}/leituras", ['ocupacao_pct' => $ocupacao]);
    }

    /** @return list<int> */
    private function idsDaLista(Usuario $ator): array
    {
        return collect($this->como($ator)->getJson('/api/v1/simulacao/lixeiras')->assertOk()->json('lixeiras'))->pluck('id')->all();
    }

    /** Um histórico longo e antigo, como o de uma lixeira de demonstração: 150 leituras em 30 dias. */
    private function dar150LeiturasAntigas(Instalacao $instalacao): void
    {
        $linhas = [];
        for ($i = 0; $i < 150; $i++) {
            $t = CarbonImmutable::now('UTC')->subDays(30)->addMinutes($i * 15)->format('Y-m-d\TH:i:s.u\Z');
            $linhas[] = ['instalacao_id' => $instalacao->id, 'medido_em' => $t, 'recebido_em' => $t, 'boot_count' => 27000000, 'sequencia' => $i, 'distancia_mm' => 164, 'rssi' => -60, 'ocupacao_pct' => 40];
        }
        DB::table('leituras')->insert($linhas);
    }

    // ---- o histórico não entra na regra ---------------------------------------------------------------------

    public function test_lixeira_com_historico_longo_aparece_e_recebe_leitura_sem_confirmacao_nem_campo_extra(): void
    {
        $this->dar150LeiturasAntigas($this->instalacaoA1);

        $lista = $this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->assertOk();
        $item = collect($lista->json('lixeiras'))->firstWhere('id', $this->a1->id);

        $this->assertNotNull($item, 'a lixeira com 150 leituras aparece na lista');
        $this->assertSame(150, $item['historico']['total_leituras']);
        $this->enviar($this->a1)->assertCreated();
        $this->assertSame(151, DB::table('leituras')->where('instalacao_id', $this->instalacaoA1->id)->count());
    }

    /** Nada do que já existia é apagado, sobrescrito ou recalculado: só uma linha nova é acrescentada. */
    public function test_o_envio_preserva_integralmente_as_leituras_e_os_alertas_antigos(): void
    {
        $this->dar150LeiturasAntigas($this->instalacaoA1);
        $this->alerta($this->a1, 'nivel_atencao', CarbonImmutable::now('UTC')->subDays(20)->format('Y-m-d\TH:i:s.u\Z'), CarbonImmutable::now('UTC')->subDays(19)->format('Y-m-d\TH:i:s.u\Z'));
        $leiturasAntes = DB::table('leituras')->orderBy('id')->get()->map(fn ($l) => (array) $l)->all();
        $alertasAntes = DB::table('alertas')->orderBy('id')->get()->map(fn ($a) => (array) $a)->all();

        $this->enviar($this->a1, null, 80)->assertCreated();

        $leiturasDepois = DB::table('leituras')->orderBy('id')->get()->map(fn ($l) => (array) $l)->all();
        $this->assertCount(151, $leiturasDepois);
        $this->assertSame($leiturasAntes, array_slice($leiturasDepois, 0, 150), 'as 150 leituras antigas seguem idênticas');
        // Etapa 34: 80 % abre a atenção NA HORA (uma leitura basta), e isso acrescenta UM alerta novo. O alerta
        // antigo, já resolvido, segue idêntico: o histórico não é reinterpretado nem reprocessado.
        $alertasDepois = DB::table('alertas')->orderBy('id')->get()->map(fn ($a) => (array) $a)->all();
        $this->assertCount(2, $alertasDepois);
        $this->assertSame($alertasAntes, array_slice($alertasDepois, 0, 1), 'o alerta resolvido não foi tocado');
        $this->assertSame('nivel_atencao', $alertasDepois[1]['tipo']);
        $this->assertNull($alertasDepois[1]['resolvido_em']);
        // A nova entra no namespace da simulação manual, sem colidir com o histórico (boot_count 27 milhões).
        $nova = $leiturasDepois[150];
        $this->assertSame(2_000_000_000, (int) $nova['boot_count']);
        $this->assertSame(0, (int) $nova['sequencia']);
    }

    /** O estado das demais lixeiras (e a lista) não muda por causa do histórico de uma delas. */
    public function test_historico_nao_tira_a_lixeira_da_lista_nem_afeta_as_vizinhas(): void
    {
        $this->dar150LeiturasAntigas($this->instalacaoA1);

        $this->assertEqualsCanonicalizing([$this->a1->id, $this->a2->id], $this->idsDaLista($this->adminA));
        $this->enviar($this->a2)->assertCreated();
        $this->assertSame(1, DB::table('leituras')->where('instalacao_id', $this->instalacaoA2->id)->count());
        $this->assertSame(150, DB::table('leituras')->where('instalacao_id', $this->instalacaoA1->id)->count());
    }

    /** Uma lixeira REN-002..REN-020: nenhuma é privilegiada nem excluída por número, código ou idade. */
    public function test_dezenove_lixeiras_com_historico_sao_todas_elegiveis(): void
    {
        $ids = [$this->a1->id, $this->a2->id];
        $this->dar150LeiturasAntigas($this->instalacaoA1);
        $this->dar150LeiturasAntigas($this->instalacaoA2);

        for ($n = 4; $n <= 20; $n++) {
            $lixeira = $this->novaLixeira($this->orgA, sprintf('REN-%03d', $n));
            $instalacao = $this->dispositivoInstaladoEm($lixeira, sprintf('SIM-%03d', $n), 'simulado');
            $this->dar150LeiturasAntigas($instalacao);
            $ids[] = $lixeira->id;
        }

        $this->assertCount(19, $ids);
        $this->assertEqualsCanonicalizing($ids, $this->idsDaLista($this->adminA));
        $this->enviar(Lixeira::findOrFail($ids[18]))->assertCreated(); // a "REN-020"
    }

    // ---- isolamento segue valendo ----------------------------------------------------------------------------

    public function test_o_mesmo_codigo_em_outra_organizacao_nao_se_mistura(): void
    {
        $this->dar150LeiturasAntigas($this->instalacaoA1);

        $this->assertSame([$this->b1->id], $this->idsDaLista($this->adminB));
        $this->enviar($this->b1, $this->adminB)->assertCreated();
        $this->assertErroApiSemDetalhes($this->enviar($this->a1, $this->adminB), 404, 'recurso_nao_encontrado');
        $this->assertSame(150, DB::table('leituras')->where('instalacao_id', $this->instalacaoA1->id)->count());
    }

    // ---- limite de 20 envios por minuto por usuário ----------------------------------------------------------

    public function test_o_vigesimo_primeiro_envio_no_minuto_e_barrado_pelo_servidor(): void
    {
        foreach (range(1, 20) as $n) {
            $this->enviar($this->a1)->assertCreated();
        }

        $resposta = $this->enviar($this->a1);
        $this->assertErroApiSemDetalhes($resposta, 429, 'limite_excedido');
        $this->assertNotNull($resposta->headers->get('Retry-After'));
        $this->assertSame(20, DB::table('leituras')->where('instalacao_id', $this->instalacaoA1->id)->count()); // a 21ª não gravou
        // A consulta não é limitada: o admin continua vendo a tela.
        $this->como($this->adminA)->getJson('/api/v1/simulacao/lixeiras')->assertOk();
    }

    /** O balde é POR USUÁRIO: o admin da outra organização não herda o esgotamento. */
    public function test_o_limite_e_por_usuario(): void
    {
        foreach (range(1, 20) as $n) {
            $this->enviar($this->a1)->assertCreated();
        }
        $this->assertErroApiSemDetalhes($this->enviar($this->a1), 429, 'limite_excedido');

        $this->enviar($this->b1, $this->adminB)->assertCreated();
    }

    /** O limite vale para todas as lixeiras do mesmo usuário (um balde só), não por lixeira. */
    public function test_o_limite_vale_para_todas_as_lixeiras_do_usuario(): void
    {
        foreach (range(1, 10) as $n) {
            $this->enviar($this->a1)->assertCreated();
            $this->enviar($this->a2)->assertCreated();
        }

        $this->assertErroApiSemDetalhes($this->enviar($this->a1), 429, 'limite_excedido');
        $this->assertErroApiSemDetalhes($this->enviar($this->a2), 429, 'limite_excedido');
    }
}
