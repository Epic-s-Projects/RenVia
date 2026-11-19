<?php

namespace App\Models;

use App\Models\Concerns\IsoladoPorOrganizacao;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela lixeiras (RenVia/database/03_lixeiras.sql). Ponto físico de descarte.
 */
class Lixeira extends Model
{
    // Isolamento por organização: scope LOCAL visivelPara($usuario), chamado explicitamente nas
    // rotas de usuário (Etapa 18). Não há Global Scope: a ingestão de telemetria roda sem usuário.
    use IsoladoPorOrganizacao;

    protected $table = 'lixeiras';

    protected $fillable = [
        'organizacao_id',
        'codigo',
        'descricao',
        'latitude',
        'longitude',
        'altura_util_mm',
        'zona_morta_mm',
        'volume_util_l',
        'limiar_atencao',
        'limiar_critico',
        'histerese_pct',
        'intervalo_envio_s',
        'ativo',
    ];

    protected function casts(): array
    {
        return [
            'latitude' => 'decimal:6',
            'longitude' => 'decimal:6',
            'volume_util_l' => 'decimal:2',
            'ativo' => 'boolean',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function scopeAtiva(Builder $query): Builder
    {
        return $query->where('ativo', true);
    }

    /**
     * ocupacao_pct de uma leitura (CLAUDE.md §11.4, contrato §9.1):
     *
     *     (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100
     *
     * Ordem obrigatória: calcular, arredondar (meio-ponto sobe: 32,5 → 33), clampar em [0, 100].
     * Multiplicar por 100 ANTES de dividir mantém exato o meio-ponto (65/2 = 32,5 cabe num float),
     * então round() não erra por resíduo de ponto flutuante.
     * Não há divisão por zero: chk_lixeiras_zona_morta garante zona_morta_mm < altura_util_mm.
     */
    public function ocupacaoPara(int $distanciaMm): int
    {
        $ocupacao = round(
            ($this->altura_util_mm - $distanciaMm) * 100 / ($this->altura_util_mm - $this->zona_morta_mm)
        );

        // Negativos (distância maior que a altura útil) arredondam para longe do zero,
        // mas o clamp os leva a 0 de qualquer jeito.
        return (int) max(0, min(100, $ocupacao));
    }

    /**
     * INVERSA de ocupacaoPara(), para a simulação manual (Etapa 30): a distância (mm) cuja ocupação
     * calculada é a pedida. distancia = altura_util − (ocupacao / 100) × (altura_util − zona_morta),
     * arredondada ao milímetro (meio-ponto sobe, como na ida).
     *
     * Quem decide a ocupação gravada continua sendo ocupacaoPara(): esta só ESCOLHE a distância. Com
     * (altura_util − zona_morta) >= 100 mm, todo percentual inteiro de 0 a 100 volta exato (verificado
     * por força bruta para 1 a 1000 mm); abaixo disso alguns percentuais não existem (resolução de
     * 100 / (altura_util − zona_morta) pontos por milímetro) e `ocupacaoExataPara()` diz se é o caso.
     */
    public function distanciaPara(int $ocupacaoPct): int
    {
        $curso = $this->altura_util_mm - $this->zona_morta_mm;

        return (int) round($this->altura_util_mm - ($ocupacaoPct / 100) * $curso);
    }

    /** A distância escolhida por distanciaPara() reproduz EXATAMENTE a ocupação pedida? */
    public function ocupacaoExataPara(int $ocupacaoPct): bool
    {
        return $this->ocupacaoPara($this->distanciaPara($ocupacaoPct)) === $ocupacaoPct;
    }

    /** Pontos percentuais por milímetro: o menor passo possível entre duas ocupações (100 / curso útil). */
    public function resolucaoPct(): float
    {
        return round(100 / ($this->altura_util_mm - $this->zona_morta_mm), 2);
    }

    /**
     * Defaults das colunas (database/03_lixeiras.sql), usados na criação pela API quando o campo não
     * é enviado (Etapa 20). Precisam ser IGUAIS aos do script: a checagem entre campos é feita com eles.
     */
    public const PADROES = [
        'zona_morta_mm' => 20,
        'limiar_atencao' => 70,
        'limiar_critico' => 90,
        'histerese_pct' => 5,
        'intervalo_envio_s' => 900,
    ];

    /**
     * Regras ENTRE campos da configuração (Etapa 20), as mesmas dos CHECKs de lixeiras, para a API
     * responder 422 com mensagem em vez de deixar o banco recusar (23514, 500). Função pura.
     *
     * @param  array{altura_util_mm: int, zona_morta_mm: int, limiar_atencao: int, limiar_critico: int, histerese_pct: int}  $v  valores FINAIS (atuais mesclados com os enviados)
     * @return array<string, list<string>> campo => mensagens; vazio = válido
     */
    public static function errosDeConfiguracao(array $v): array
    {
        $erros = [];

        // chk_lixeiras_zona_morta
        if ($v['zona_morta_mm'] >= $v['altura_util_mm']) {
            $erros['zona_morta_mm'][] = 'zona_morta_mm deve ser menor que altura_util_mm.';
        }

        // chk_lixeiras_ordem_limiares
        if ($v['limiar_atencao'] >= $v['limiar_critico']) {
            $erros['limiar_atencao'][] = 'limiar_atencao deve ser menor que limiar_critico.';
        }

        // chk_lixeiras_histerese_atencao
        if ($v['limiar_atencao'] - $v['histerese_pct'] < 0) {
            $erros['histerese_pct'][] = 'limiar_atencao − histerese_pct não pode ser negativo.';
        }

        // chk_lixeiras_histerese_critico: o fechamento do crítico fica ACIMA da abertura da atenção
        // (é o que mantém os alertas aninhados, CLAUDE.md §12.1).
        if ($v['limiar_atencao'] >= $v['limiar_critico'] - $v['histerese_pct']) {
            $erros['histerese_pct'][] = 'limiar_critico − histerese_pct deve ser maior que limiar_atencao.';
        }

        return $erros;
    }

    /**
     * Limiares dos dois alertas de nível (CLAUDE.md §12), sempre da configuração desta lixeira.
     * Cada tipo abre com ocupação >= "abre" e fecha com ocupação < "fecha"; a diferença entre os
     * dois é a histerese. Na lixeira padrão (70/90/5): atenção abre em 70 e fecha abaixo de 65;
     * crítico abre em 90 e fecha abaixo de 85.
     *
     * O chk_lixeiras_histerese_critico garante "fecha" do crítico > "abre" da atenção, então
     * crítico aberto implica atenção aberta (os comparadores ficam aninhados).
     *
     * @return array<string, array{severidade: string, abre: int, fecha: int}>
     */
    public function limiaresDeNivel(): array
    {
        $atencao = (int) $this->limiar_atencao;
        $critico = (int) $this->limiar_critico;
        $histerese = (int) $this->histerese_pct;

        return [
            'nivel_atencao' => ['severidade' => 'atencao', 'abre' => $atencao, 'fecha' => $atencao - $histerese],
            'nivel_critico' => ['severidade' => 'critico', 'abre' => $critico, 'fecha' => $critico - $histerese],
        ];
    }

    public function organizacao(): BelongsTo
    {
        return $this->belongsTo(Organizacao::class, 'organizacao_id');
    }

    public function instalacoes(): HasMany
    {
        return $this->hasMany(Instalacao::class, 'lixeira_id');
    }

    public function alertas(): HasMany
    {
        return $this->hasMany(Alerta::class, 'lixeira_id');
    }

    public function coletas(): HasMany
    {
        return $this->hasMany(Coleta::class, 'lixeira_id');
    }
}
