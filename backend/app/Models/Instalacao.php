<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela instalacoes (RenVia/database/05_instalacoes.sql).
 * Vínculo dispositivo-lixeira ao longo do tempo; guarda a calibração de peso do par.
 */
class Instalacao extends Model
{
    protected $table = 'instalacoes';

    protected $fillable = [
        'dispositivo_id',
        'lixeira_id',
        'iniciada_em',
        'encerrada_em',
        'peso_offset',
        'peso_escala',
        'observacao',
    ];

    protected function casts(): array
    {
        return [
            'iniciada_em' => 'datetime',
            'encerrada_em' => 'datetime',
            'peso_escala' => 'decimal:4',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /** Instalação ativa = ainda não encerrada. */
    public function scopeAtiva(Builder $query): Builder
    {
        return $query->whereNull('encerrada_em');
    }

    public function dispositivo(): BelongsTo
    {
        return $this->belongsTo(Dispositivo::class, 'dispositivo_id');
    }

    public function lixeira(): BelongsTo
    {
        return $this->belongsTo(Lixeira::class, 'lixeira_id');
    }

    public function leituras(): HasMany
    {
        return $this->hasMany(Leitura::class, 'instalacao_id');
    }

    public function eventos(): HasMany
    {
        return $this->hasMany(Evento::class, 'instalacao_id');
    }
}
