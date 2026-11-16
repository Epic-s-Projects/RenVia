<?php

/**
 * Concorrência REAL do simulador manual (Etapa 30), só em renvia_test.
 *
 * O PHPUnit usa uma conexão só, então não consegue provar a trava do dispositivo. Este script sobe
 * N processos PHP independentes (cada um com a própria conexão ao PostgreSQL) que chamam
 * SimulacaoManual::enviar() AO MESMO TEMPO para a MESMA lixeira, e confere:
 *  - todas as leituras foram aceitas (nenhuma "colisão de idempotência", nenhum erro);
 *  - as sequências são distintas e contíguas (0 .. N×M−1): ninguém escolheu a mesma;
 *  - medido_em é estritamente crescente com a sequência (a trava vem ANTES de tomar o horário);
 *  - a quantidade de linhas em `leituras` é exatamente a de envios.
 *
 * Uso (a partir de backend/):   php scripts/validacao/simulacao_concorrencia.php [processos=4] [envios_por_processo=15]
 *
 * TRAVA: força renvia_test antes de subir o Laravel e confere current_database(); aborta se não for.
 * Cria uma organização, um admin, uma lixeira e um dispositivo simulado próprios ("Concorrência
 * simulação ...") e os APAGA ao fim, mesmo se der erro. Não toca em nenhum outro registro.
 */

require __DIR__.'/../fumaca/forcar_renvia_test.php';

$backend = dirname(__DIR__, 2);
require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Models\Organizacao;
use App\Models\Usuario;
use App\Services\SimulacaoManual;
use Illuminate\Support\Facades\DB;

const MARCA = 'Concorrência simulação';

function abortar(string $motivo): never
{
    fwrite(STDERR, "ABORTADO: {$motivo}\n");
    exit(1);
}

$banco = DB::selectOne('select current_database() as b')->b;
if ($banco !== 'renvia_test') {
    abortar("o banco conectado é {$banco}, não renvia_test.");
}


// ---- modo trabalhador: envia M leituras e imprime um JSON por linha --------------------------------------------------
if (($argv[1] ?? '') === 'trabalhador') {
    [$usuarioId, $lixeiraId, $quantos] = [(int) $argv[2], (int) $argv[3], (int) $argv[4]];
    $usuario = Usuario::findOrFail($usuarioId);
    $servico = app(SimulacaoManual::class);

    // Largada sincronizada: todos esperam o mesmo instante, para a corrida ser de verdade.
    $largada = (float) $argv[5];
    while (microtime(true) < $largada) {
        usleep(200);
    }

    for ($i = 0; $i < $quantos; $i++) {
        try {
            $r = $servico->enviar($usuario, $lixeiraId, 10 + ($i % 80));
            echo json_encode(['ok' => true, 'sequencia' => $r['leitura']['sequencia'], 'medido_em' => $r['leitura']['medido_em']])."\n";
        } catch (Throwable $e) {
            echo json_encode(['ok' => false, 'erro' => get_class($e).': '.$e->getMessage(), 'codigo' => $e->codigo ?? null])."\n";
        }
    }
    exit(0);
}

// ---- modo coordenador -----------------------------------------------------------------------------------------------------
$processos = max(2, (int) ($argv[1] ?? 4));
$porProcesso = max(1, (int) ($argv[2] ?? 15));

function limpar(): void
{
    $organizacoes = Organizacao::where('nome', 'like', MARCA.'%')->pluck('id');
    $lixeiras = Lixeira::whereIn('organizacao_id', $organizacoes)->pluck('id');
    $instalacoes = Instalacao::whereIn('lixeira_id', $lixeiras)->pluck('id');
    DB::table('alertas')->whereIn('lixeira_id', $lixeiras)->delete();
    DB::table('leituras')->whereIn('instalacao_id', $instalacoes)->delete();
    Instalacao::whereIn('id', $instalacoes)->delete();
    Dispositivo::whereIn('organizacao_id', $organizacoes)->delete();
    Lixeira::whereIn('id', $lixeiras)->delete();
    Usuario::whereIn('organizacao_id', $organizacoes)->delete();
    Organizacao::whereIn('id', $organizacoes)->delete();
}

limpar();
$status = 1;

