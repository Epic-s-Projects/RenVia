<?php

namespace App\Console\Commands;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Leitura;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Apaga as LEITURAS de dispositivos simulados, para o histórico sintético poder ser refeito.
 *
 * Existe porque não há unicidade em (instalacao_id, medido_em): reenviar um período com outro
 * boot_count duplicaria as linhas, e a única saída seria recriar o banco, o que destruiria também
 * as leituras reais (REN-001/ESP32-001).
 *
 * Salvaguardas:
 * - só dispositivos com tipo = 'simulado'; um código real informado é recusado;
 * - exige --confirmar (sem ele só mostra o que seria apagado);
 * - só roda em ambiente local ou de testes, sem opção de forçar;
 * - confere os registros que referenciam leituras ANTES de apagar. Hoje só existe
 *   alertas.leitura_abertura_id; qualquer outra tabela que passe a referenciar leituras faz o
 *   comando abortar em vez de adivinhar;
 * - nada de CASCADE nem de desabilitar constraints: as FKs continuam RESTRICT;
 * - dentro de uma transação, confere que o que NÃO era alvo continua intacto, senão desfaz.
 */
class LimparSimulados extends Command
{
    protected $signature = 'renvia:limpar-simulados
        {--dispositivo=* : Limita a estes dispositivos simulados (ex.: SIM-002). Sem a opção, todos os simulados}
        {--incluir-alertas : Apaga TAMBÉM os alertas abertos por leituras que serão apagadas}
        {--confirmar : Executa de fato (sem isto, só mostra o que seria apagado)}';

    protected $description = 'Apaga as leituras de dispositivos simulados (nunca as de dispositivos reais)';

    /** Tabelas que o comando sabe tratar: referenciam leituras e têm tratamento explícito abaixo. */
    private const TABELAS_CONHECIDAS = ['alertas'];

