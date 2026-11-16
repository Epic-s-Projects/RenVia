<?php

namespace App\Providers;

use App\Services\SimulacaoManual;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Os scripts SQL usam TIMESTAMPTZ sem precisão explícita. O padrão do
        // Laravel 13 é 0, o que geraria timestamp(0) e truncaria os segundos.
        // Com null, timestampTz() gera "timestamp with time zone", igual aos scripts.
        Schema::defaultTimePrecision(null);

        // Rate limit por dispositivo (contrato §4.3): 10 requisições/minuto. Roda depois do
        // middleware "dispositivo", que já deixou o dispositivo autenticado na requisição.
        // Excedido: ThrottleRequestsException → ErroApi → 429 limite_excedido + Retry-After.
        RateLimiter::for('dispositivo', fn (Request $request) => Limit::perMinute(10)
            ->by((string) $request->attributes->get('dispositivo')->id));

        // Etapa 18: Sanctum SÓ por sessão (modo SPA). Desliga a busca de token Bearer do Sanctum.
        // Sem isto, qualquer "Authorization: Bearer ..." numa rota auth:sanctum (por exemplo o token
        // do ESP32, "Bearer 1.xxx") faria o Sanctum consultar personal_access_tokens, tabela que
        // não existe, e a resposta seria 500 em vez de 401. O Sanctum converte o null em "" e
        // pula a busca.
        Sanctum::getAccessTokenFromRequestUsing(fn () => null);

        // Login: 5 tentativas por minuto por e-mail + IP (decisão 12). Contra tentativa de senha
        // em série. Excedido: 429 limite_excedido + Retry-After.
        // Etapa 30: simulação manual, por USUÁRIO autenticado (nunca por IP: vários admins atrás do mesmo
        // NAT). O limite é SimulacaoManual::LIMITE_POR_MINUTO (20). Estourado: 429 limite_excedido.
        RateLimiter::for('simulacao', fn (Request $request) => Limit::perMinute(SimulacaoManual::LIMITE_POR_MINUTO)
            ->by('simulacao|'.$request->user()?->getAuthIdentifier()));

        RateLimiter::for('login', function (Request $request) {
            $email = $request->input('email');

            return Limit::perMinute(5)->by(Str::lower(is_string($email) ? $email : '').'|'.$request->ip());
        });
    }
}
