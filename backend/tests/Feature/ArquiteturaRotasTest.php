<?php

namespace Tests\Feature;

use Illuminate\Routing\Route as Rota;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;
use Tests\TestCase;

/**
 * Regras de arquitetura da Etapa 18 conferidas por teste, para não dependerem de memória.
 *
 * O isolamento por organização é um scope LOCAL, chamado explicitamente (CLAUDE.md §7). O risco
 * dessa escolha é uma rota de usuário ficar sem autenticação: ela devolveria tudo. Este teste é a
 * barreira: toda rota de /api/v1 é de dispositivo, pública por decisão (lista abaixo), ou exige
 * auth:sanctum + usuario.ativo.
 */
class ArquiteturaRotasTest extends TestCase
{
    /** Rotas públicas de propósito. Acrescentar aqui exige justificativa. */
    private const PUBLICAS = [
        'GET api/v1/health',      // saber se a API está de pé
        'POST api/v1/auth/login', // não há sessão antes do login
    ];

    /** @return list<Rota> */
    private function rotasDaApi(): array
    {
        return array_values(array_filter(
            Route::getRoutes()->getRoutes(),
            fn (Rota $rota) => str_starts_with($rota->uri(), 'api/v1/'),
        ));
    }

    private function nome(Rota $rota): string
    {
        return collect($rota->methods())->reject(fn ($m) => $m === 'HEAD')->first().' '.$rota->uri();
    }

    public function test_toda_rota_da_api_e_de_dispositivo_publica_ou_exige_sessao_de_usuario_ativo(): void
    {
        $rotas = $this->rotasDaApi();
        $this->assertNotEmpty($rotas);

        foreach ($rotas as $rota) {
            $middleware = $rota->gatherMiddleware();
            $nome = $this->nome($rota);

            if (in_array($nome, self::PUBLICAS, true)) {
                continue;
            }

            if (in_array('dispositivo', $middleware, true)) {
                // Rota de dispositivo: nunca passa por sessão, cookie ou CSRF.
                $this->assertNotContains(EnsureFrontendRequestsAreStateful::class, $middleware, "{$nome}: rota de dispositivo com sessão.");
                $this->assertNotContains('auth:sanctum', $middleware, "{$nome}: rota de dispositivo com auth de usuário.");

                continue;
            }

            $this->assertContains('auth:sanctum', $middleware, "{$nome}: rota de usuário sem auth:sanctum.");
            $this->assertContains('usuario.ativo', $middleware, "{$nome}: rota de usuário sem usuario.ativo.");
            $this->assertContains(EnsureFrontendRequestsAreStateful::class, $middleware, "{$nome}: rota de usuário sem sessão SPA.");
        }
    }

    /** Etapa 24: as ÚNICAS rotas de usuário liberadas a quem ainda não definiu a senha (primeiro acesso). */
    private const PRIMEIRO_ACESSO = [
        'POST api/v1/auth/logout',
        'GET api/v1/auth/me',
        'PUT api/v1/auth/senha',
        'PUT api/v1/auth/primeiro-acesso',
    ];

    /**
     * Etapa 24: as ÚNICAS rotas de usuário que o superadmin alcança (cadastro institucional). Todas as
     * outras rotas de usuário exigem papel.organizacional (403 ao superadmin).
     */
    private const INSTITUCIONAIS = [
        'GET api/v1/organizacoes',
        'POST api/v1/organizacoes',
        'GET api/v1/organizacoes/{id}',
        'PATCH api/v1/organizacoes/{id}',
        'POST api/v1/organizacoes/{id}/ativar',
        'POST api/v1/organizacoes/{id}/desativar',
        'POST api/v1/organizacoes/{id}/administrador-inicial',
        'PATCH api/v1/organizacoes/{id}/administrador-inicial',
        'POST api/v1/organizacoes/{id}/administrador-inicial/senha',
    ];

