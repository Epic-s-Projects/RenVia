<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela lixeiras (RenVia/database/03_lixeiras.sql). Ponto físico de descarte.
 */
class Lixeira extends Model
{
    // O isolamento por organização (Global Scope de tenant) entrará na etapa de multi-tenancy,
    // depois da autenticação.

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
