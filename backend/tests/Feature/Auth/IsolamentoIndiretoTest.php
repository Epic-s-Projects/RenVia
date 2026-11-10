<?php

namespace Tests\Feature\Auth;

use App\Models\Alerta;
use App\Models\Instalacao;
use App\Models\Leitura;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use LogicException;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Isolamento por organização nas tabelas que chegam a ela PELA LIXEIRA (Etapa 19, CLAUDE.md §7):
 * instalacoes e alertas (lixeira_id) e leituras (via instalação). É o equivalente do visivelPara
 * de Usuario, Lixeira e Dispositivo, registrado como trabalho desta etapa na Etapa 18.
 *
 * O scope é LOCAL e DELEGA a Lixeira::visivelPara(): a regra do papel (superadmin NÃO vê nada desde
 * a Etapa 24; admin e operador, a própria organização; não superadmin sem organização lança exceção)
 * existe em um lugar só. Nunca é decidido por organizacao_id ser nulo.
 */
class IsolamentoIndiretoTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;

    private Instalacao $instalacaoA;

    private Instalacao $instalacaoB;

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();

        $this->instalacaoA = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $this->instalacaoB = $this->dispositivoInstaladoEm($this->lixeiraB, 'ESP-B', 'real');
        $this->leitura($this->instalacaoA, $this->antes('-1 hour'), 10);
        $this->leitura($this->instalacaoB, $this->antes('-1 hour'), 90);
        $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-2 hours'));
        $this->alerta($this->lixeiraB, 'nivel_critico', $this->antes('-2 hours'));
    }

    public function test_instalacoes_ficam_isoladas_por_organizacao(): void
    {
        $this->assertSame([$this->instalacaoA->id], Instalacao::visivelPara($this->adminA)->pluck('id')->all());
        $this->assertSame([$this->instalacaoB->id], Instalacao::visivelPara($this->operadorB)->pluck('id')->all());
    }

    public function test_alertas_ficam_isolados_por_organizacao(): void
    {
        $this->assertSame([$this->lixeiraA->id], Alerta::visivelPara($this->adminA)->pluck('lixeira_id')->all());
        $this->assertSame([$this->lixeiraB->id], Alerta::visivelPara($this->operadorB)->pluck('lixeira_id')->all());
    }

    public function test_leituras_ficam_isoladas_por_organizacao(): void
    {
        $this->assertSame([10], Leitura::visivelPara($this->adminA)->pluck('ocupacao_pct')->all());
        $this->assertSame([90], Leitura::visivelPara($this->operadorB)->pluck('ocupacao_pct')->all());
    }

    /** Etapa 24 (invertido): o superadmin não vê nada nas tabelas indiretas (antes: as duas organizações). */
    public function test_superadmin_nao_ve_nenhuma_organizacao_nas_tabelas_indiretas(): void
    {
        $this->assertSame(0, Instalacao::visivelPara($this->superadmin)->count());
        $this->assertSame(0, Alerta::visivelPara($this->superadmin)->count());
        $this->assertSame(0, Leitura::visivelPara($this->superadmin)->count());
        $this->assertSame(2, Leitura::count());
    }

    /** O scope compõe com os filtros da consulta: não os substitui nem é substituído por eles. */
    public function test_o_scope_compoe_com_outros_filtros(): void
    {
        $this->assertSame(0, Alerta::visivelPara($this->adminA)->where('tipo', 'nivel_critico')->count());
        $this->assertSame(1, Alerta::visivelPara($this->adminB)->where('tipo', 'nivel_critico')->count());
        $this->assertSame(0, Leitura::visivelPara($this->adminA)->where('instalacao_id', $this->instalacaoB->id)->count());
    }

    /** A mesma trava do scope de Lixeira: falha alto em vez de cair num "IS NULL" silencioso. */
    public function test_nao_superadmin_sem_organizacao_lanca_excecao_nas_tres_tabelas(): void
    {
        $inconsistente = new Usuario(['papel' => 'operador', 'organizacao_id' => null]);

        foreach ([Instalacao::class, Alerta::class, Leitura::class] as $modelo) {
            try {
                $modelo::visivelPara($inconsistente)->toSql();
                $this->fail("{$modelo}: devia lançar LogicException.");
            } catch (LogicException) {
                $this->addToAssertionCount(1);
            }
        }
    }

    /** O scope é local e explícito: sem chamá-lo, a consulta devolve tudo (por isso o ArquiteturaRotasTest e a Policy). */
    public function test_nao_e_global_scope_sem_visivel_para_a_consulta_nao_filtra(): void
    {
        $this->assertSame(2, Alerta::count());
        $this->assertSame(2, Leitura::count());
        $this->assertSame(2, Instalacao::count());
    }
}
