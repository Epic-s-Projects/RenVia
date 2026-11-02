<?php

/**
 * Exporta, SOMENTE PARA LEITURA, as leituras e os alertas das lixeiras SIMULADAS para um JSON,
 * que reconstruir_alertas.py consome. Só executa SELECT: nada é gravado no banco.
 *
 * Uso (a partir de backend/):
 *   php scripts/alertas/exportar_leituras_alertas.php [caminho-de-saida.json]
 *
 * Saída padrão: storage/app/private/export-alertas.json (pasta ignorada pelo Git). O banco lido é o
 * do .env (normalmente `renvia`); o nome aparece no stderr. Os instantes saem como texto ISO com "Z"
 * e microssegundos, lidos em UTC pelo próprio PostgreSQL, para não depender do fuso do PHP.
 *
 * Só as lixeiras com dispositivo `simulado` entram: a REN-001 (real) fica de fora de propósito, porque
 * o histórico real pode chegar fora de ordem (store-and-forward) e a reconstrução só vale para
 * histórico enviado em ordem cronológica (ver o cabeçalho de reconstruir_alertas.py).
 */

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

$backend = dirname(__DIR__, 2);
$saida = $argv[1] ?? $backend.'/storage/app/private/export-alertas.json';

require $backend.'/vendor/autoload.php';
$app = require $backend.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$iso = fn (string $coluna) => "to_char({$coluna} at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
$linhas = fn (string $sql) => array_map(fn ($linha) => (array) $linha, DB::select($sql));

$simuladas = "select distinct i.lixeira_id from instalacoes i join dispositivos d on d.id = i.dispositivo_id where d.tipo = 'simulado'";

$exportacao = [
    'banco' => DB::selectOne('select current_database() as banco')->banco,
    'lixeiras' => $linhas("select id, codigo, limiar_atencao as la, limiar_critico as lc, histerese_pct as h from lixeiras where id in ({$simuladas}) order by id"),
    'dispositivos' => $linhas("select d.id, d.codigo, i.lixeira_id from dispositivos d join instalacoes i on i.dispositivo_id = d.id where d.tipo = 'simulado' order by d.id"),
    'leituras' => $linhas('select i.lixeira_id, l.id, i.dispositivo_id, l.boot_count, l.sequencia, '.$iso('l.medido_em')." as medido_em, l.ocupacao_pct from leituras l join instalacoes i on i.id = l.instalacao_id join dispositivos d on d.id = i.dispositivo_id where d.tipo = 'simulado' order by i.lixeira_id, l.medido_em, l.id"),
    'alertas' => $linhas('select a.id, a.lixeira_id, a.tipo, '.$iso('a.aberto_em').' as aberto_em, '.$iso('a.resolvido_em')." as resolvido_em, a.valor_disparo, a.leitura_abertura_id from alertas a where a.tipo in ('nivel_atencao', 'nivel_critico') and a.lixeira_id in ({$simuladas}) order by a.lixeira_id, a.tipo, a.aberto_em"),
];

file_put_contents($saida, json_encode($exportacao, JSON_UNESCAPED_UNICODE));

fwrite(STDERR, sprintf(
    "Banco: %s | %d lixeiras, %d leituras, %d alertas -> %s\n",
    $exportacao['banco'], count($exportacao['lixeiras']), count($exportacao['leituras']), count($exportacao['alertas']), $saida
));
