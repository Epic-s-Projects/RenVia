<?php

namespace Tests\Feature\Auth;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaConsultas;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Etapa 24: o superadmin é ADMINISTRADOR INSTITUCIONAL.
 *
 * Ele cadastra organizações e designa o administrador inicial; não lê nem escreve nenhum dado
 * operacional e não administra usuários. Aqui, contra as rotas REAIS:
 * - TODA rota operacional e de usuários, com ids reais das DUAS organizações (na URL e no CORPO) e
 *   ids inexistentes: 403 acesso_negado, resposta idêntica, e o banco não muda;
 * - as respostas institucionais não revelam dado operacional nenhum;
 * - desativar/ativar o cadastro de uma organização não abre acesso aos dados dela.
 */
class SuperadminInstitucionalTest extends TestCase
{
    use PreparaConsultas;
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    /** @var array<string, int> */
    private array $ids;

    protected function setUp(): void
    {
        parent::setUp();
        $this->congelarRelogio();
        $this->prepararDuasOrganizacoes();

        $instalacaoA = $this->dispositivoInstaladoEm($this->lixeiraA, 'ESP-A', 'real');
        $instalacaoB = $this->dispositivoInstaladoEm($this->lixeiraB, 'ESP-B', 'simulado');
        $dispositivoLivreB = $this->novoDispositivo($this->orgB, 'ESP-B-LIVRE');
        $this->leitura($instalacaoA, $this->antes('-30 minutes'), 80);
        $this->leitura($instalacaoB, $this->antes('-30 minutes'), 95);
        $alertaA = $this->alerta($this->lixeiraA, 'nivel_atencao', $this->antes('-1 hour'));
        $alertaB = $this->alerta($this->lixeiraB, 'nivel_critico', $this->antes('-1 hour'));
        $this->operadorB->forceFill(['tag_rfid_uid' => 'TAG-RFID-B'])->save();

        $this->ids = [
            'lixeiraA' => $this->lixeiraA->id, 'lixeiraB' => $this->lixeiraB->id,
            'dispositivoA' => $instalacaoA->dispositivo_id, 'dispositivoB' => $instalacaoB->dispositivo_id,
            'dispositivoLivreB' => $dispositivoLivreB->id,
            'instalacaoA' => $instalacaoA->id, 'instalacaoB' => $instalacaoB->id,
            'alertaA' => $alertaA->id, 'alertaB' => $alertaB->id,
            'adminA' => $this->adminA->id, 'operadorB' => $this->operadorB->id, 'superadmin' => $this->superadmin->id,
            'inexistente' => 999999,
        ];
    }

