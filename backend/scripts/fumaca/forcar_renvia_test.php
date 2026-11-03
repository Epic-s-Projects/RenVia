<?php

/**
 * Força o banco de TESTE antes de o Laravel ler o .env (mesma técnica de
 * scripts/validacao/migrar_teste.php e do phpunit.xml).
 *
 * Incluído por roteador.php e preparar.php, sempre ANTES do autoload/boot do Laravel.
 * Nenhum script desta pasta confia só nisto: todos perguntam ao PostgreSQL qual banco
 * está de fato conectado (current_database()) e abortam se não for renvia_test.
 */

const BANCO_ALVO = 'renvia_test';

foreach (['DB_CONNECTION' => 'pgsql', 'DB_DATABASE' => BANCO_ALVO, 'DB_URL' => ''] as $nome => $valor) {
    putenv("{$nome}={$valor}");
    $_ENV[$nome] = $valor;
    $_SERVER[$nome] = $valor;
}
