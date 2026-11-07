<?php

use App\Http\Controllers\Api\V1\Admin;
use App\Http\Controllers\Api\V1\Auth\AlterarPropriaSenhaController;
use App\Http\Controllers\Api\V1\Auth\LoginController;
use App\Http\Controllers\Api\V1\Auth\LogoutController;
use App\Http\Controllers\Api\V1\Auth\UsuarioAtualController;
use App\Http\Controllers\Api\V1\ColetaController;
use App\Http\Controllers\Api\V1\DispositivoController;
use App\Http\Controllers\Api\V1\EventoController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\ListarAlertasController;
use App\Http\Controllers\Api\V1\ListarLeiturasController;
use App\Http\Controllers\Api\V1\ListarLixeirasController;
use App\Http\Controllers\Api\V1\MostrarLixeiraController;
use App\Http\Controllers\Api\V1\ReconhecerAlertaController;
use App\Http\Controllers\Api\V1\RedefinirSenhaController;
use App\Http\Controllers\Api\V1\TelemetriaController;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;

// O prefixo "api" vem do bootstrap/app.php; aqui fica a versão do contrato (§11).
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);

    // Rotas de dispositivo (ESP32/simulador): token próprio, contrato §2.
    // O throttle vem DEPOIS de "dispositivo": o limite é por dispositivo_id (§4.3), e um
    // único balde de 10/min vale para todas as rotas do grupo.
    // Este grupo NÃO passa por sessão, cookie nem CSRF (Etapa 18): o stateful do Sanctum é aplicado
    // só no grupo de usuários abaixo, nunca em todo o grupo "api" (statefulApi()).
    Route::middleware(['dispositivo', 'throttle:dispositivo'])->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
        Route::post('/telemetria', TelemetriaController::class)->middleware('corpo.json');
        // Etapa 20: eventos pontuais (contrato §6). Mesmo grupo, MESMO balde de 10/min.
        Route::post('/eventos', EventoController::class)->middleware('corpo.json');
    });

    // Rotas de USUÁRIO (React), Sanctum em modo SPA (Etapa 18, CLAUDE.md §9 e
    // docs/api/contrato-usuarios.md). EnsureFrontendRequestsAreStateful liga sessão, cookies e
    // CSRF só para pedidos vindos de SANCTUM_STATEFUL_DOMAINS.
    Route::middleware(EnsureFrontendRequestsAreStateful::class)->group(function () {
        Route::post('/auth/login', LoginController::class)->middleware('throttle:login');

        // TODA rota de usuário além do login fica aqui dentro: auth:sanctum + usuario.ativo.
        // tests/Feature/ArquiteturaRotasTest.php falha se alguma rota de /api/v1 ficar sem eles.
        Route::middleware(['auth:sanctum', 'usuario.ativo'])->group(function () {
            Route::post('/auth/logout', LogoutController::class);
            Route::get('/auth/me', UsuarioAtualController::class);
            Route::put('/auth/senha', AlterarPropriaSenhaController::class);

            Route::put('/usuarios/{id}/senha', RedefinirSenhaController::class)
                ->where('id', '[1-9][0-9]{0,17}');

            // Consultas do dashboard (Etapa 19, docs/api/contrato-consultas.md). Só leitura. O
            // isolamento por organização é feito em cada controller (scope visivelPara, §7).
            Route::get('/lixeiras', ListarLixeirasController::class);
            Route::get('/lixeiras/{id}', MostrarLixeiraController::class)
                ->where('id', '[1-9][0-9]{0,17}');
            Route::get('/lixeiras/{id}/leituras', ListarLeiturasController::class)
                ->where('id', '[1-9][0-9]{0,17}');
            Route::get('/alertas', ListarAlertasController::class);

            // Etapa 20, bloco D: reconhecimento de alerta e coletas manuais.
            Route::post('/alertas/{id}/reconhecer', ReconhecerAlertaController::class)
                ->where('id', '[1-9][0-9]{0,17}');
            Route::get('/lixeiras/{id}/coletas', [ColetaController::class, 'listar'])
                ->where('id', '[1-9][0-9]{0,17}');
            Route::post('/lixeiras/{id}/coletas', [ColetaController::class, 'registrar'])
                ->where('id', '[1-9][0-9]{0,17}');

            // Etapa 20, rotas administrativas. Isolamento: scope visivelPara (404) + Policy (403) em
            // cada controller. Sem DELETE: desativação lógica (ArquiteturaRotasTest confere).
            // O "id" de todas segue o mesmo padrão: [1-9][0-9]{0,17} (where global abaixo).
            Route::where(['id' => '[1-9][0-9]{0,17}'])->group(function () {
                // Bloco A: lixeiras (lista e detalhe são as consultas da Etapa 19, acima).
                Route::post('/lixeiras', [Admin\LixeiraController::class, 'criar']);
                Route::patch('/lixeiras/{id}', [Admin\LixeiraController::class, 'atualizar']);
                Route::post('/lixeiras/{id}/ativar', [Admin\LixeiraController::class, 'ativar']);
                Route::post('/lixeiras/{id}/desativar', [Admin\LixeiraController::class, 'desativar']);

                // Bloco A: dispositivos.
                Route::get('/dispositivos', [Admin\DispositivoController::class, 'listar']);
                Route::post('/dispositivos', [Admin\DispositivoController::class, 'criar']);
                Route::get('/dispositivos/{id}', [Admin\DispositivoController::class, 'mostrar']);
                Route::patch('/dispositivos/{id}', [Admin\DispositivoController::class, 'atualizar']);
                Route::post('/dispositivos/{id}/ativar', [Admin\DispositivoController::class, 'ativar']);
                Route::post('/dispositivos/{id}/desativar', [Admin\DispositivoController::class, 'desativar']);
                Route::post('/dispositivos/{id}/token', [Admin\DispositivoController::class, 'rotacionarToken']);

                // Bloco B: instalações.
                Route::post('/instalacoes', [Admin\InstalacaoController::class, 'criar']);
                Route::get('/instalacoes/{id}', [Admin\InstalacaoController::class, 'mostrar']);
                Route::post('/instalacoes/{id}/encerrar', [Admin\InstalacaoController::class, 'encerrar']);
                Route::get('/lixeiras/{id}/instalacoes', [Admin\InstalacaoController::class, 'daLixeira']);

                // Bloco C: usuários (a senha administrativa é a rota PUT /usuarios/{id}/senha, acima).
                Route::get('/usuarios', [Admin\UsuarioController::class, 'listar']);
                Route::post('/usuarios', [Admin\UsuarioController::class, 'criar']);
                Route::get('/usuarios/{id}', [Admin\UsuarioController::class, 'mostrar']);
                Route::patch('/usuarios/{id}', [Admin\UsuarioController::class, 'atualizar']);
                Route::post('/usuarios/{id}/ativar', [Admin\UsuarioController::class, 'ativar']);
                Route::post('/usuarios/{id}/desativar', [Admin\UsuarioController::class, 'desativar']);

                // Bloco C: organizações (só superadmin).
                Route::get('/organizacoes', [Admin\OrganizacaoController::class, 'listar']);
                Route::post('/organizacoes', [Admin\OrganizacaoController::class, 'criar']);
                Route::get('/organizacoes/{id}', [Admin\OrganizacaoController::class, 'mostrar']);
                Route::patch('/organizacoes/{id}', [Admin\OrganizacaoController::class, 'atualizar']);
                Route::post('/organizacoes/{id}/ativar', [Admin\OrganizacaoController::class, 'ativar']);
                Route::post('/organizacoes/{id}/desativar', [Admin\OrganizacaoController::class, 'desativar']);
            });
        });
    });
});
