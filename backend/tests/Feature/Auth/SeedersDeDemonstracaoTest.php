<?php

namespace Tests\Feature\Auth;

use App\Models\Usuario;
use Database\Seeders\OrganizacaoSeeder;
use Database\Seeders\UsuarioSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Arr;
use Tests\Feature\Api\VerificaErroApi;
use Tests\Feature\PreparaDuasOrganizacoes;
use Tests\TestCase;

/**
 * Etapa 24: as contas de DEMONSTRAÇÃO dos seeders (superadmin, admin e operador) têm a senha escolhida
 * pelo próprio desenvolvedor (SEED_*_PASSWORD) e fazem login SEM troca obrigatória.
 * Roda em renvia_test (phpunit.xml); as senhas abaixo são fictícias, só deste teste.
 */
class SeedersDeDemonstracaoTest extends TestCase
{
    use PreparaDuasOrganizacoes;
    use RefreshDatabase;
    use VerificaErroApi;

    private const SENHAS = [
        'SEED_SUPERADMIN_PASSWORD' => 'seed-super-ficticia-1',
        'SEED_ADMIN_PASSWORD' => 'seed-admin-ficticia-1',
        'SEED_OPERADOR_PASSWORD' => 'seed-operador-ficticia-1',
    ];

    private array $anteriores = [];

    protected function setUp(): void
    {
        parent::setUp();
        foreach (self::SENHAS as $nome => $valor) {
            $this->anteriores[$nome] = [$_ENV[$nome] ?? null, $_SERVER[$nome] ?? null, getenv($nome)];
            $_ENV[$nome] = $_SERVER[$nome] = $valor;
            putenv("{$nome}={$valor}");
        }
    }

    protected function tearDown(): void
    {
        foreach ($this->anteriores as $nome => [$env, $server, $putenv]) {
            $env === null ? Arr::forget($_ENV, $nome) : $_ENV[$nome] = $env;
            $server === null ? Arr::forget($_SERVER, $nome) : $_SERVER[$nome] = $server;
            putenv($putenv === false ? $nome : "{$nome}={$putenv}");
        }
        parent::tearDown();
    }

    public function test_contas_dos_seeders_nao_ficam_pendentes_e_fazem_login(): void
    {
        $this->seed([OrganizacaoSeeder::class, UsuarioSeeder::class]);

        foreach ([
            'superadmin@renvia.invalid' => 'SEED_SUPERADMIN_PASSWORD',
            'admin@renvia.invalid' => 'SEED_ADMIN_PASSWORD',
            'operador@renvia.invalid' => 'SEED_OPERADOR_PASSWORD',
        ] as $email => $variavel) {
            $this->assertNotNull(Usuario::where('email', $email)->value('senha_definida_em'), "{$email} ficou pendente.");

            $login = $this->outroNavegador()->login($email, self::SENHAS[$variavel])->assertOk()
                ->assertJsonPath('usuario.precisa_trocar_senha', false);
            $rota = $email === 'superadmin@renvia.invalid' ? '/api/v1/organizacoes' : '/api/v1/lixeiras';
            $this->novaRequisicao()->usarCookieDeSessaoDe($login)->daSpa()->getJson($rota)->assertOk();
        }
    }

    /** Idempotente: rodar de novo não muda senha nem timestamp das contas que já existem. */
    public function test_rodar_de_novo_nao_altera_as_contas(): void
    {
        $this->seed([OrganizacaoSeeder::class, UsuarioSeeder::class]);
        $antes = Usuario::orderBy('id')->get(['id', 'password', 'senha_definida_em'])->toArray();

        $this->travel(1)->hours();
        $this->seed([UsuarioSeeder::class]);

        $this->assertSame($antes, Usuario::orderBy('id')->get(['id', 'password', 'senha_definida_em'])->toArray());
    }
}
