<?php

/**
 * Roda e verifica os seeders SOMENTE no banco renvia_test (mesma trava do migrar_teste.php).
 *
 * Uso (a partir de backend/):
 *   php scripts/validacao/seed_teste.php semear     # executa db:seed
 *   php scripts/validacao/seed_teste.php verificar  # confere os dados semeados
 *
 * As senhas SEED_*_PASSWORD precisam estar no ambiente ou no .env.
 */

const BANCO_ALVO = 'renvia_test';

$modo = $argv[1] ?? '';
if (! in_array($modo, ['semear', 'verificar'], true)) {
    fwrite(STDERR, "Uso: php scripts/validacao/seed_teste.php semear|verificar\n");
    exit(1);
}

$backend = dirname(__DIR__, 2);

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

if ($app->configurationIsCached()) {
    abortar('configuração em cache (rode "php artisan config:clear").');
}

$conexao = Illuminate\Support\Facades\DB::connection();
$bancoConectado = $conexao->selectOne('select current_database() as nome')->nome;

if ($conexao->getDriverName() !== 'pgsql' || $conexao->getDatabaseName() !== BANCO_ALVO || $bancoConectado !== BANCO_ALVO) {
    abortar("banco configurado={$conexao->getDatabaseName()}, conectado={$bancoConectado}; esperado=".BANCO_ALVO.'.');
}

echo "Banco alvo confirmado: {$bancoConectado}\n";

if ($modo === 'semear') {
    $status = $kernel->call('db:seed', ['--database' => $conexao->getName()]);
    echo $kernel->output();
    exit($status);
}

// ---- verificar ----
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

$falhas = 0;
$checar = function (string $descricao, bool $ok, string $detalhe = '') use (&$falhas) {
    echo ($ok ? '[OK]   ' : '[FALHA]').' '.$descricao.($detalhe !== '' ? " — {$detalhe}" : '')."\n";
    if (! $ok) {
        $falhas++;
    }
};

// 0. contagens (detecta duplicação após rodar duas vezes)
$contagens = [
    'organizacoes' => Organizacao::count(), 'usuarios' => Usuario::count(), 'lixeiras' => Lixeira::count(),
    'dispositivos' => Dispositivo::count(), 'instalacoes' => Instalacao::count(),
];
echo 'Contagens: '.json_encode($contagens)."\n";
$checar('1. contagens esperadas (1/3/1/1/1)', $contagens === [
    'organizacoes' => 1, 'usuarios' => 3, 'lixeiras' => 1, 'dispositivos' => 1, 'instalacoes' => 1,
]);

$usuarios = Usuario::orderBy('id')->pluck('papel')->all();
$checar('1b. papéis superadmin/admin/operador', $usuarios === ['superadmin', 'admin', 'operador'], implode(',', $usuarios));
$checar('1c. superadmin com organizacao_id NULL', Usuario::where('papel', 'superadmin')->whereNull('organizacao_id')->count() === 1);

// 3. instalação ativa e índices parciais
$ativas = Instalacao::ativa()->count();
$ativasPorLixeira = DB::selectOne('select max(c) as m from (select count(*) c from instalacoes where encerrada_em is null group by lixeira_id) t')->m;
$ativasPorDispositivo = DB::selectOne('select max(c) as m from (select count(*) c from instalacoes where encerrada_em is null group by dispositivo_id) t')->m;
$checar('3. instalação ativa (encerrada_em IS NULL)', $ativas === 1);
$checar('3b. no máximo 1 ativa por lixeira e por dispositivo', (int) $ativasPorLixeira === 1 && (int) $ativasPorDispositivo === 1);

$inst = Instalacao::with(['dispositivo', 'lixeira'])->first();
$checar('3c. dispositivo e lixeira da mesma organização',
    $inst && $inst->dispositivo->organizacao_id === $inst->lixeira->organizacao_id);

// 4. token_hash x token em claro gravado em seed-tokens.txt
$arquivo = storage_path('app/private/seed-tokens.txt');
$linha = is_file($arquivo)
    ? collect(file($arquivo, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES))->first(fn ($l) => str_starts_with($l, 'ESP32-001 '))
    : null;
if ($linha === null) {
    $checar('4. token em claro disponível em seed-tokens.txt', false, 'arquivo/linha ausente (token só existe na 1ª execução)');
} else {
    $token = substr($linha, strlen('ESP32-001 '));
    [$id, $segredo] = explode('.', $token, 2);
    $disp = Dispositivo::find((int) $id);
    $checar('4. token = <id>.<segredo> com id do dispositivo', $disp !== null && $disp->codigo === 'ESP32-001');
    $checar('4b. Hash::check(segredo, token_hash)', $disp !== null && Hash::check($segredo, $disp->token_hash));
    $checar('4c. segredo com 43 caracteres base64url, sem ponto', preg_match('/^[A-Za-z0-9_-]{43}$/', $segredo) === 1);
    $checar('4d. token_hash não contém o segredo', $disp !== null && ! str_contains($disp->token_hash, $segredo));
}

// 5. CNPJ: formato (CHECK do banco) e dígitos verificadores. O Laravel só exige o formato (CLAUDE.md §6.4);
// aqui se confere que o CNPJ sintético do seeder tem dígitos válidos mesmo assim.
$cnpj = Organizacao::value('cnpj');
$checar('5. CNPJ casa com o regex do CHECK', preg_match('/^[0-9]{2}\.[0-9]{3}\.[0-9]{3}\/[0-9]{4}-[0-9]{2}$/', $cnpj) === 1, $cnpj);

$digitos = array_map('intval', str_split(preg_replace('/\D/', '', $cnpj)));
$dv = function (array $d, array $pesos): int {
    $soma = 0;
    foreach ($pesos as $i => $p) {
        $soma += $d[$i] * $p;
    }
    $r = $soma % 11;

    return $r < 2 ? 0 : 11 - $r;
};
$dv1 = $dv($digitos, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
$dv2 = $dv($digitos, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
$checar('5b. dígitos verificadores válidos', $digitos[12] === $dv1 && $digitos[13] === $dv2);

// extras: dados da lixeira e do dispositivo
$l = Lixeira::first();
$checar('6. lixeira REN-001 (260/20/10.00, coordenadas sentinela)',
    $l->codigo === 'REN-001' && $l->altura_util_mm === 260 && $l->zona_morta_mm === 20
    && (string) $l->volume_util_l === '10.00' && (float) $l->latitude === 0.0 && (float) $l->longitude === 0.0);
$d = Dispositivo::first();
$checar('7. dispositivo ESP32-001 real, firmware nao-reportado, sem contato',
    $d->tipo === 'real' && $d->firmware === 'nao-reportado' && $d->ultimo_contato_em === null && $d->rssi === null);

echo $falhas === 0 ? "\nTodas as verificações passaram.\n" : "\n{$falhas} verificação(ões) falharam.\n";
exit($falhas === 0 ? 0 : 1);
