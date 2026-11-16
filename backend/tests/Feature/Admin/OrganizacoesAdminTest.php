<?php

namespace Tests\Feature\Admin;

use App\Models\Organizacao;
use App\Models\Usuario;
use App\Rules\Cnpj;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Validator;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Organizações (Etapa 20): só o superadmin. CNPJ formatado (14 dígitos), SEM conferir dígitos
 * verificadores: decisão acadêmica de demonstração (§6.4).
 */
class OrganizacoesAdminTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prepararDuasOrganizacoes();
    }

    private function como(Usuario $usuario): static
    {
        return $this->outroNavegador()->actingAs($usuario, 'web');
    }

    private function nova(array $campos = []): array
    {
        return array_merge([
            'nome' => 'Escola Teste',
            'cnpj' => '11.444.777/0001-61',
            'tipo' => 'escola',
            'email' => 'contato@escola.invalid',
            'telefone' => '(19) 0000-0000',
            'cidade' => 'Araras',
            'estado' => 'SP',
        ], $campos);
    }

    private function criar(Usuario $ator, array $corpo): TestResponse
    {
        return $this->como($ator)->postJson('/api/v1/organizacoes', $corpo);
    }

    public function test_superadmin_cria_organizacao_com_cnpj_formatado(): void
    {
        $resposta = $this->criar($this->superadmin, $this->nova())->assertCreated();

        $resposta->assertJsonPath('organizacao.cnpj', '11.444.777/0001-61')
            ->assertJsonPath('organizacao.ativo', true)
            ->assertJsonPath('organizacao.tipo', 'escola');
        $this->assertSame('11.444.777/0001-61', Organizacao::findOrFail($resposta->json('organizacao.id'))->cnpj);
    }

    /** @return array<string, array{0: array<string, mixed>, 1: string, 2?: bool}> */
    public static function corposInvalidos(): array
    {
        return [
            'cnpj sem máscara' => [['cnpj' => '11444777000161'], 'cnpj'],
            'cnpj com menos de 14 dígitos' => [['cnpj' => '11.444.777/0001-6'], 'cnpj'],
            'cnpj com mais de 14 dígitos' => [['cnpj' => '11.444.777/0001-611'], 'cnpj'],
            'cnpj com 14 dígitos mas fora da máscara' => [['cnpj' => '11.444.7770001-61'], 'cnpj'],
            'cnpj com letra' => [['cnpj' => '11.444.777/0001-6A'], 'cnpj'],
            'cnpj vazio' => [['cnpj' => ''], 'cnpj'],
            'cnpj fictício já usado (dígitos iguais)' => [['cnpj' => '11.111.111/1111-11'], 'cnpj', true],
            'cnpj já usado' => [['cnpj' => '22.222.222/0001-91'], 'cnpj'],
            'tipo inexistente' => [['tipo' => 'ong'], 'tipo'],
            'estado minúsculo' => [['estado' => 'sp'], 'estado'],
            'e-mail inválido' => [['email' => 'x'], 'email'],
            'nome vazio' => [['nome' => ''], 'nome'],
            'ativo' => [['ativo' => false], 'ativo'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_responde_422(array $campos, string $campo, bool $jaExisteFicticio = false): void
    {
        if ($jaExisteFicticio) {
            $this->criar($this->superadmin, $this->nova($campos))->assertCreated();
            $this->assertSame(3, Organizacao::count());
            $this->assertErroApi($this->criar($this->superadmin, $this->nova($campos)), 422, 'validacao_falhou');
            $this->assertSame(3, Organizacao::count());

            return;
        }

        $corpo = $this->assertErroApi($this->criar($this->superadmin, $this->nova($campos)), 422, 'validacao_falhou');

        $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        $this->assertSame(2, Organizacao::count());
    }

    /** @return array<string, array{0: string}> */
    public static function cnpjsAceitos(): array
    {
        return [
            'dígitos verificadores válidos' => ['11.444.777/0001-61'],
            'dígitos verificadores inválidos' => ['11.444.777/0001-62'],
            'fictício de dígitos iguais' => ['11.111.111/1111-11'],
            'zeros' => ['00.000.000/0000-00'],
            'sequência qualquer' => ['12.345.678/9012-34'],
        ];
    }

    /** Decisão acadêmica (CLAUDE.md §6.4): só formato e unicidade, nunca os dígitos verificadores. */
    #[DataProvider('cnpjsAceitos')]
    public function test_cnpj_de_14_digitos_formatado_e_aceito_mesmo_sem_digitos_verificadores_validos(string $cnpj): void
    {
        $resposta = $this->criar($this->superadmin, $this->nova(['cnpj' => $cnpj]))->assertCreated();

        $resposta->assertJsonPath('organizacao.cnpj', $cnpj);
        // Persistência: gravado formatado, exatamente como veio (CHAR(18)).
        $this->assertSame($cnpj, Organizacao::findOrFail($resposta->json('organizacao.id'))->cnpj);
    }

    public function test_regra_cnpj_confere_so_o_formato_e_nao_aceita_quebra_de_linha_no_fim(): void
    {
        $passa = fn (mixed $v): bool => Validator::make(['cnpj' => $v], ['cnpj' => [new Cnpj]])->passes();

        $this->assertTrue($passa('11.111.111/1111-11'));
        $this->assertTrue($passa('11.444.777/0001-62'));
        $this->assertFalse($passa(sprintf('11.444.777/0001-61%s', chr(10))));
        $this->assertFalse($passa('11444777000161'));
        $this->assertFalse($passa(11444777000161));
        $this->assertFalse($passa(null));
    }

    public function test_edicao_aceita_cnpj_ficticio_e_mantem_a_unicidade(): void
    {
        $this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$this->orgB->id}", ['cnpj' => '11.111.111/1111-11'])
            ->assertOk()->assertJsonPath('organizacao.cnpj', '11.111.111/1111-11');
        $this->assertSame('11.111.111/1111-11', $this->orgB->fresh()->cnpj);

        // A mesma regra do POST vale no PATCH: formato errado e CNPJ de outra organização continuam recusados.
        foreach (['11.111.111/1111-1', '11111111111111', $this->orgA->cnpj] as $invalido) {
            $this->assertErroApi($this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$this->orgB->id}", ['cnpj' => $invalido]), 422, 'validacao_falhou');
        }
        $this->assertSame('11.111.111/1111-11', $this->orgB->fresh()->cnpj);
    }

    public function test_cnpj_obrigatorio_na_criacao_e_telefone_continua_texto_livre_do_contrato(): void
    {
        $corpo = $this->nova();
        unset($corpo['cnpj']);
        $this->assertErroApi($this->criar($this->superadmin, $corpo), 422, 'validacao_falhou');

        // O backend não impõe formato de telefone (fixo de 10 dígitos, celular formatado ou legado).
        foreach (['(19) 98250-1287', '(19) 3000-0000'] as $i => $telefone) {
            $this->criar($this->superadmin, $this->nova(['cnpj' => "33.333.333/000{$i}-00", 'telefone' => $telefone]))
                ->assertCreated()->assertJsonPath('organizacao.telefone', $telefone);
        }
    }

    public function test_admin_e_operador_recebem_403_em_tudo_antes_de_qualquer_validacao_ou_busca(): void
    {
        foreach ([$this->adminA, $this->operadorA] as $ator) {
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson('/api/v1/organizacoes'), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson("/api/v1/organizacoes/{$this->orgA->id}"), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson('/api/v1/organizacoes/999999'), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->criar($ator, ['cnpj' => 'invalido']), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->criar($ator, $this->nova(['cnpj' => '11.111.111/1111-11'])), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->patchJson("/api/v1/organizacoes/{$this->orgA->id}", ['nome' => 'x']), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->postJson("/api/v1/organizacoes/{$this->orgB->id}/desativar"), 403, 'acesso_negado');
        }

        $this->assertTrue($this->orgB->fresh()->ativo);
    }

    public function test_atualizacao_parcial_e_o_proprio_cnpj_nao_conflita(): void
    {
        $this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$this->orgB->id}", ['nome' => 'B Renomeada', 'cnpj' => '22.222.222/0001-91'])
            ->assertOk()->assertJsonPath('organizacao.nome', 'B Renomeada');

        $this->assertErroApi($this->como($this->superadmin)->patchJson("/api/v1/organizacoes/{$this->orgB->id}", ['cnpj' => $this->orgA->cnpj]), 422, 'validacao_falhou');
        $this->assertErroApiSemDetalhes($this->como($this->superadmin)->patchJson('/api/v1/organizacoes/999999', ['nome' => 'x']), 404, 'recurso_nao_encontrado');
    }

    public function test_lista_e_detalhe(): void
    {
        $this->assertSame(2, $this->como($this->superadmin)->getJson('/api/v1/organizacoes')->assertOk()->json('paginacao.total'));
        $this->como($this->superadmin)->getJson("/api/v1/organizacoes/{$this->orgA->id}")->assertOk()->assertJsonPath('organizacao.cnpj', $this->orgA->cnpj);
    }

    public function test_desativar_tira_o_acesso_dos_usuarios_e_ativar_devolve(): void
    {
        $this->como($this->superadmin)->postJson("/api/v1/organizacoes/{$this->orgB->id}/desativar")->assertOk()->assertJsonPath('organizacao.ativo', false);

        $this->outroNavegador();
        $this->assertErroApiSemDetalhes($this->login($this->adminB->email), 401, 'credenciais_invalidas');

        $this->como($this->superadmin)->postJson("/api/v1/organizacoes/{$this->orgB->id}/ativar")->assertOk();
        $this->outroNavegador();
        $this->login($this->adminB->email)->assertOk();
    }
}
