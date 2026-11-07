<?php

namespace Tests\Feature\Admin;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Organizações (Etapa 20): só o superadmin. CNPJ formatado com dígitos verificadores (§6.4).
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

    /** @return array<string, array{0: array<string, mixed>, 1: string}> */
    public static function corposInvalidos(): array
    {
        return [
            'cnpj sem máscara' => [['cnpj' => '11444777000161'], 'cnpj'],
            'cnpj com dígito errado' => [['cnpj' => '11.444.777/0001-62'], 'cnpj'],
            'cnpj repetido (dígitos iguais)' => [['cnpj' => '00.000.000/0000-00'], 'cnpj'],
            'cnpj já usado' => [['cnpj' => '22.222.222/0001-91'], 'cnpj'],
            'tipo inexistente' => [['tipo' => 'ong'], 'tipo'],
            'estado minúsculo' => [['estado' => 'sp'], 'estado'],
            'e-mail inválido' => [['email' => 'x'], 'email'],
            'nome vazio' => [['nome' => ''], 'nome'],
            'ativo' => [['ativo' => false], 'ativo'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_responde_422(array $campos, string $campo): void
    {
        $corpo = $this->assertErroApi($this->criar($this->superadmin, $this->nova($campos)), 422, 'validacao_falhou');

        $this->assertObjectHasProperty($campo, $corpo->erro->detalhes);
        $this->assertSame(2, Organizacao::count());
    }

    public function test_admin_e_operador_recebem_403_em_tudo_antes_de_qualquer_validacao_ou_busca(): void
    {
        foreach ([$this->adminA, $this->operadorA] as $ator) {
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson('/api/v1/organizacoes'), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson("/api/v1/organizacoes/{$this->orgA->id}"), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->como($ator)->getJson('/api/v1/organizacoes/999999'), 403, 'acesso_negado');
            $this->assertErroApiSemDetalhes($this->criar($ator, ['cnpj' => 'invalido']), 403, 'acesso_negado');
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
