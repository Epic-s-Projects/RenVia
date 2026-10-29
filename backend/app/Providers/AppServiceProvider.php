<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\ServiceProvider;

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
    }
}
