<?php

namespace App\Services;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Criação e encerramento de instalações (vínculo dispositivo ↔ lixeira ao longo do tempo), Etapa 20.
 *
 * Regras:
 * - dispositivo e lixeira da MESMA organização (CLAUDE.md §7). O schema não garante (um CHECK não
 *   consulta outra tabela): sem esta checagem, leituras de um dispositivo da organização B
 *   apareceriam numa lixeira da organização A;
 * - no máximo uma instalação ativa por lixeira e uma por dispositivo (índices únicos parciais
 *   uq_instalacoes_lixeira_ativa e uq_instalacoes_dispositivo_ativo). Checado ANTES, com as linhas
 *   travadas, para responder 409 com o motivo; o índice continua sendo a última barreira (23505 → 409);
 * - chk_instalacoes_periodo: encerrada_em > iniciada_em;
 * - instalação encerrada não reabre e nunca é excluída (o histórico de leituras aponta para ela).
 *
 * Locks: dispositivo → lixeira, a MESMA ordem da ingestão de telemetria (TelemetriaService), então
 * não há deadlock entre as duas. Instantes pelo relógio do PHP, como texto ISO com Z (§6.6).
 */
class InstalacaoService
{
    /**
     * @param  array{peso_offset?: ?int, peso_escala?: int|float|null, observacao?: string}  $campos
     * @return array{erro: string, mensagem: string, status: int, campo?: string}|array{instalacao_id: int}
     */
    public function criar(Dispositivo $dispositivo, Lixeira $lixeira, array $campos): array
    {
        if ((int) $dispositivo->organizacao_id !== (int) $lixeira->organizacao_id) {
            return ['status' => 422, 'erro' => 'validacao_falhou', 'campo' => 'lixeira_id',
                'mensagem' => 'O dispositivo e a lixeira devem pertencer à mesma organização.'];
        }

        try {
            return DB::transaction(function () use ($dispositivo, $lixeira, $campos): array {
                $dispositivo = Dispositivo::whereKey($dispositivo->id)->lockForUpdate()->firstOrFail();
                $lixeira = Lixeira::whereKey($lixeira->id)->lockForUpdate()->firstOrFail();

                if (! $dispositivo->ativo) {
                    return ['status' => 422, 'erro' => 'validacao_falhou', 'campo' => 'dispositivo_id',
                        'mensagem' => 'O dispositivo está desativado.'];
                }
                if (! $lixeira->ativo) {
                    return ['status' => 422, 'erro' => 'validacao_falhou', 'campo' => 'lixeira_id',
                        'mensagem' => 'A lixeira está desativada.'];
                }

                if (Instalacao::ativa()->where('lixeira_id', $lixeira->id)->exists()) {
                    return ['status' => 409, 'erro' => 'lixeira_com_instalacao_ativa',
                        'mensagem' => 'A lixeira já tem uma instalação ativa. Encerre-a antes de instalar outro dispositivo.'];
                }
                if (Instalacao::ativa()->where('dispositivo_id', $dispositivo->id)->exists()) {
                    return ['status' => 409, 'erro' => 'dispositivo_com_instalacao_ativa',
                        'mensagem' => 'O dispositivo já está instalado em outra lixeira. Encerre aquela instalação antes.'];
                }

                $agora = CarbonImmutable::now('UTC')->format(TelemetriaService::FORMATO_BANCO);

                // Savepoint: o 23505 do índice parcial (última barreira) não aborta a transação.
                $id = DB::transaction(fn () => DB::table('instalacoes')->insertGetId([
                    'dispositivo_id' => $dispositivo->id,
                    'lixeira_id' => $lixeira->id,
                    'iniciada_em' => $agora,
                    'peso_offset' => $campos['peso_offset'] ?? null,
                    'peso_escala' => $campos['peso_escala'] ?? null,
                    'observacao' => $campos['observacao'] ?? '',
                    'created_at' => $agora,
                    'updated_at' => $agora,
                ]));

                return ['instalacao_id' => $id];
            });
        } catch (UniqueConstraintViolationException) {
            return ['status' => 409, 'erro' => 'instalacao_ativa_existente',
                'mensagem' => 'O dispositivo ou a lixeira já tem uma instalação ativa.'];
        }
    }

    /**
     * Encerra AGORA. Depois disso o dispositivo recebe 409 sem_instalacao_ativa na API e as leituras
     * que ainda estiverem na fila dele não têm mais onde entrar: encerre depois que ele descarregar.
     *
     * @return array{erro: string, mensagem: string, status: int}|array{instalacao_id: int}
     */
    public function encerrar(Instalacao $instalacao): array
    {
        return DB::transaction(function () use ($instalacao): array {
            Dispositivo::whereKey($instalacao->dispositivo_id)->lockForUpdate()->firstOrFail();
            Lixeira::whereKey($instalacao->lixeira_id)->lockForUpdate()->firstOrFail();
            $atual = DB::table('instalacoes')->where('id', $instalacao->id)->lockForUpdate()->first(['encerrada_em', 'iniciada_em']);

            if ($atual->encerrada_em !== null) {
                return ['status' => 409, 'erro' => 'instalacao_encerrada', 'mensagem' => 'A instalação já está encerrada.'];
            }

            $agora = CarbonImmutable::now('UTC');

            // chk_instalacoes_periodo exige encerrada_em > iniciada_em (estrito).
            if ($agora->lte(CarbonImmutable::parse($atual->iniciada_em)->utc())) {
                return ['status' => 409, 'erro' => 'periodo_invalido',
                    'mensagem' => 'A instalação ainda não começou: o encerramento precisa ser posterior ao início.'];
            }

            $texto = $agora->format(TelemetriaService::FORMATO_BANCO);
            DB::table('instalacoes')->where('id', $instalacao->id)->update(['encerrada_em' => $texto, 'updated_at' => $texto]);

            return ['instalacao_id' => $instalacao->id];
        });
    }
}
