<?php

/**
 * Trava de segurança: executa migrate:fresh SOMENTE no banco renvia_test.
 *
 * - Força o banco alvo antes do boot do Laravel (não depende de quem chama
 *   lembrar de definir variáveis de ambiente).
 * - Depois do boot, pergunta ao PostgreSQL qual banco está realmente conectado.
 * - Só então roda as migrations, no mesmo processo e na mesma conexão verificada.
 *
 * Uso (a partir de backend/): php scripts/validacao/migrar_teste.php
 */

const BANCO_ALVO = 'renvia_test';

$backend = dirname(__DIR__, 2);

// Mesmas variáveis que o phpunit.xml força para os testes.
foreach (['DB_CONNECTION' => 'pgsql', 'DB_DATABASE' => BANCO_ALVO, 'DB_URL' => ''] as $nome => $valor) {
    putenv("{$nome}={$valor}");
    $_ENV[$nome] = $valor;
    $_SERVER[$nome] = $valor;
}

require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

function abortar(string $motivo): never
{
    fwrite(STDERR, "ABORTADO: {$motivo}\n");
    exit(1);
}

// Com config em cache, o Laravel ignora variáveis de ambiente.
if ($app->configurationIsCached()) {
    abortar('configuração em cache (rode "php artisan config:clear").');
}

$conexao = Illuminate\Support\Facades\DB::connection();
$bancoConfigurado = $conexao->getDatabaseName();
$bancoConectado = $conexao->selectOne('select current_database() as nome')->nome;

if ($conexao->getDriverName() !== 'pgsql') {
    abortar("driver inesperado: {$conexao->getDriverName()}.");
}

if ($bancoConfigurado !== BANCO_ALVO || $bancoConectado !== BANCO_ALVO) {
    abortar("banco configurado={$bancoConfigurado}, conectado={$bancoConectado}; esperado=".BANCO_ALVO.'.');
}

echo "Banco alvo confirmado: {$bancoConectado}\n";

$status = $kernel->call('migrate:fresh', ['--database' => $conexao->getName()]);
echo $kernel->output();

exit($status);
