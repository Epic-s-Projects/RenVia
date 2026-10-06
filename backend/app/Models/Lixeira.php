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
