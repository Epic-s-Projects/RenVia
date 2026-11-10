<?php

namespace Tests\Feature;

use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Models\Usuario;
use Database\Seeders\LixeiraSeeder;
use Database\Seeders\OrganizacaoSeeder;
use Illuminate\Testing\TestResponse;

/**
 * Cenário dos testes de autenticação e multi-tenancy (Etapa 18): DUAS organizações.
 *
 * - Organização A: a dos seeders (FHO, CNPJ sintético 11.111.111/0001-91) e a lixeira REN-001.
 * - Organização B: criada aqui, com CNPJ SINTÉTICO 22.222.222/0001-91 (dígitos verificadores
 *   válidos, raiz obviamente fictícia) e a lixeira LXB-001.
 * - Usuários: superadmin, admin e operador de A, admin e operador de B. Todos com a mesma senha
 *   fictícia. Criados direto pelo Model: os seeders não mudam e não dependem de SEED_*_PASSWORD.
 *
 * Roda em renvia_test (phpunit.xml força DB_DATABASE). Nunca toca no banco renvia.
 */
trait PreparaDuasOrganizacoes
{
    protected const SENHA = 'senha-de-teste-123';

    /** Origem do frontend nos testes: phpunit.xml define SANCTUM_STATEFUL_DOMAINS=localhost:5173. */
    protected const ORIGEM_SPA = 'http://localhost:5173';

    protected Organizacao $orgA;

    protected Organizacao $orgB;

    protected Lixeira $lixeiraA;

    protected Lixeira $lixeiraB;

    protected Usuario $superadmin;

    protected Usuario $adminA;

    protected Usuario $operadorA;

    protected Usuario $adminB;

    protected Usuario $operadorB;

    protected function prepararDuasOrganizacoes(): void
    {
        $this->seed([OrganizacaoSeeder::class, LixeiraSeeder::class]);

        $this->orgA = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();
        $this->lixeiraA = Lixeira::where('codigo', LixeiraSeeder::CODIGO)->firstOrFail();

        $this->orgB = Organizacao::create([
            'nome' => 'Organização B (teste)',
            'cnpj' => '22.222.222/0001-91',
            'tipo' => 'universidade',
            'email' => 'contato-b@exemplo.invalid',
            'telefone' => '(00) 00000-0000',
            'cidade' => 'Limeira',
            'estado' => 'SP',
        ]);

        $this->lixeiraB = Lixeira::create([
            'organizacao_id' => $this->orgB->id,
            'codigo' => 'LXB-001',
            'descricao' => 'Lixeira da organização B (teste)',
            'latitude' => '0.000000',
            'longitude' => '0.000000',
            'altura_util_mm' => 260,
            'zona_morta_mm' => 20,
            'volume_util_l' => '10.00',
        ]);

        $this->superadmin = $this->criarUsuario('superadmin', null, 'super@teste.invalid');
        $this->adminA = $this->criarUsuario('admin', $this->orgA, 'admin-a@teste.invalid');
        $this->operadorA = $this->criarUsuario('operador', $this->orgA, 'operador-a@teste.invalid');
        $this->adminB = $this->criarUsuario('admin', $this->orgB, 'admin-b@teste.invalid');
        $this->operadorB = $this->criarUsuario('operador', $this->orgB, 'operador-b@teste.invalid');
    }

    /**
     * Conta do cenário de teste. Etapa 24: nasce com a senha JÁ DEFINIDA (senha_definida_em = agora),
     * como as contas anteriores à etapa e as dos seeders: os testes que não tratam de primeiro acesso
     * não podem ser barrados pelo 403 senha_pendente.
     *
     * Contas pendentes de primeiro acesso: criarUsuarioPendente(), ou criadas PELA API (POST /usuarios,
     * administrador inicial), que é como nascem de verdade.
     */
    protected function criarUsuario(string $papel, ?Organizacao $organizacao, string $email, bool $ativo = true): Usuario
    {
        $usuario = Usuario::create([
            'organizacao_id' => $organizacao?->id,
            'name' => ucfirst($papel).' '.$email,
            'email' => $email,
            'password' => self::SENHA,
            'papel' => $papel,
            'ativo' => $ativo,
        ]);
        $usuario->forceFill(['senha_definida_em' => now()])->save();

        return $usuario;
    }

    /** Conta com senha gerada por terceiro e ainda não trocada (senha_definida_em NULL). */
    protected function criarUsuarioPendente(string $papel, ?Organizacao $organizacao, string $email): Usuario
    {
        return Usuario::create([
            'organizacao_id' => $organizacao?->id,
            'name' => ucfirst($papel).' '.$email,
            'email' => $email,
            'password' => self::SENHA,
            'papel' => $papel,
        ]);
    }

    /** Cabeçalhos de um pedido vindo do React: sem Origin o Sanctum não liga sessão nem CSRF. */
    protected function daSpa(): static
    {
        return $this->withHeaders(['Origin' => self::ORIGEM_SPA, 'Accept' => 'application/json']);
    }

    protected function login(string $email, string $senha = self::SENHA): TestResponse
    {
        return $this->daSpa()->postJson('/api/v1/auth/login', ['email' => $email, 'password' => $senha]);
    }

    /**
     * Simula uma requisição NOVA do navegador: o guard esquece o usuário que guardou em memória e
     * precisa reler a sessão. Sem isso, o PHPUnit reaproveita o usuário da requisição anterior e um
     * logout "quebrado" passaria no teste.
     */
    protected function novaRequisicao(): static
    {
        $this->app['auth']->forgetGuards();

        // Etapa 24: o objeto de sessão (Store) é o MESMO entre as requisições de um teste, e o
        // StartSession MESCLA (array_replace) o que lê do handler ao que já está em memória. Sem
        // esvaziá-lo, uma requisição sem cookie (ou com o cookie de outra sessão) herdava o login da
        // requisição anterior. O que importa já foi gravado no handler ao fim da requisição anterior.
        $sessao = $this->app['session']->driver();
        $sessao->flush();
        $sessao->setId(null);

        return $this;
    }

    /**
     * Outra pessoa, em outro navegador: o withHeaders() e o withCookie() do PHPUnit PERSISTEM entre
     * requisições, então sem isto o pedido do admin sairia com o cookie de sessão do operador.
     */
    protected function outroNavegador(): static
    {
        $this->flushHeaders();
        $this->defaultCookies = [];
        $this->unencryptedCookies = [];
        $this->withCredentials = false;

        return $this->novaRequisicao();
    }

    /**
     * O PHPUnit NÃO carrega cookies de uma requisição para a outra. Isto copia o cookie de sessão
     * de uma resposta para as próximas requisições, como o navegador faria. (O cliente de teste
     * criptografa o valor de novo antes de enviar, como o EncryptCookies espera.)
     *
     * Etapa 24: withCredentials() é OBRIGATÓRIO. getJson()/postJson()/putJson() do Laravel NÃO
     * enviam os cookies sem ele (prepareCookiesForJsonRequest). Até a Etapa 23 o cookie nunca chegava
     * ao servidor nos testes de "sessão real", que passavam pela sessão herdada em memória (ver
     * novaRequisicao()). Agora o cookie é enviado de fato, como o navegador faz.
     */
    protected function usarCookieDeSessaoDe(TestResponse $resposta): static
    {
        $nome = config('session.cookie');
        $cookie = $resposta->getCookie($nome);
        $this->assertNotNull($cookie, "A resposta não trouxe o cookie de sessão {$nome}.");

        return $this->withCredentials()->withCookie($nome, $cookie->getValue());
    }
}
