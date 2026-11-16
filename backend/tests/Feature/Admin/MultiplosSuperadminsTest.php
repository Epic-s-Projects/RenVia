<?php

namespace Tests\Feature\Admin;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Múltiplos superadmins (CLAUDE.md §8): as organizações pertencem à PLATAFORMA, não à conta que as
 * cadastrou. Com dois superadmins e três organizações, prova que:
 *
 * - os dois enxergam TODAS as organizações, inclusive as cadastradas pelo outro;
 * - os dois têm as mesmas permissões institucionais sobre elas (editar, ativar/desativar, administrador
 *   inicial), e nada depende de quem cadastrou (não existe coluna de "criador" nem filtro por ator);
 * - trocar de conta, criar outro superadmin ou desativar o que cadastrou não oculta organização nenhuma;
 * - nenhum dos dois alcança dado operacional ou de usuários;
 * - admin e operador continuam isolados e não criam nem promovem superadmin.
 *
 * Só banco de teste (renvia_test), como toda a suíte.
 */
class MultiplosSuperadminsTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    /** O segundo superadmin (o primeiro é $this->superadmin, de prepararDuasOrganizacoes). */
    private Usuario $superadmin2;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes(); // organizações A e B, um superadmin, admins e operadores
        $this->superadmin2 = $this->criarUsuario('superadmin', null, 'super2@teste.invalid');
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    /** @return array<string, mixed> */
    private function nova(string $nome, string $cnpj): array
    {
        return [
            'nome' => $nome, 'cnpj' => $cnpj, 'tipo' => 'escola', 'email' => 'contato@escola.invalid',
            'telefone' => '(19) 98250-1287', 'cidade' => 'Araras', 'estado' => 'SP',
        ];
    }

    /** @return list<int> ids das organizações que o usuário vê na listagem, em ordem crescente */
    private function idsVistosPor(Usuario $usuario): array
    {
        $ids = collect($this->como($usuario)->getJson('/api/v1/organizacoes')->assertOk()->json('organizacoes'))->pluck('id')->sort()->values()->all();

        return array_map('intval', $ids);
    }

    private function cadastrar(Usuario $ator, string $nome, string $cnpj): int
    {
        return (int) $this->como($ator)->postJson('/api/v1/organizacoes', $this->nova($nome, $cnpj))->assertCreated()->json('organizacao.id');
    }

    // ---- a arquitetura permite mais de um superadmin ---------------------------------------------------

    public function test_o_schema_e_o_login_aceitam_mais_de_um_superadmin(): void
    {
        $this->assertSame(2, Usuario::where('papel', 'superadmin')->count());

        foreach (['super@teste.invalid', 'super2@teste.invalid'] as $email) {
            $this->outroNavegador()->login($email)->assertOk()
                ->assertJsonPath('usuario.papel', 'superadmin')->assertJsonPath('usuario.organizacao', null);
        }
    }

    /** Não há coluna que ligue a organização à conta que a cadastrou: filtrar por ator é impossível. */
    public function test_organizacao_nao_guarda_quem_a_cadastrou(): void
    {
        $colunas = Schema::getColumnListing('organizacoes');

        foreach (['usuario_id', 'criado_por', 'created_by', 'superadmin_id', 'owner_id', 'responsavel_id'] as $coluna) {
            $this->assertNotContains($coluna, $colunas);
        }
        $this->assertSame([], array_values(array_filter($colunas, fn (string $c) => str_ends_with($c, '_por') || str_ends_with($c, 'usuario_id'))));
    }

    // ---- visibilidade compartilhada --------------------------------------------------------------------

    public function test_organizacao_criada_por_um_superadmin_aparece_para_o_outro_e_vice_versa(): void
    {
        $porUm = $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');
        $porDois = $this->cadastrar($this->superadmin2, 'Escola do Superadmin 2', '33.333.333/3333-33');

        $todas = [$this->orgA->id, $this->orgB->id, $porUm, $porDois];
        sort($todas);

        $this->assertSame($todas, $this->idsVistosPor($this->superadmin));
        $this->assertSame($todas, $this->idsVistosPor($this->superadmin2));

        // Detalhe: cada um abre a que o OUTRO cadastrou (200, não 404).
        $this->como($this->superadmin2)->getJson("/api/v1/organizacoes/{$porUm}")->assertOk()->assertJsonPath('organizacao.nome', 'Escola do Superadmin 1');
        $this->como($this->superadmin)->getJson("/api/v1/organizacoes/{$porDois}")->assertOk()->assertJsonPath('organizacao.nome', 'Escola do Superadmin 2');
    }

    /** A listagem é a MESMA, byte a byte, para os dois (inclusive a paginação). */
    public function test_a_listagem_e_identica_para_os_dois_superadmins(): void
    {
        $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');
        $this->cadastrar($this->superadmin2, 'Escola do Superadmin 2', '33.333.333/3333-33');

        $a = $this->como($this->superadmin)->getJson('/api/v1/organizacoes')->assertOk();
        $b = $this->como($this->superadmin2)->getJson('/api/v1/organizacoes')->assertOk();

        $this->assertSame(4, $a->json('paginacao.total'));
        $this->assertSame($a->getContent(), $b->getContent());

        $a2 = $this->como($this->superadmin)->getJson('/api/v1/organizacoes?por_pagina=2&pagina=2')->assertOk();
        $b2 = $this->como($this->superadmin2)->getJson('/api/v1/organizacoes?por_pagina=2&pagina=2')->assertOk();
        $this->assertSame($a2->getContent(), $b2->getContent());
    }

    /** A consulta da listagem não menciona usuário nem tem WHERE: nada é filtrado pelo ator. */
    public function test_a_consulta_de_listagem_nao_filtra_pelo_ator(): void
    {
        $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');

        foreach ([$this->superadmin, $this->superadmin2] as $ator) {
            DB::enableQueryLog();
            $this->como($ator)->getJson('/api/v1/organizacoes')->assertOk();
            $consultas = collect(DB::getQueryLog())->pluck('query')->map(fn (string $q) => strtolower($q));
            DB::disableQueryLog();

            $dasOrganizacoes = $consultas->filter(fn (string $q) => str_contains($q, 'from "organizacoes"'));
            $this->assertGreaterThanOrEqual(1, $dasOrganizacoes->count());
            foreach ($dasOrganizacoes as $q) {
                $this->assertStringNotContainsString(' where ', $q, 'a listagem de organizações não pode ter filtro');
            }
        }
    }

    // ---- mesmas permissões administrativas -------------------------------------------------------------

    public function test_cada_superadmin_edita_e_muda_a_situacao_da_organizacao_do_outro(): void
    {
        $porUm = $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');
        $porDois = $this->cadastrar($this->superadmin2, 'Escola do Superadmin 2', '33.333.333/3333-33');

        // O 2 mexe na do 1 ...
        $this->como($this->superadmin2)->patchJson("/api/v1/organizacoes/{$porUm}", ['nome' => 'Renomeada pelo 2'])
            ->assertOk()->assertJsonPath('organizacao.nome', 'Renomeada pelo 2');
        $this->como($this->superadmin2)->postJson("/api/v1/organizacoes/{$porUm}/desativar")->assertOk()->assertJsonPath('organizacao.ativo', false);
        $this->como($this->superadmin2)->postJson("/api/v1/organizacoes/{$porUm}/ativar")->assertOk()->assertJsonPath('organizacao.ativo', true);

        // ... e o 1 mexe na do 2.
        $this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$porDois}", ['cidade' => 'Limeira'])
            ->assertOk()->assertJsonPath('organizacao.cidade', 'Limeira');
        $this->como($this->superadmin)->postJson("/api/v1/organizacoes/{$porDois}/desativar")->assertOk();
        $this->assertFalse(Organizacao::findOrFail($porDois)->ativo);

        // As do seed/teste (A e B), que nenhum dos dois cadastrou pela API, também.
        $this->como($this->superadmin2)->patchJson("/api/v1/organizacoes/{$this->orgB->id}", ['nome' => 'B pelo 2'])->assertOk();
        $this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$this->orgA->id}", ['nome' => 'A pelo 1'])->assertOk();
    }

    public function test_o_administrador_inicial_designado_por_um_e_acompanhado_pelo_outro(): void
    {
        $id = $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');

        $this->como($this->superadmin)->postJson("/api/v1/organizacoes/{$id}/administrador-inicial", ['name' => 'Diretora', 'email' => 'diretora@escola.invalid'])
            ->assertCreated()->assertJsonPath('organizacao.administracao.situacao', 'aguardando_primeiro_acesso');

        // O outro superadmin vê a situação e, antes da ativação, reemite a senha e corrige o e-mail.
        $this->como($this->superadmin2)->getJson("/api/v1/organizacoes/{$id}")->assertOk()
            ->assertJsonPath('organizacao.administracao.administrador_inicial.email', 'diretora@escola.invalid');
        $this->como($this->superadmin2)->postJson("/api/v1/organizacoes/{$id}/administrador-inicial/senha")->assertOk();
        $this->como($this->superadmin2)->patchJson("/api/v1/organizacoes/{$id}/administrador-inicial", ['email' => 'corrigido@escola.invalid'])
            ->assertOk()->assertJsonPath('organizacao.administracao.administrador_inicial.email', 'corrigido@escola.invalid');

        // E a regra "uma única designação" vale para os dois: o segundo superadmin também recebe 409.
        $this->como($this->superadmin2)->postJson("/api/v1/organizacoes/{$id}/administrador-inicial", ['name' => 'Outro', 'email' => 'outro@escola.invalid'])
            ->assertStatus(409);
    }

    // ---- trocar de conta / novo superadmin / desativar quem cadastrou -----------------------------------

    public function test_trocar_de_conta_novo_superadmin_ou_desativar_quem_cadastrou_nao_oculta_nada(): void
    {
        $porUm = $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');
        $todas = [$this->orgA->id, $this->orgB->id, $porUm];
        sort($todas);

        // Um terceiro superadmin, criado DEPOIS, já vê tudo.
        $super3 = $this->criarUsuario('superadmin', null, 'super3@teste.invalid');
        $this->assertSame($todas, $this->idsVistosPor($super3));

        // Quem cadastrou sai de cena (desativado): as organizações dele continuam para os demais.
        $this->superadmin->forceFill(['ativo' => false])->save();
        $this->assertSame($todas, $this->idsVistosPor($this->superadmin2));
        $this->assertSame($todas, $this->idsVistosPor($super3));
        $this->como($this->superadmin2)->patchJson("/api/v1/organizacoes/{$porUm}", ['nome' => 'Segue editável'])->assertOk();

        // Trocar de conta no MESMO navegador (logout do 2, login do 3) mostra a mesma lista.
        $login2 = $this->outroNavegador()->login('super2@teste.invalid')->assertOk();
        $lista2 = $this->novaRequisicao()->usarCookieDeSessaoDe($login2)->daSpa()->getJson('/api/v1/organizacoes')->assertOk()->json('organizacoes');
        $login3 = $this->outroNavegador()->login('super3@teste.invalid')->assertOk();
        $lista3 = $this->novaRequisicao()->usarCookieDeSessaoDe($login3)->daSpa()->getJson('/api/v1/organizacoes')->assertOk()->json('organizacoes');
        $this->assertSame($lista2, $lista3);
        $this->assertCount(3, $lista3);
    }

    // ---- continuam sem dado operacional e sem usuários --------------------------------------------------

    public function test_nenhum_dos_dois_superadmins_alcanca_dado_operacional_ou_de_usuarios(): void
    {
        foreach ([$this->superadmin, $this->superadmin2] as $ator) {
            foreach ([
                '/api/v1/lixeiras', "/api/v1/lixeiras/{$this->lixeiraA->id}", "/api/v1/lixeiras/{$this->lixeiraB->id}/leituras",
                '/api/v1/alertas', '/api/v1/dispositivos', '/api/v1/usuarios', "/api/v1/usuarios/{$this->adminA->id}",
                "/api/v1/lixeiras/{$this->lixeiraA->id}/coletas", "/api/v1/lixeiras/{$this->lixeiraA->id}/instalacoes",
            ] as $rota) {
                $resposta = $this->como($ator)->getJson($rota);
                $this->assertErroApiSemDetalhes($resposta, 403, 'acesso_negado');
                foreach (['REN-001', 'LXB-001', 'teste.invalid'] as $dado) {
                    $this->assertStringNotContainsString($dado, $resposta->getContent());
                }
            }
        }
    }

    public function test_a_resposta_de_organizacoes_nao_traz_dado_operacional_para_nenhum_dos_dois(): void
    {
        $this->cadastrar($this->superadmin, 'Escola do Superadmin 1', '11.111.111/1111-11');

        foreach ([$this->superadmin, $this->superadmin2] as $ator) {
            $corpo = $this->como($ator)->getJson('/api/v1/organizacoes')->assertOk()->getContent();
            foreach (['REN-001', 'LXB-001', 'latitude', 'leitura', 'alerta', 'coleta', 'dispositivo', 'operador-a@', 'password'] as $proibido) {
                $this->assertStringNotContainsStringIgnoringCase($proibido, $corpo);
            }
        }
    }

    // ---- admin e operador continuam isolados e não criam superadmin ------------------------------------

    public function test_admin_e_operador_nao_veem_organizacoes_e_continuam_isolados(): void
    {
        foreach ([$this->adminA, $this->operadorA, $this->adminB, $this->operadorB] as $ator) {
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson('/api/v1/organizacoes'), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->postJson('/api/v1/organizacoes', $this->nova('X', '44.444.444/4444-44')), 403, 'acesso_negado');
        }

        // Com dois superadmins existindo, o isolamento por organização é o mesmo de sempre.
        $codigos = fn (Usuario $u) => collect($this->como($u)->getJson('/api/v1/lixeiras')->assertOk()->json('lixeiras'))->pluck('codigo')->all();
        $this->assertSame(['REN-001'], $codigos($this->adminA));
        $this->assertSame(['LXB-001'], $codigos($this->adminB));
        $this->assertErroApiSemDetalhes($this->como($this->adminA)->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}"), 404, 'recurso_nao_encontrado');
    }

    public function test_ninguem_cria_nem_promove_superadmin_pela_api(): void
    {
        $antes = Usuario::where('papel', 'superadmin')->count();
        $corpo = ['name' => 'Novo Super', 'email' => 'super-novo@teste.invalid', 'papel' => 'superadmin'];

        // Admin: 422 (papel fora de admin/operador). Operador e superadmins: 403.
        $this->assertErroApi($this->como($this->adminA)->postJson('/api/v1/usuarios', $corpo), 422, 'validacao_falhou');
        $this->assertErroApi($this->como($this->adminA)->patchJson("/api/v1/usuarios/{$this->operadorA->id}", ['papel' => 'superadmin']), 422, 'validacao_falhou');
        $this->assertErroApiSemDetalhes($this->como($this->operadorA)->postJson('/api/v1/usuarios', $corpo), 403, 'acesso_negado');
        foreach ([$this->superadmin, $this->superadmin2] as $ator) {
            $this->assertErroApiSemDetalhes($this->como($ator)->postJson('/api/v1/usuarios', $corpo), 403, 'acesso_negado');
        }

        $this->assertSame($antes, Usuario::where('papel', 'superadmin')->count());
        $this->assertSame('operador', $this->operadorA->fresh()->papel);
        $this->assertSame(0, Usuario::where('email', 'super-novo@teste.invalid')->count());
    }
}