try {
    $organizacao = Organizacao::create([
        'nome' => MARCA.' '.substr(md5((string) microtime(true)), 0, 6), 'cnpj' => sprintf('98.%03d.%03d/0001-00', random_int(0, 999), random_int(0, 999)),
        'tipo' => 'universidade', 'email' => 'c@teste.invalid', 'telefone' => '(00) 00000-0000', 'cidade' => 'Araras', 'estado' => 'SP',
    ]);
    $admin = Usuario::create(['organizacao_id' => $organizacao->id, 'name' => 'Concorrência', 'email' => 'concorrencia-'.random_int(1000, 9999).'@teste.invalid', 'password' => bin2hex(random_bytes(8)), 'papel' => 'admin']);
    $lixeira = Lixeira::create(['organizacao_id' => $organizacao->id, 'codigo' => 'CONC-1', 'descricao' => 'Concorrência', 'latitude' => 0, 'longitude' => 0, 'altura_util_mm' => 260, 'zona_morta_mm' => 20, 'volume_util_l' => '10.00']);
    $dispositivo = Dispositivo::create(['organizacao_id' => $organizacao->id, 'codigo' => 'SIM-CONC', 'tipo' => 'simulado', 'token_hash' => 'x', 'firmware' => 'teste']);
    $instalacao = Instalacao::create(['dispositivo_id' => $dispositivo->id, 'lixeira_id' => $lixeira->id, 'iniciada_em' => now()->subDay()]);

    echo "banco: {$banco}; {$processos} processos × {$porProcesso} envios, todos na mesma lixeira\n";

    $largada = microtime(true) + 3.0; // dá tempo de todos subirem
    $filhos = [];
    for ($p = 0; $p < $processos; $p++) {
        $cmd = [PHP_BINARY, __FILE__, 'trabalhador', (string) $admin->id, (string) $lixeira->id, (string) $porProcesso, (string) $largada];
        $proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        $filhos[] = [$proc, $pipes];
    }

    $resultados = [];
    foreach ($filhos as [$proc, $pipes]) {
        $saida = stream_get_contents($pipes[1]);
        $erros = stream_get_contents($pipes[2]);
        proc_close($proc);
        if (trim($erros) !== '') {
            echo 'stderr de um trabalhador: '.substr(trim($erros), 0, 300)."\n";
        }
        foreach (array_filter(explode("\n", $saida)) as $linha) {
            $resultados[] = json_decode($linha, true);
        }
    }

    $total = $processos * $porProcesso;
    $ok = array_values(array_filter($resultados, fn ($r) => $r['ok'] ?? false));
    $falhas = array_values(array_filter($resultados, fn ($r) => ! ($r['ok'] ?? false)));
    $sequencias = array_column($ok, 'sequencia');
    sort($sequencias);

    $linhas = DB::table('leituras')->where('instalacao_id', $instalacao->id)->orderBy('sequencia')->get(['sequencia', 'medido_em', 'boot_count']);
    $estritamenteCrescente = true;
    for ($i = 1; $i < $linhas->count(); $i++) {
        if (! (strtotime((string) $linhas[$i]->medido_em) > strtotime((string) $linhas[$i - 1]->medido_em) || (string) $linhas[$i]->medido_em > (string) $linhas[$i - 1]->medido_em)) {
            $estritamenteCrescente = false;
        }
    }

    $conferencias = [
        "respostas recebidas = {$total}" => count($resultados) === $total,
        'todas aceitas (nenhum erro, nenhuma colisão)' => count($ok) === $total && $falhas === [],
        'sequências distintas e contíguas 0..'.($total - 1) => $sequencias === range(0, $total - 1),
        'linhas gravadas = envios' => $linhas->count() === $total,
        'todas no namespace da simulação manual (boot_count '.SimulacaoManual::BOOT_COUNT.')' => $linhas->every(fn ($l) => (int) $l->boot_count === SimulacaoManual::BOOT_COUNT),
        'medido_em estritamente crescente com a sequência' => $estritamenteCrescente,
    ];

    foreach ($conferencias as $texto => $passou) {
        printf("  %s  %s\n", $passou ? 'OK    ' : 'FALHOU', $texto);
    }
    foreach (array_slice($falhas, 0, 5) as $f) {
        echo '  falha: '.json_encode($f, JSON_UNESCAPED_UNICODE)."\n";
    }

    $status = in_array(false, $conferencias, true) ? 1 : 0;
    echo $status === 0 ? "RESULTADO: PASSOU\n" : "RESULTADO: FALHOU\n";
} finally {
    limpar();
    $restam = Organizacao::where('nome', 'like', MARCA.'%')->count() + DB::table('dispositivos')->where('codigo', 'SIM-CONC')->count();
    echo "limpeza: restam {$restam} registro(s) do teste em {$banco}\n";
}

exit($status);
