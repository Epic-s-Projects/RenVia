<?php

/**
 * Registra UMA coleta manual de DEMONSTRAÇÃO, pelo serviço oficial (App\Services\ColetaService).
 *
 * Usado pela carga de demonstração (simulador/demonstracao/carga_demo.py), no instante certo entre os
 * lotes de telemetria. Não é rota nem comando público: roda só por linha de comando, e RECUSA:
 *   - qualquer banco diferente do informado em --banco (o chamador diz qual espera);
 *   - qualquer lixeira que não seja REN-002..REN-020 (a REN-001 é o protótipo físico);
 *   - lixeira cujo dispositivo ativo não seja `simulado` (conferido no banco, não pelo código);
 *   - qualquer autor que não seja o operador de demonstração já existente (nenhuma conta é criada ou alterada).
 *
 * A coleta de demonstração NÃO é um serviço físico. A tabela `coletas` não tem coluna de observação, então
 * a marca é a própria lixeira (simulada, selo SIMULADO na tela) e o registro em estado/demo-carga-2026-11.json.
 *
 * Uso: php scripts/demonstracao/registrar_coleta_demo.php --banco=renvia --lixeira=REN-006 --ocorrida-em=2026-11-06T12:00:00Z
 * Saída (última linha): JSON {"lixeira":..,"coleta_id":..,"nova":true|false}  (nova=false: a deduplicação de 60 s reconheceu uma coleta já registrada)
 */

use App\Models\Lixeira;
use App\Models\Usuario;
use App\Services\ColetaService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

const EMAIL_OPERADOR_DEMO = 'operador@renvia.invalid';

function abortar(string $mensagem): never
{
    fwrite(STDERR, "ABORTADO: $mensagem\n");
    exit(1);
}

$opcoes = getopt('', ['banco:', 'lixeira:', 'ocorrida-em:']);
foreach (['banco', 'lixeira', 'ocorrida-em'] as $obrigatoria) {
    if (empty($opcoes[$obrigatoria])) {
        abortar("falta --$obrigatoria");
    }
}

$banco = (string) $opcoes['banco'];
$codigo = (string) $opcoes['lixeira'];

// O dotenv do Laravel é imutável: uma variável já presente no ambiente vence o .env. Assim o chamador
// aponta para um clone (ensaio) sem tocar no .env.
$raiz = dirname(__DIR__, 2);
require $raiz . '/vendor/autoload.php';
$app = require $raiz . '/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$conectado = DB::connection()->getDatabaseName();
if ($conectado !== $banco) {
    abortar("o banco conectado é '$conectado', e foi pedido '$banco'.");
}

if (! preg_match('/^REN-0(0[2-9]|1[0-9]|20)$/', $codigo)) {
    abortar("a lixeira '$codigo' não está em REN-002..REN-020 (a REN-001 é o protótipo físico e nunca é tocada).");
}

try {
    $ocorrida = CarbonImmutable::createFromFormat('Y-m-d\TH:i:s\Z', (string) $opcoes['ocorrida-em'], 'UTC');
} catch (Throwable) {
    $ocorrida = false;
}
if (! $ocorrida) {
    abortar('--ocorrida-em deve ser ISO 8601 em UTC com sufixo Z (ex.: 2026-11-06T12:00:00Z).');
}
if ($ocorrida->greaterThan(CarbonImmutable::now('UTC'))) {
    abortar('a coleta de demonstração não pode ser no futuro.');
}

$lixeira = Lixeira::where('codigo', $codigo)->first();
if ($lixeira === null) {
    abortar("a lixeira '$codigo' não existe.");
}

$tipo = DB::table('instalacoes')
    ->join('dispositivos', 'dispositivos.id', '=', 'instalacoes.dispositivo_id')
    ->where('instalacoes.lixeira_id', $lixeira->id)
    ->whereNull('instalacoes.encerrada_em')
    ->value('dispositivos.tipo');
if ($tipo !== 'simulado') {
    abortar("o dispositivo ativo de '$codigo' é '" . ($tipo ?? 'nenhum') . "', não 'simulado'.");
}

$operador = Usuario::where('email', EMAIL_OPERADOR_DEMO)->where('papel', 'operador')->where('ativo', true)->first();
if ($operador === null || (int) $operador->organizacao_id !== (int) $lixeira->organizacao_id) {
    abortar('o operador de demonstração não existe, está inativo ou não é da organização da lixeira.');
}

$resultado = app(ColetaService::class)->registrarManual($operador, $lixeira, $ocorrida);
if (isset($resultado['erro'])) {
    abortar("o serviço recusou: {$resultado['erro']}.");
}

echo json_encode(['lixeira' => $codigo, 'coleta_id' => $resultado['coleta_id'], 'nova' => $resultado['nova']]), "\n";
