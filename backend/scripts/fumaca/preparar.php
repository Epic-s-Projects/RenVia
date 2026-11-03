<?php

/**
 * Cria ou apaga os dados da fumaça (uma organização e um admin), SÓ em renvia_test.
 *
 * Uso (a partir de backend/):
 *   php scripts/fumaca/preparar.php criar  <email> <senha>
 *   php scripts/fumaca/preparar.php limpar
 *
 * Trava: confirma current_database() = renvia_test e aborta se não for (a fumaça cria e apaga dados).
 *
 * "limpar" apaga os usuários fumaca-*@teste.invalid (inclusive restos de execuções
 * interrompidas) e a organização da fumaça, e sai com erro se sobrar algum registro.
 * Não toca em nenhuma outra linha do banco.
 */

require __DIR__.'/forcar_renvia_test.php';

$backend = dirname(__DIR__, 2);

require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Support\Facades\DB;

const CNPJ_FUMACA = '22.222.222/0001-91';
const PADRAO_EMAIL = 'fumaca-%@teste.invalid';

function abortar(string $motivo): never
{
    fwrite(STDERR, "ABORTADO: {$motivo}\n");
    exit(1);
}

if ($app->configurationIsCached()) {
    abortar('configuração em cache (rode "php artisan config:clear").');
}

$conexao = DB::connection();
$bancoConectado = $conexao->selectOne('select current_database() as nome')->nome;

// Literal de propósito (não BANCO_ALVO): a trava não pode depender da constante que força o banco.
if ($conexao->getDriverName() !== 'pgsql' || $conexao->getDatabaseName() !== 'renvia_test' || $bancoConectado !== 'renvia_test') {
    abortar("banco configurado={$conexao->getDatabaseName()}, conectado={$bancoConectado}; esperado=renvia_test.");
}

$modo = $argv[1] ?? '';

if ($modo === 'limpar') {
    Usuario::where('email', 'like', PADRAO_EMAIL)->delete();
    Organizacao::where('cnpj', CNPJ_FUMACA)->delete();

    $restam = Usuario::where('email', 'like', PADRAO_EMAIL)->count()
        + Organizacao::where('cnpj', CNPJ_FUMACA)->count();

    echo "limpo em {$bancoConectado}; restam {$restam} registro(s) da fumaça\n";
    exit($restam === 0 ? 0 : 1);
}

if ($modo === 'criar') {
    $email = $argv[2] ?? '';
    $senha = $argv[3] ?? '';

    // Só e-mails do padrão que o "limpar" apaga: sem isso, a fumaça deixaria lixo.
    if ($senha === '' || ! preg_match('/^fumaca-.+@teste\.invalid$/', $email)) {
        abortar('uso: criar <email no padrão fumaca-*@teste.invalid> <senha>.');
    }

    $org = Organizacao::firstOrCreate(['cnpj' => CNPJ_FUMACA], [
        'nome' => 'Organização da fumaça', 'tipo' => 'universidade', 'email' => 'f@teste.invalid',
        'telefone' => '(00) 00000-0000', 'cidade' => 'Araras', 'estado' => 'SP',
    ]);
    Usuario::create([
        'organizacao_id' => $org->id, 'name' => 'Fumaça', 'email' => $email,
        'password' => $senha, 'papel' => 'admin',
    ]);

    echo "preparado em {$bancoConectado}\n";
    exit(0);
}

abortar('uso: php scripts/fumaca/preparar.php criar <email> <senha> | limpar');
