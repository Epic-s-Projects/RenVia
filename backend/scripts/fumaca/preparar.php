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
 * "limpar" apaga os usuários fumaca-*@teste.invalid e as organizações "Organização da fumaça*"
 * (inclusive restos de execuções interrompidas), e sai com erro se sobrar algum registro.
 * Não toca em nenhuma outra linha do banco.
 *
 * Cada execução cria uma organização com CNPJ próprio (ver cnpjAleatorio()), do mesmo jeito que o
 * e-mail do usuário é novo a cada vez.
 */

require __DIR__.'/forcar_renvia_test.php';

$backend = dirname(__DIR__, 2);

require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Support\Facades\DB;

const PADRAO_EMAIL = 'fumaca-%@teste.invalid';
const PADRAO_NOME_ORGANIZACAO = 'Organização da fumaça%';

/**
 * CNPJ sintético, formatado e com dígitos verificadores válidos, novo a cada execução.
 *
 * Fixo, ele colidiria com o CNPJ da Organização B de tests/Feature/PreparaDuasOrganizacoes.php
 * (22.222.222/0001-91, UNIQUE em organizacoes) e a falha pareceria um bug intermitente. A raiz
 * começa em 9 (os seeders e os testes usam 1xxxxxxx e 2xxxxxxx), então as faixas nunca se cruzam.
 */
function cnpjAleatorio(): string
{
    $digitos = '9'.str_pad((string) random_int(0, 9999999), 7, '0', STR_PAD_LEFT).'0001';

    foreach ([[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]] as $pesos) {
        $soma = 0;
        foreach ($pesos as $i => $peso) {
            $soma += (int) $digitos[$i] * $peso;
        }
        $resto = $soma % 11;
        $digitos .= $resto < 2 ? '0' : (string) (11 - $resto);
    }

    return sprintf('%s.%s.%s/%s-%s', substr($digitos, 0, 2), substr($digitos, 2, 3), substr($digitos, 5, 3), substr($digitos, 8, 4), substr($digitos, 12, 2));
}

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
    Organizacao::where('nome', 'like', PADRAO_NOME_ORGANIZACAO)->delete();

    $restam = Usuario::where('email', 'like', PADRAO_EMAIL)->count()
        + Organizacao::where('nome', 'like', PADRAO_NOME_ORGANIZACAO)->count();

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

    $org = Organizacao::create([
        'nome' => 'Organização da fumaça '.substr(md5($email), 0, 8), 'cnpj' => cnpjAleatorio(),
        'tipo' => 'universidade', 'email' => 'f@teste.invalid',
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
