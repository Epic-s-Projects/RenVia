<?php

namespace App\Providers;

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
    }
}
