<?php

namespace App\Http\Respostas;

use App\Models\Lixeira;
use App\Services\ConsultaLixeiras;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Como uma lixeira aparece nas respostas (Etapa 19). Lista EXPLÍCITA de campos, como o UsuarioJson:
 * nenhum Model nem relacionamento é serializado automaticamente, então token_hash, password e
 * tag_rfid_uid não têm como sair, mesmo que o schema ganhe colunas novas.
 *
 * O estado (normal/atencao/critico) e a conectividade (online/offline) são DERIVADOS aqui, na saída
 * (CLAUDE.md §10.2 e §12.1): não existem como coluna.
 */
class LixeiraJson
{
    /**
     * Item da listagem (GET /lixeiras).
     *
     * @param  object|null  $instalacaoAtiva  linha de ConsultaLixeiras::instalacoes() ou null
     * @param  object|null  $ultima  linha de ConsultaLixeiras::ultimasLeituras() ou null
     * @param  Collection<int, object>  $abertos  alertas abertos da lixeira (pode ser vazia)
     */
    public static function resumo(Lixeira $lixeira, ?object $instalacaoAtiva, ?object $ultima, Collection $abertos, CarbonImmutable $agora, ?string $ultimaColeta = null): array
    {
        return [
            'id' => $lixeira->id,
            'codigo' => $lixeira->codigo,
            'descricao' => $lixeira->descricao,
            'ativo' => $lixeira->ativo,
            'organizacao' => self::organizacao($lixeira),
            // Etapa 25 (ajuste): o mapa precisa do ponto de TODAS as lixeiras; sem isto, pedia o detalhe de cada uma.
            // Mesmo tipo e mesma origem do detalhe (coluna da própria lixeira, sem consulta extra). (0, 0) = sem localização.
            'latitude' => (float) $lixeira->latitude,
            'longitude' => (float) $lixeira->longitude,
            'origem' => ConsultaLixeiras::origem($instalacaoAtiva),
            'dispositivo' => $instalacaoAtiva === null ? null : self::dispositivo($instalacaoAtiva, $lixeira, $agora, false),
            'ultima_leitura' => $ultima === null ? null : LeituraJson::resumo((array) $ultima, self::dispositivoDaLeitura($ultima)),
            // Instante (ocorrida_em) da última coleta, ou null. Não altera estado nem alertas: serve só para a
            // tela saber se a última medição ficou ANTES de uma coleta (a ocupação atual é então desconhecida).
            'ultima_coleta_em' => Tempo::iso($ultimaColeta),
            'ocupacao_operacional' => self::ocupacaoOperacional($ultima, $ultimaColeta, $instalacaoAtiva),
            'estado' => ConsultaLixeiras::estado($abertos->pluck('tipo')),
            'alertas_abertos' => $abertos->count(),
        ];
    }

    /**
     * Detalhe (GET /lixeiras/{id}).
     *
     * @param  Collection<int, object>  $instalacoes  TODAS as instalações da lixeira (nova -> antiga)
     */
    public static function detalhe(Lixeira $lixeira, Collection $instalacoes, ?object $ultima, Collection $abertos, CarbonImmutable $agora, ?string $ultimaColeta = null): array
    {
        $ativa = $instalacoes->first(fn ($i) => $i->encerrada_em === null);
        $anteriores = $instalacoes->filter(fn ($i) => $i->encerrada_em !== null)->values();

        return [
            'id' => $lixeira->id,
            'codigo' => $lixeira->codigo,
            'descricao' => $lixeira->descricao,
            'ativo' => $lixeira->ativo,
            'organizacao' => self::organizacao($lixeira),
            'latitude' => (float) $lixeira->latitude,
            'longitude' => (float) $lixeira->longitude,
            'criado_em' => Tempo::iso($lixeira->created_at),

            'altura_util_mm' => (int) $lixeira->altura_util_mm,
            'zona_morta_mm' => (int) $lixeira->zona_morta_mm,
            'volume_util_l' => (float) $lixeira->volume_util_l,
            'intervalo_envio_s' => (int) $lixeira->intervalo_envio_s,
            'limiares' => self::limiares($lixeira),

            'origem' => ConsultaLixeiras::origem($ativa),
            'instalacao_ativa' => $ativa === null ? null : [
                'id' => (int) $ativa->instalacao_id,
                'iniciada_em' => Tempo::iso($ativa->iniciada_em),
                // Só se há calibração de peso; peso_offset e peso_escala não saem.
                'peso_calibrado' => self::booleano($ativa->peso_calibrado),
                'dispositivo' => self::dispositivo($ativa, $lixeira, $agora, true),
            ],
            'instalacoes_anteriores' => $anteriores->map(fn ($i) => [
                'id' => (int) $i->instalacao_id,
                'iniciada_em' => Tempo::iso($i->iniciada_em),
                'encerrada_em' => Tempo::iso($i->encerrada_em),
                'dispositivo' => ['id' => (int) $i->dispositivo_id, 'codigo' => $i->codigo, 'tipo' => $i->tipo],
            ])->all(),

            'ultima_leitura' => $ultima === null ? null : LeituraJson::de((array) $ultima, self::dispositivoDaLeitura($ultima)),
            'ultima_coleta_em' => Tempo::iso($ultimaColeta),
            'ocupacao_operacional' => self::ocupacaoOperacional($ultima, $ultimaColeta, $ativa),
            'estado' => ConsultaLixeiras::estado($abertos->pluck('tipo')),
            'alertas_abertos' => $abertos->map(fn ($a) => AlertaJson::aberto((array) $a))->all(),
        ];
    }