    /**
     * TODAS as rotas operacionais e de usuários do inventário (ArquiteturaRotasTest), com ids das duas
     * organizações e inexistentes. {x} é trocado pelo id de $this->ids. Corpos válidos de propósito:
     * a recusa tem de vir do PAPEL, não de um 422.
     *
     * @return array<string, array{0: string, 1: string, 2: array<string, mixed>}>
     */
    public static function rotasOperacionais(): array
    {
        $rotas = [];
        foreach (['A', 'B'] as $org) {
            $rotas += [
                "lista de lixeiras ({$org})" => ['GET', '/api/v1/lixeiras', []],
                "detalhe da lixeira {$org}" => ['GET', "/api/v1/lixeiras/{lixeira{$org}}", []],
                "leituras da lixeira {$org}" => ['GET', "/api/v1/lixeiras/{lixeira{$org}}/leituras", []],
                "coletas da lixeira {$org}" => ['GET', "/api/v1/lixeiras/{lixeira{$org}}/coletas", []],
                "registrar coleta {$org}" => ['POST', "/api/v1/lixeiras/{lixeira{$org}}/coletas", []],
                "instalações da lixeira {$org}" => ['GET', "/api/v1/lixeiras/{lixeira{$org}}/instalacoes", []],
                "editar lixeira {$org}" => ['PATCH', "/api/v1/lixeiras/{lixeira{$org}}", ['descricao' => 'pelo superadmin']],
                "desativar lixeira {$org}" => ['POST', "/api/v1/lixeiras/{lixeira{$org}}/desativar", []],
                "ativar lixeira {$org}" => ['POST', "/api/v1/lixeiras/{lixeira{$org}}/ativar", []],
                "reconhecer alerta {$org}" => ['POST', "/api/v1/alertas/{alerta{$org}}/reconhecer", []],
                "detalhe do dispositivo {$org}" => ['GET', "/api/v1/dispositivos/{dispositivo{$org}}", []],
                "editar dispositivo {$org}" => ['PATCH', "/api/v1/dispositivos/{dispositivo{$org}}", ['codigo' => 'INVADIDO']],
                "rotacionar token {$org}" => ['POST', "/api/v1/dispositivos/{dispositivo{$org}}/token", []],
                "desativar dispositivo {$org}" => ['POST', "/api/v1/dispositivos/{dispositivo{$org}}/desativar", []],
                "ativar dispositivo {$org}" => ['POST', "/api/v1/dispositivos/{dispositivo{$org}}/ativar", []],
                "detalhe da instalação {$org}" => ['GET', "/api/v1/instalacoes/{instalacao{$org}}", []],
                "encerrar instalação {$org}" => ['POST', "/api/v1/instalacoes/{instalacao{$org}}/encerrar", []],
            ];
        }

        return $rotas + [
            'lista de alertas' => ['GET', '/api/v1/alertas', []],
            'alertas abertos (contador da sidebar)' => ['GET', '/api/v1/alertas?situacao=aberto', []],
            'alertas por lixeira (filtro)' => ['GET', '/api/v1/alertas?lixeira_id={lixeiraB}', []],
            'lista de dispositivos' => ['GET', '/api/v1/dispositivos', []],
            'criar lixeira com organizacao_id no corpo' => ['POST', '/api/v1/lixeiras', ['organizacao_id' => '{#orgB}', 'codigo' => 'SUPER-1', 'descricao' => 'x', 'latitude' => '0.000000', 'longitude' => '0.000000', 'altura_util_mm' => 260, 'zona_morta_mm' => 20, 'volume_util_l' => 10]],
            'criar dispositivo com organizacao_id no corpo' => ['POST', '/api/v1/dispositivos', ['organizacao_id' => '{#orgB}', 'codigo' => 'SUPER-ESP', 'tipo' => 'real']],
            'criar instalação com ids no corpo' => ['POST', '/api/v1/instalacoes', ['dispositivo_id' => '{#dispositivoLivreB}', 'lixeira_id' => '{#lixeiraA}']],
            'dispositivo inexistente' => ['GET', '/api/v1/dispositivos/{inexistente}', []],
            'lixeira inexistente' => ['GET', '/api/v1/lixeiras/{inexistente}', []],
            // Usuários: o superadmin não administra a equipe de nenhuma organização.
            'lista de usuários' => ['GET', '/api/v1/usuarios', []],
            'lista de admins' => ['GET', '/api/v1/usuarios?papel=admin', []],
            'criar operador' => ['POST', '/api/v1/usuarios', ['organizacao_id' => '{#orgA}', 'name' => 'Novo', 'email' => 'novo@teste.invalid', 'papel' => 'operador']],
            'criar admin adicional' => ['POST', '/api/v1/usuarios', ['organizacao_id' => '{#orgA}', 'name' => 'Novo', 'email' => 'novo@teste.invalid', 'papel' => 'admin']],
            'criar superadmin' => ['POST', '/api/v1/usuarios', ['name' => 'Outro Super', 'email' => 'super-novo@teste.invalid', 'papel' => 'superadmin']],
            'detalhe do admin A' => ['GET', '/api/v1/usuarios/{adminA}', []],
            'detalhe do operador B' => ['GET', '/api/v1/usuarios/{operadorB}', []],
            'detalhe de si mesmo' => ['GET', '/api/v1/usuarios/{superadmin}', []],
            'editar admin' => ['PATCH', '/api/v1/usuarios/{adminA}', ['name' => 'Invadido']],
            'editar operador' => ['PATCH', '/api/v1/usuarios/{operadorB}', ['papel' => 'admin']],
            'desativar admin' => ['POST', '/api/v1/usuarios/{adminA}/desativar', []],
            'reativar admin' => ['POST', '/api/v1/usuarios/{adminA}/ativar', []],
            'desativar operador' => ['POST', '/api/v1/usuarios/{operadorB}/desativar', []],
            'redefinir senha do admin' => ['PUT', '/api/v1/usuarios/{adminA}/senha', []],
            'redefinir senha do operador' => ['PUT', '/api/v1/usuarios/{operadorB}/senha', []],
            'usuário inexistente' => ['GET', '/api/v1/usuarios/{inexistente}', []],
        ];
    }

