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