    /**
     * A ocupação operacional (Etapa 35), derivada pelo ConsultaLixeiras SEM consulta extra: a mesma última
     * leitura, a mesma última coleta e a origem da instalação ativa que a resposta já tem. É o ÚNICO lugar
     * onde a regra é aplicada; listagem, detalhe e o simulador usam o mesmo cálculo.
     *
     * @return array{valor_pct: int|null, base: string, referencia_em: string|null}
     */
    public static function ocupacaoOperacional(?object $ultima, ?string $ultimaColeta, ?object $instalacaoAtiva): array
    {
        $o = ConsultaLixeiras::ocupacaoOperacional($ultima, $ultimaColeta, ConsultaLixeiras::origem($instalacaoAtiva));

        return ['valor_pct' => $o['valor_pct'], 'base' => $o['base'], 'referencia_em' => Tempo::iso($o['referencia_em'])];
    }

    private static function organizacao(Lixeira $lixeira): array
    {
        // Só id e nome: o CNPJ, o e-mail e o telefone da organização não pertencem a esta resposta.
        return ['id' => $lixeira->organizacao->id, 'nome' => $lixeira->organizacao->nome];
    }

    private static function limiares(Lixeira $lixeira): array
    {
        $niveis = $lixeira->limiaresDeNivel();

        return [
            'atencao' => ['abre' => $niveis['nivel_atencao']['abre'], 'fecha' => $niveis['nivel_atencao']['fecha']],
            'critico' => ['abre' => $niveis['nivel_critico']['abre'], 'fecha' => $niveis['nivel_critico']['fecha']],
            'histerese_pct' => (int) $lixeira->histerese_pct,
        ];
    }

    /** Dispositivo da instalação ativa, com a conectividade derivada. $completo acrescenta firmware, rssi e ativo. */
    private static function dispositivo(object $linha, Lixeira $lixeira, CarbonImmutable $agora, bool $completo): array
    {
        $contato = $linha->ultimo_contato_em === null ? null : Tempo::carbon($linha->ultimo_contato_em);

        $dispositivo = [
            'id' => (int) $linha->dispositivo_id,
            'codigo' => $linha->codigo,
            'tipo' => $linha->tipo,
            'ultimo_contato_em' => Tempo::iso($contato),
            'conectividade' => ConsultaLixeiras::conectividade($contato, (int) $lixeira->intervalo_envio_s, $agora),
        ];

        if (! $completo) {
            return $dispositivo;
        }

        return $dispositivo + [
            'firmware' => $linha->firmware,
            'rssi' => $linha->rssi === null ? null : (int) $linha->rssi,
            'ativo' => self::booleano($linha->ativo),
        ];
    }

    /** O dispositivo que MEDIU a leitura (pode não ser o da instalação ativa de hoje). */
    private static function dispositivoDaLeitura(object $ultima): array
    {
        return ['id' => $ultima->dispositivo_id, 'codigo' => $ultima->dispositivo_codigo, 'tipo' => $ultima->dispositivo_tipo];
    }

    /** O driver pode entregar bool nativo ou "t"/"f": a string "f" é truthy no PHP. */
    private static function booleano(mixed $valor): bool
    {
        return in_array($valor, [true, 't', 'true', 1, '1'], true);
    }
}