    private function resolver(string $texto): string
    {
        return preg_replace_callback('/\{(\w+)\}/', fn ($m) => (string) $this->ids[$m[1]], $texto);
    }

    /** Valores do corpo "{#nome}" viram o NÚMERO do id (o corpo é JSON tipado). */
    private function corpo(array $corpo): array
    {
        $ids = $this->ids + ['orgA' => $this->orgA->id, 'orgB' => $this->orgB->id];

        return array_map(fn ($v) => is_string($v) && preg_match('/^\{#(\w+)\}$/', $v, $m) ? $ids[$m[1]] : $v, $corpo);
    }

    /** Retrato do que uma escrita indevida mudaria (arrays, para comparar por valor). */
    private function retrato(): array
    {
        $linhas = fn (string $tabela, array $colunas) => DB::table($tabela)->orderBy('id')->get($colunas)->map(fn ($l) => (array) $l)->all();

        return [
            'lixeiras' => $linhas('lixeiras', ['id', 'descricao', 'ativo', 'updated_at']),
            'dispositivos' => $linhas('dispositivos', ['id', 'codigo', 'ativo', 'token_hash']),
            'instalacoes' => $linhas('instalacoes', ['id', 'encerrada_em']),
            'alertas' => $linhas('alertas', ['id', 'reconhecido_em', 'resolvido_em']),
            'coletas' => DB::table('coletas')->count(),
            'usuarios' => $linhas('usuarios', ['id', 'name', 'email', 'papel', 'ativo', 'password', 'senha_definida_em']),
        ];
    }

    #[DataProvider('rotasOperacionais')]
    public function test_superadmin_recebe_403_em_toda_rota_operacional_e_de_usuarios(string $metodo, string $caminho, array $corpo): void
    {
        $antes = $this->retrato();

        $resposta = $this->outroNavegador()->actingAs($this->superadmin, 'web')
            ->json($metodo, $this->resolver($caminho), $this->corpo($corpo));

        $this->assertErroApiSemDetalhes($resposta, 403, 'acesso_negado');
        $this->assertStringContainsString('institucional', $resposta->json('erro.mensagem'));
        // A recusa vem antes de qualquer busca: nada operacional na resposta.
        foreach (['REN-001', 'LXB-001', 'ESP-A', 'ESP-B', 'teste.invalid', 'TAG-RFID-B'] as $dado) {
            $this->assertStringNotContainsString($dado, $resposta->getContent());
        }
        $this->assertSame($antes, $this->retrato(), 'uma rota recusada não pode alterar o banco');
        $this->assertSame(0, Usuario::whereIn('email', ['novo@teste.invalid', 'super-novo@teste.invalid'])->count());
    }

    /** A resposta não muda conforme o id existe, é de A, é de B ou não existe: não revela nada. */
    public function test_a_recusa_e_identica_para_qualquer_id(): void
    {
        $respostas = collect(['lixeiraA', 'lixeiraB', 'inexistente'])->map(
            fn ($chave) => $this->outroNavegador()->actingAs($this->superadmin, 'web')->getJson("/api/v1/lixeiras/{$this->ids[$chave]}")->getContent()
        );

        $this->assertCount(1, $respostas->unique());
    }

    /** O 403 é do PAPEL: o mesmo pedido, feito pelo admin, funciona (não é uma rota quebrada). */
    public function test_admin_da_organizacao_continua_acessando_as_mesmas_rotas(): void
    {
        $this->outroNavegador()->actingAs($this->adminA, 'web')->getJson("/api/v1/lixeiras/{$this->lixeiraA->id}")->assertOk();
        $this->outroNavegador()->actingAs($this->operadorA, 'web')->getJson('/api/v1/alertas')->assertOk();
        $this->outroNavegador()->actingAs($this->adminB, 'web')->getJson("/api/v1/dispositivos/{$this->ids['dispositivoB']}")->assertOk();
    }

