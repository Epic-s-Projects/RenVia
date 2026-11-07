<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela leituras (RenVia/database/06_leituras.sql). Registro imutável, sem created_at/updated_at.
 */
class Leitura extends Model
{
    public $timestamps = false;

    protected $table = 'leituras';

    protected $fillable = [
        'instalacao_id',
        'medido_em',
        'recebido_em',
        'boot_count',
        'sequencia',
        'distancia_mm',
        'distancia_desvio_mm',
        'leituras_rejeitadas',
        'peso_raw',
        'temperatura_c',
        'rssi',
        'ocupacao_pct',
        'peso_kg',
    ];

    protected function casts(): array
    {
        return [
            'medido_em' => 'datetime',
            'recebido_em' => 'datetime',
            'temperatura_c' => 'decimal:1',
            'peso_kg' => 'decimal:3',
        ];
    }

    /**
     * Isolamento por organização (Etapa 19): a leitura chega à organização pela instalação, e a
     * instalação pela lixeira. Delega a Instalacao::visivelPara(), que delega a Lixeira::visivelPara():
     * a regra do papel continua em um lugar só (ver IsoladoPorLixeira). Scope local, não Global Scope.
     */
    public function scopeVisivelPara(Builder $query, Usuario $usuario): Builder
    {
        return $query->whereIn(
            $query->qualifyColumn('instalacao_id'),
            Instalacao::visivelPara($usuario)->select('instalacoes.id'),
        );
    }

    public function instalacao(): BelongsTo
    {
        return $this->belongsTo(Instalacao::class, 'instalacao_id');
    }

    /** Alertas abertos por esta leitura (alertas.leitura_abertura_id). */
    public function alertas(): HasMany
    {
        return $this->hasMany(Alerta::class, 'leitura_abertura_id');
    }
}
