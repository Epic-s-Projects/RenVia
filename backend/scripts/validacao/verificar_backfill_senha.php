<?php

// Os "use" ficam no TOPO: em PHP eles só valem para o código que vem depois deles.
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Etapa 24: verifica o BACKFILL de usuarios.senha_definida_em sobre registros PREEXISTENTES.
 *
 * Roda SOMENTE em renvia_test (mesma trava do migrar_teste.php). Passos:
 *  1. migrate:fresh (schema completo);
 *  2. volta só a migration da Etapa 24 (o banco fica como antes dela, sem a coluna);
 *  3. insere contas "antigas" com created_at e updated_at conhecidos e distintos;
 *  4. aplica a migration da Etapa 24;
 *  5. confere: senha_definida_em = created_at em todas, updated_at intacto, nenhuma pendente;
 *  6. migrate:fresh de novo (deixa renvia_test limpo para o PHPUnit).
 *
 * Por que um script e não um teste do PHPUnit: verificar o backfill exige o banco SEM a coluna, e
 * remover colunas de uma tabela compartilhada dentro de testes transacionais não é aceitável.
 *
 * Uso (a partir de backend/): php scripts/validacao/verificar_backfill_senha.php
 */
const BANCO_ALVO = 'renvia_test';
const MIGRATION = '2026_11_10_000001_add_senha_definida_em_to_usuarios_table';

$backend = dirname(__DIR__, 2);

foreach (['DB_CONNECTION' => 'pgsql', 'DB_DATABASE' => BANCO_ALVO, 'DB_URL' => ''] as $nome => $valor) {
    putenv("{$nome}={$valor}");
    $_ENV[$nome] = $valor;
    $_SERVER[$nome] = $valor;
}

require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$kernel = $app->make(Kernel::class);
$kernel->bootstrap();

function abortar(string $motivo): never
{
    fwrite(STDERR, "FALHOU: {$motivo}\n");
    exit(1);
}

if ($app->configurationIsCached()) {
    abortar('configuração em cache (rode "php artisan config:clear").');
}

$conexao = DB::connection();
$bancoConectado = $conexao->selectOne('select current_database() as nome')->nome;

if ($conexao->getDriverName() !== 'pgsql' || $conexao->getDatabaseName() !== BANCO_ALVO || $bancoConectado !== BANCO_ALVO) {
    abortar("banco configurado={$conexao->getDatabaseName()}, conectado={$bancoConectado}; esperado=".BANCO_ALVO.'.');
}

echo "Banco alvo confirmado: {$bancoConectado}\n";

$artisan = function (string $comando, array $parametros = []) use ($kernel, $conexao): void {
    $status = $kernel->call($comando, $parametros + ['--database' => $conexao->getName(), '--force' => true]);
    if ($status !== 0) {
        abortar("{$comando} terminou com status {$status}:\n".$kernel->output());
    }
};

echo "1. migrate:fresh\n";
$artisan('migrate:fresh');

echo "2. voltando só a migration da Etapa 24\n";
$artisan('migrate:rollback', ['--step' => 1]);
if (Schema::hasColumn('usuarios', 'senha_definida_em')) {
    abortar('a coluna continua existindo depois do rollback: a última migration não é a da Etapa 24.');
}

echo "3. inserindo contas preexistentes\n";
$orgId = DB::table('organizacoes')->insertGetId([
    'nome' => 'Organização do backfill (teste)',
    'cnpj' => '33.333.333/0001-91',
    'tipo' => 'universidade',
    'email' => 'backfill@exemplo.invalid',
    'telefone' => '(00) 00000-0000',
    'cidade' => 'Araras',
    'estado' => 'SP',
]);

$contas = [
    ['papel' => 'superadmin', 'organizacao_id' => null, 'email' => 'super-antigo@teste.invalid', 'created_at' => '2026-10-06T12:00:00.123456Z', 'updated_at' => '2026-10-20T08:30:00.654321Z'],
    ['papel' => 'admin', 'organizacao_id' => $orgId, 'email' => 'admin-antigo@teste.invalid', 'created_at' => '2026-10-07T09:15:30.000001Z', 'updated_at' => '2026-11-01T17:00:00Z'],
    ['papel' => 'operador', 'organizacao_id' => $orgId, 'email' => 'operador-antigo@teste.invalid', 'created_at' => '2026-10-08T23:59:59.999999Z', 'updated_at' => '2026-10-08T23:59:59.999999Z'],
];

foreach ($contas as $conta) {
    DB::table('usuarios')->insert($conta + ['name' => 'Conta antiga '.$conta['papel'], 'password' => password_hash('x', PASSWORD_BCRYPT), 'ativo' => true]);
}

$antes = DB::table('usuarios')->orderBy('id')->get(['id', 'created_at', 'updated_at'])->keyBy('id');

echo "4. aplicando a migration da Etapa 24\n";
$artisan('migrate');

echo "5. conferindo\n";
$depois = DB::select('SELECT id, created_at, updated_at, senha_definida_em, (senha_definida_em = created_at) AS igual FROM usuarios ORDER BY id');

if (count($depois) !== count($contas)) {
    abortar('quantidade de usuários mudou.');
}

foreach ($depois as $linha) {
    if ($linha->senha_definida_em === null) {
        abortar("usuário {$linha->id} ficou pendente (senha_definida_em NULL).");
    }
    if (! $linha->igual) {
        abortar("usuário {$linha->id}: senha_definida_em ({$linha->senha_definida_em}) ≠ created_at ({$linha->created_at}).");
    }
    if ($linha->updated_at !== $antes[$linha->id]->updated_at) {
        abortar("usuário {$linha->id}: updated_at mudou ({$antes[$linha->id]->updated_at} → {$linha->updated_at}).");
    }
    echo "   usuário {$linha->id}: senha_definida_em = created_at = {$linha->created_at}; updated_at intacto\n";
}

$pendentes = DB::table('usuarios')->whereNull('senha_definida_em')->count();
echo "   contas pendentes depois do backfill: {$pendentes}\n";

// Uma conta nova, criada sem informar a coluna, nasce pendente (NULL): não há DEFAULT.
DB::table('usuarios')->insert(['papel' => 'operador', 'organizacao_id' => $orgId, 'email' => 'nova@teste.invalid', 'name' => 'Conta nova', 'password' => 'x']);
if (DB::table('usuarios')->where('email', 'nova@teste.invalid')->value('senha_definida_em') !== null) {
    abortar('uma conta nova nasceu com senha_definida_em preenchida.');
}
echo "   conta nova sem a coluna: senha_definida_em NULL (pendente), como esperado\n";

echo "6. migrate:fresh (deixa renvia_test limpo)\n";
$artisan('migrate:fresh');

echo "\nRESULTADO: PASSOU — backfill preserva as contas existentes.\n";