    /**
     * Etapa 24: barreira contra esquecer as duas regras novas numa rota nova de usuário.
     * - senha.definida em toda rota de usuário, menos as quatro do primeiro acesso;
     * - papel.organizacional em toda rota de usuário, menos as do primeiro acesso e as institucionais.
     * E nenhuma das duas numa rota de dispositivo (outro fluxo de autenticação).
     */
    public function test_rotas_de_usuario_exigem_senha_definida_e_isolam_o_superadmin(): void
    {
        foreach ($this->rotasDaApi() as $rota) {
            $middleware = $rota->gatherMiddleware();
            $nome = $this->nome($rota);

            if (in_array('dispositivo', $middleware, true) || in_array($nome, self::PUBLICAS, true)) {
                $this->assertNotContains('senha.definida', $middleware, "{$nome}: rota de dispositivo/pública com senha.definida.");
                $this->assertNotContains('papel.organizacional', $middleware, "{$nome}: rota de dispositivo/pública com papel.organizacional.");

                continue;
            }

            if (in_array($nome, self::PRIMEIRO_ACESSO, true)) {
                $this->assertNotContains('senha.definida', $middleware, "{$nome}: o primeiro acesso não pode exigir a senha já definida.");
                $this->assertNotContains('papel.organizacional', $middleware, "{$nome}: o superadmin também usa as rotas da própria sessão.");

                continue;
            }

            $this->assertContains('senha.definida', $middleware, "{$nome}: rota de usuário sem senha.definida.");

            if (in_array($nome, self::INSTITUCIONAIS, true)) {
                $this->assertNotContains('papel.organizacional', $middleware, "{$nome}: rota institucional barrando o superadmin.");
            } else {
                $this->assertContains('papel.organizacional', $middleware, "{$nome}: rota operacional ou de usuários sem papel.organizacional (o superadmin a alcançaria).");
            }
        }
    }

    /** O stateful do Sanctum NÃO pode estar no grupo "api" inteiro: atingiria a telemetria. */
    public function test_stateful_do_sanctum_nao_esta_no_grupo_api(): void
    {
        $grupoApi = $this->app['router']->getMiddlewareGroups()['api'] ?? [];

        $this->assertNotContains(EnsureFrontendRequestsAreStateful::class, $grupoApi);
    }

    /** Sanctum em modo SPA: a tabela de tokens não existe (as 9 tabelas do RenVia, CLAUDE.md §6). */
    public function test_tabela_personal_access_tokens_nao_existe(): void
    {
        $this->assertFalse(Schema::hasTable('personal_access_tokens'));
    }

    /**
     * Etapa 19: a prova de isolamento da Etapa 18 foi movida da rota artificial /api/v1/_teste/...
     * para as rotas reais de lixeiras. Nenhuma rota "_teste" pode existir: ela voltaria a ser uma
     * prova sobre algo que o frontend nunca chama.
     */
    public function test_nenhuma_rota_de_teste_esta_registrada(): void
    {
        foreach (Route::getRoutes()->getRoutes() as $rota) {
            $this->assertStringNotContainsString('_teste', $rota->uri(), 'Rota de teste registrada: '.$rota->uri());
        }
    }

