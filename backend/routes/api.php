<?php

use App\Http\Controllers\Api\V1\Admin;
use App\Http\Controllers\Api\V1\Auth\AlterarPropriaSenhaController;
use App\Http\Controllers\Api\V1\Auth\LoginController;
use App\Http\Controllers\Api\V1\Auth\LogoutController;
use App\Http\Controllers\Api\V1\Auth\PrimeiroAcessoController;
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
use App\Http\Controllers\Api\V1\SimulacaoController;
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
    // Também NÃO passa por senha.definida nem papel.organizacional (Etapa 24): são regras de usuário.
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
            // Etapa 24: o MÍNIMO para concluir o primeiro acesso. Únicas rotas de usuário sem
            // senha.definida: quem ainda não definiu a senha consulta a sessão, define a senha (Etapa 27:
            // /auth/primeiro-acesso, ou /auth/senha com a temporária) ou sai.
            Route::post('/auth/logout', LogoutController::class);
            Route::get('/auth/me', UsuarioAtualController::class);
            Route::put('/auth/senha', AlterarPropriaSenhaController::class);
            // Etapa 27: primeiro acesso SEM redigitar a temporária (ela já foi conferida no login).
            Route::put('/auth/primeiro-acesso', PrimeiroAcessoController::class);

            // Etapa 24: todo o resto exige a senha pessoal já definida (403 senha_pendente).
            // O "id" de todas segue o mesmo padrão: [1-9][0-9]{0,17}.
            Route::middleware('senha.definida')->where(['id' => '[1-9][0-9]{0,17}'])->group(function () {
                // INSTITUCIONAL (Etapa 20, revisto na 24): organizações, SÓ o superadmin
                // (OrganizacaoPolicy: admin e operador recebem 403). Nenhum dado operacional sai daqui.
                Route::get('/organizacoes', [Admin\OrganizacaoController::class, 'listar']);
                Route::post('/organizacoes', [Admin\OrganizacaoController::class, 'criar']);
                Route::get('/organizacoes/{id}', [Admin\OrganizacaoController::class, 'mostrar']);
                Route::patch('/organizacoes/{id}', [Admin\OrganizacaoController::class, 'atualizar']);
                Route::post('/organizacoes/{id}/ativar', [Admin\OrganizacaoController::class, 'ativar']);
                Route::post('/organizacoes/{id}/desativar', [Admin\OrganizacaoController::class, 'desativar']);

                // Etapa 24: administrador INICIAL (AdministracaoInicial). Designar só numa organização
                // que nunca recebeu admin; reemitir a senha e corrigir o e-mail só antes da ativação.
                Route::post('/organizacoes/{id}/administrador-inicial', [Admin\AdministradorInicialController::class, 'designar']);
                Route::patch('/organizacoes/{id}/administrador-inicial', [Admin\AdministradorInicialController::class, 'corrigirEmail']);
                Route::post('/organizacoes/{id}/administrador-inicial/senha', [Admin\AdministradorInicialController::class, 'reemitirSenha']);

                // OPERACIONAL e de USUÁRIOS: admin e operador da organização. O superadmin recebe 403
                // acesso_negado em todas (papel.organizacional, Etapa 24). O isolamento entre
                // organizações continua em cada controller (scope visivelPara → 404, depois a Policy).
                Route::middleware('papel.organizacional')->group(function () {
                    // Consultas do dashboard (Etapa 19, docs/api/contrato-consultas.md). Só leitura.
                    Route::get('/lixeiras', ListarLixeirasController::class);
                    Route::get('/lixeiras/{id}', MostrarLixeiraController::class);
                    Route::get('/lixeiras/{id}/leituras', ListarLeiturasController::class);
                    Route::get('/alertas', ListarAlertasController::class);

                    // Etapa 20, bloco D: reconhecimento de alerta e coletas manuais.
                    Route::post('/alertas/{id}/reconhecer', ReconhecerAlertaController::class);
                    Route::get('/lixeiras/{id}/coletas', [ColetaController::class, 'listar']);
                    Route::post('/lixeiras/{id}/coletas', [ColetaController::class, 'registrar']);

                    // Etapa 20, rotas administrativas. Sem DELETE: desativação lógica.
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

                    // Etapa 30: simulador manual (só o admin; docs/api/contrato-simulacao.md). Envia UMA leitura de
                    // dispositivo SIMULADO pelo TelemetriaService. Sem habilitação por ambiente: a elegibilidade é por dado.
                    Route::get('/simulacao/lixeiras', [SimulacaoController::class, 'listar']);
                    Route::get('/simulacao/lixeiras/{id}', [SimulacaoController::class, 'mostrar']);
                    Route::post('/simulacao/lixeiras/{id}/leituras', [SimulacaoController::class, 'enviar'])->middleware('throttle:simulacao');

                    // Bloco B: instalações.
                    Route::post('/instalacoes', [Admin\InstalacaoController::class, 'criar']);
                    Route::get('/instalacoes/{id}', [Admin\InstalacaoController::class, 'mostrar']);
                    Route::post('/instalacoes/{id}/encerrar', [Admin\InstalacaoController::class, 'encerrar']);
                    Route::get('/lixeiras/{id}/instalacoes', [Admin\InstalacaoController::class, 'daLixeira']);

                    // Bloco C: usuários da organização (só o admin; UsuarioPolicy).
                    Route::get('/usuarios', [Admin\UsuarioController::class, 'listar']);
                    Route::post('/usuarios', [Admin\UsuarioController::class, 'criar']);
                    Route::get('/usuarios/{id}', [Admin\UsuarioController::class, 'mostrar']);
                    Route::patch('/usuarios/{id}', [Admin\UsuarioController::class, 'atualizar']);
                    Route::post('/usuarios/{id}/ativar', [Admin\UsuarioController::class, 'ativar']);
                    Route::post('/usuarios/{id}/desativar', [Admin\UsuarioController::class, 'desativar']);
                    // Redefinição administrativa: gera uma senha temporária (Etapa 24).
                    Route::put('/usuarios/{id}/senha', RedefinirSenhaController::class);
                });
            });
        });
    });
});