    public function handle(): int
    {
        // Sem --force de propósito: limpeza não pode ser liberada para outro ambiente.
        if (! app()->environment(['local', 'testing'])) {
            $this->error('Este comando só roda em ambiente local ou de testes.');

            return self::FAILURE;
        }

        try {
            $dispositivos = $this->resolverDispositivos($this->option('dispositivo'));
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        if ($dispositivos->isEmpty()) {
            $this->info('Nenhum dispositivo simulado encontrado. Nada a fazer.');

            return self::SUCCESS;
        }

        $instalacoes = Instalacao::whereIn('dispositivo_id', $dispositivos->pluck('id'))->pluck('id')->all();

        $porDispositivo = $dispositivos->map(fn (Dispositivo $d) => [
            $d->codigo,
            Leitura::whereIn('instalacao_id', Instalacao::select('id')->where('dispositivo_id', $d->id))->count(),
        ])->all();
        $total = array_sum(array_column($porDispositivo, 1));

        try {
            $this->conferirReferencias();
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $alertas = $this->alertasDasLeituras($instalacoes)->count();

        $this->table(['Dispositivo simulado', 'Leituras'], $porDispositivo);
        $this->line("Leituras a apagar: {$total}. Alertas abertos por elas: {$alertas}.");

        if ($alertas > 0 && ! $this->option('incluir-alertas')) {
            $this->error('Há alertas referenciando essas leituras. Nada foi apagado. Use --incluir-alertas para apagá-los junto (só os alertas ligados a estas leituras).');

            return self::FAILURE;
        }

        if (! $this->option('confirmar')) {
            $this->warn('Nada foi apagado. Repita o comando com --confirmar para executar.');

            return self::FAILURE;
        }

        try {
            [$leiturasApagadas, $alertasApagados, $reais] = DB::transaction(
                fn () => $this->apagar($dispositivos->pluck('id')->all(), $instalacoes)
            );
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->info("Leituras excluídas: {$leiturasApagadas}");
        $this->info("Alertas excluídos: {$alertasApagados}");
        $this->info("Leituras de dispositivos reais (intactas): {$reais}");
        $this->warn('O estado do simulador ficou desatualizado: rode "python -m renvia_sim resetar-estado" antes de gerar de novo.');

        return self::SUCCESS;
    }

    /**
     * Só devolve dispositivos simulados. Código informado que não existe ou que não é simulado
     * recusa o comando inteiro, para que um erro de digitação nunca vire "apagar outra coisa".
     *
     * @param  array<int, string>  $codigos
     * @return Collection<int, Dispositivo>
     */
    private function resolverDispositivos(array $codigos)
    {
        if ($codigos === []) {
            return Dispositivo::where('tipo', 'simulado')->orderBy('id')->get();
        }

        $encontrados = Dispositivo::whereIn('codigo', $codigos)->get();

        foreach ($codigos as $codigo) {
            $mesmoCodigo = $encontrados->where('codigo', $codigo);

            if ($mesmoCodigo->isEmpty()) {
                throw new RuntimeException("Dispositivo {$codigo} não existe. Nada foi apagado.");
            }

            if ($mesmoCodigo->contains(fn (Dispositivo $d) => $d->tipo !== 'simulado')) {
                throw new RuntimeException("{$codigo} não é um dispositivo simulado. Nada foi apagado.");
            }
        }

        return $encontrados->sortBy('id')->values();
    }

    /**
     * Pergunta ao próprio PostgreSQL quem referencia leituras. Se aparecer uma tabela que este
     * comando não conhece, aborta: apagar mesmo assim seria adivinhar o que fazer com ela.
     */
    private function conferirReferencias(): void
    {
        $tabelas = collect(DB::select(
            "select distinct c.conrelid::regclass::text as tabela
               from pg_constraint c
              where c.contype = 'f' and c.confrelid = 'leituras'::regclass"
        ))->pluck('tabela');

        $desconhecidas = $tabelas->reject(fn (string $t) => in_array($t, self::TABELAS_CONHECIDAS, true));

        if ($desconhecidas->isNotEmpty()) {
            throw new RuntimeException(
                'A(s) tabela(s) '.$desconhecidas->implode(', ').' referencia(m) leituras e este comando não sabe tratá-la(s). '
                .'Nada foi apagado. Atualize o comando antes de limpar.'
            );
        }
    }

    /** Alertas abertos por leituras dos dispositivos-alvo (alertas.leitura_abertura_id). */
    private function alertasDasLeituras(array $instalacoes)
    {
        return DB::table('alertas')->whereIn('leitura_abertura_id', function ($q) use ($instalacoes) {
            $q->select('id')->from('leituras')->whereIn('instalacao_id', $instalacoes);
        });
    }

    /**
     * @param  array<int, int>  $idsDispositivos
     * @param  array<int, int>  $instalacoes
     * @return array{int, int, int} leituras apagadas, alertas apagados, leituras de dispositivos reais
     */
    private function apagar(array $idsDispositivos, array $instalacoes): array
    {
        $foraDoAlvoAntes = DB::table('leituras')->whereNotIn('instalacao_id', $instalacoes)->count();
        $reais = $this->leiturasReais();

        $alertasApagados = 0;

        if ($this->option('incluir-alertas')) {
            // Só os alertas cuja leitura de abertura será apagada. Alerta de leitura real ou sem leitura fica.
            $alertasApagados = $this->alertasDasLeituras($instalacoes)->delete();
        }

        // Se algo ainda referenciar estas leituras o PostgreSQL recusa (ON DELETE RESTRICT) e o
        // QueryException desfaz a transação. Nada é forçado.
        $leiturasApagadas = DB::table('leituras')->whereIn('instalacao_id', $instalacoes)->delete();

        $restantes = DB::table('leituras')->whereIn('instalacao_id', $instalacoes)->count();
        $foraDoAlvoDepois = DB::table('leituras')->whereNotIn('instalacao_id', $instalacoes)->count();

        if ($restantes !== 0 || $foraDoAlvoDepois !== $foraDoAlvoAntes || $this->leiturasReais() !== $reais) {
            throw new RuntimeException('Verificação pós-exclusão falhou (sobraram leituras-alvo ou algo fora do alvo mudou). A transação foi desfeita.');
        }

        // dispositivos.rssi é o da medição válida mais recente CONHECIDA (CLAUDE.md §10.3). Sem nenhuma
        // leitura sobrando, não há medição conhecida. toBase(): não mexe em updated_at, como no TelemetriaService.
        foreach ($idsDispositivos as $id) {
            $temLeitura = Leitura::whereIn('instalacao_id', Instalacao::select('id')->where('dispositivo_id', $id))->exists();

            if (! $temLeitura) {
                Dispositivo::whereKey($id)->toBase()->update(['rssi' => null]);
            }
        }

        return [$leiturasApagadas, $alertasApagados, $reais];
    }

    private function leiturasReais(): int
    {
        return Leitura::whereIn(
            'instalacao_id',
            Instalacao::select('instalacoes.id')
                ->join('dispositivos', 'dispositivos.id', '=', 'instalacoes.dispositivo_id')
                ->where('dispositivos.tipo', 'real')
        )->count();
    }
}
