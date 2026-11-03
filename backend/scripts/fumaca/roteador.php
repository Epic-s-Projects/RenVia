<?php

/**
 * Roteador do servidor embutido do PHP (php -S) usado pela fumaça.
 *
 * Faz o mesmo que `php artisan serve` (entrega tudo ao public/index.php do Laravel),
 * mas com o banco FORÇADO em renvia_test, para que as requisições da fumaça nunca toquem
 * no banco de desenvolvimento. Não use para mais nada.
 *
 * Rota extra, só deste roteador: GET /__banco devolve o nome do banco que o PostgreSQL
 * diz estar conectado (current_database()). O fumaca_sanctum.sh aborta se não for renvia_test.
 */

require __DIR__.'/forcar_renvia_test.php';

$backend = dirname(__DIR__, 2);

if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) === '/__banco') {
    require $backend.'/vendor/autoload.php';
    $app = require $backend.'/bootstrap/app.php';
    $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

    // Com config em cache, o Laravel ignora as variáveis de ambiente acima.
    echo $app->configurationIsCached()
        ? 'config_em_cache'
        : Illuminate\Support\Facades\DB::selectOne('select current_database() as b')->b;

    return true;
}

require $backend.'/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php';