    /**
     * Inventário EXATO das rotas de /api/v1 (Etapa 20). Uma rota nova sem decisão (inclusive um
     * método novo num caminho existente) faz este teste falhar: acrescentar aqui é a decisão.
     * As consultas do dashboard (Etapa 19) continuam só GET; a escrita entrou na Etapa 20 com
     * decisão explícita (reconhecer alerta, coletas e as rotas administrativas).
     */
    public function test_inventario_exato_das_rotas_da_api(): void
    {
        $esperadas = [
            // Etapa 12/14/20: dispositivo.
            'GET api/v1/health',
            'GET api/v1/dispositivo',
            'POST api/v1/telemetria',
            'POST api/v1/eventos',
            // Etapa 18: autenticação de usuário.
            'POST api/v1/auth/login',
            'POST api/v1/auth/logout',
            'GET api/v1/auth/me',
            'PUT api/v1/auth/senha',
            'PUT api/v1/auth/primeiro-acesso',
            'PUT api/v1/usuarios/{id}/senha',
            // Etapa 19: consultas do dashboard.
            'GET api/v1/lixeiras',
            'GET api/v1/lixeiras/{id}',
            'GET api/v1/lixeiras/{id}/leituras',
            'GET api/v1/alertas',
            // Etapa 20, bloco D.
            'POST api/v1/alertas/{id}/reconhecer',
            'GET api/v1/lixeiras/{id}/coletas',
            'POST api/v1/lixeiras/{id}/coletas',
            // Etapa 20, bloco A: lixeiras e dispositivos.
            'POST api/v1/lixeiras',
            'PATCH api/v1/lixeiras/{id}',
            'POST api/v1/lixeiras/{id}/ativar',
            'POST api/v1/lixeiras/{id}/desativar',
            'GET api/v1/dispositivos',
            'POST api/v1/dispositivos',
            'GET api/v1/dispositivos/{id}',
            'PATCH api/v1/dispositivos/{id}',
            'POST api/v1/dispositivos/{id}/ativar',
            'POST api/v1/dispositivos/{id}/desativar',
            'POST api/v1/dispositivos/{id}/token',
            // Etapa 30: simulador manual do dashboard (só o admin; sem habilitação por ambiente).
            'GET api/v1/simulacao/lixeiras',
            'GET api/v1/simulacao/lixeiras/{id}',
            'POST api/v1/simulacao/lixeiras/{id}/leituras',
            // Etapa 20, bloco B: instalações.
            'POST api/v1/instalacoes',
            'GET api/v1/instalacoes/{id}',
            'POST api/v1/instalacoes/{id}/encerrar',
            'GET api/v1/lixeiras/{id}/instalacoes',
            // Etapa 20, bloco C: usuários e organizações.
            'GET api/v1/usuarios',
            'POST api/v1/usuarios',
            'GET api/v1/usuarios/{id}',
            'PATCH api/v1/usuarios/{id}',
            'POST api/v1/usuarios/{id}/ativar',
            'POST api/v1/usuarios/{id}/desativar',
            'GET api/v1/organizacoes',
            'POST api/v1/organizacoes',
            'GET api/v1/organizacoes/{id}',
            'PATCH api/v1/organizacoes/{id}',
            'POST api/v1/organizacoes/{id}/ativar',
            'POST api/v1/organizacoes/{id}/desativar',
            // Etapa 24: administrador inicial (institucional, só superadmin).
            'POST api/v1/organizacoes/{id}/administrador-inicial',
            'PATCH api/v1/organizacoes/{id}/administrador-inicial',
            'POST api/v1/organizacoes/{id}/administrador-inicial/senha',
        ];

        $encontradas = array_map(fn (Rota $rota) => $this->nome($rota), $this->rotasDaApi());

        sort($esperadas);
        sort($encontradas);
        $this->assertSame($esperadas, $encontradas);
    }

    /**
     * Etapa 20: o projeto usa desativação lógica e preserva o histórico (FKs ON DELETE RESTRICT).
     * Nenhuma rota de /api/v1 aceita DELETE.
     */
    public function test_nenhuma_rota_da_api_aceita_delete(): void
    {
        foreach ($this->rotasDaApi() as $rota) {
            $this->assertNotContains('DELETE', $rota->methods(), $rota->uri().' não pode aceitar DELETE.');
        }
    }

    /**
     * O broker de redefinição por e-mail está desligado. Precisa ser NULL: sem a chave, o Laravel
     * mesclaria o broker padrão do framework, que aponta para password_reset_tokens (inexistente).
     */
    public function test_broker_de_senha_por_email_esta_desligado(): void
    {
        $this->assertNull(config('auth.passwords'));
        $this->assertNull(config('auth.defaults.passwords'));
    }
}