    /** Rotas de dispositivo não aceitam sessão de usuário nenhuma, inclusive a do superadmin. */
    public function test_superadmin_nao_alcanca_as_rotas_de_dispositivo(): void
    {
        foreach ([['POST', '/api/v1/eventos'], ['POST', '/api/v1/telemetria'], ['GET', '/api/v1/dispositivo']] as [$metodo, $caminho]) {
            $this->assertErroApiSemDetalhes($this->outroNavegador()->actingAs($this->superadmin, 'web')->json($metodo, $caminho, []), 401, 'nao_autenticado');
        }
    }

    // ---- respostas institucionais ------------------------------------------------------------------

    /** As chaves EXATAS da organização: cadastro + administração inicial. Nada operacional. */
    public function test_respostas_institucionais_nao_expoem_dados_operacionais(): void
    {
        $detalhe = $this->outroNavegador()->actingAs($this->superadmin, 'web')->getJson("/api/v1/organizacoes/{$this->orgB->id}")->assertOk();
        $lista = $this->outroNavegador()->actingAs($this->superadmin, 'web')->getJson('/api/v1/organizacoes')->assertOk();

        $esperadas = ['id', 'nome', 'cnpj', 'tipo', 'email', 'telefone', 'cidade', 'estado', 'ativo', 'criado_em', 'administracao'];
        $this->assertEqualsCanonicalizing($esperadas, array_keys($detalhe->json('organizacao')));
        foreach ($lista->json('organizacoes') as $item) {
            $this->assertEqualsCanonicalizing($esperadas, array_keys($item));
            $this->assertEqualsCanonicalizing(['situacao', 'administrador_inicial'], array_keys($item['administracao']));
        }
        $this->assertEqualsCanonicalizing(['name', 'email', 'ativo', 'senha_pendente'], array_keys($detalhe->json('organizacao.administracao.administrador_inicial')));

        foreach ([$detalhe, $lista] as $resposta) {
            $corpo = $resposta->getContent();
            foreach (['REN-001', 'LXB-001', 'ESP-A', 'ESP-B', 'latitude', 'longitude', 'lixeira', 'dispositivo', 'leitura', 'alerta', 'coleta', 'ocupacao', 'total_', 'quantidade'] as $proibido) {
                $this->assertStringNotContainsStringIgnoringCase($proibido, $corpo, "dado operacional na resposta institucional: {$proibido}");
            }
            // Nenhum operador, nenhum RFID, nenhuma credencial.
            foreach (['operador-a@', 'operador-b@', 'TAG-RFID-B', 'password', '$2y$', 'senha_temporaria', 'token'] as $proibido) {
                $this->assertStringNotContainsString($proibido, $corpo);
            }
        }
    }

    /** Desativar o cadastro institucional não dá acesso aos dados; reativar também não. */
    public function test_desativar_a_organizacao_nao_abre_acesso_aos_dados_dela(): void
    {
        $como = fn () => $this->outroNavegador()->actingAs($this->superadmin, 'web');

        $como()->postJson("/api/v1/organizacoes/{$this->orgB->id}/desativar")->assertOk()->assertJsonPath('organizacao.ativo', false);
        $this->assertErroApiSemDetalhes($como()->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}"), 403, 'acesso_negado');
        $this->assertErroApiSemDetalhes($como()->getJson('/api/v1/usuarios'), 403, 'acesso_negado');

        $como()->postJson("/api/v1/organizacoes/{$this->orgB->id}/ativar")->assertOk();
        $this->assertErroApiSemDetalhes($como()->getJson("/api/v1/lixeiras/{$this->lixeiraB->id}"), 403, 'acesso_negado');
    }

    /** O superadmin continua com a própria sessão (as rotas /auth/*, que valem para todos os papéis). */
    public function test_superadmin_usa_a_propria_sessao(): void
    {
        $login = $this->login('super@teste.invalid')->assertOk()->assertJsonPath('usuario.papel', 'superadmin');

        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/auth/me')
            ->assertOk()->assertJsonPath('usuario.organizacao', null)->assertJsonPath('usuario.precisa_trocar_senha', false);
        $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/organizacoes')->assertOk();
        $this->assertErroApiSemDetalhes($this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson('/api/v1/lixeiras'), 403, 'acesso_negado');
    }
}
