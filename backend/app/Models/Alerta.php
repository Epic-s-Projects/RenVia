<?php

namespace App\Models;

use App\Models\Concerns\IsoladoPorLixeira;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela alertas (RenVia/database/07_alertas.sql). Um alerta por episódio, com ciclo de vida próprio.
 */
class Alerta extends Model
{
    use IsoladoPorLixeira;

    protected $table = 'alertas';

    protected $fillable = [
        'lixeira_id',
        'leitura_abertura_id',
        'tipo',
        'severidade',
        'aberto_em',
        'reconhecido_em',
        'resolvido_em',
        'valor_disparo',
        'motivo_resolucao',
    ];

    protected function casts(): array
    {
        return [
            'aberto_em' => 'datetime',
            'reconhecido_em' => 'datetime',
            'resolvido_em' => 'datetime',
            'valor_disparo' => 'decimal:2',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /** Alerta aberto = ainda não resolvido. */
    public function scopeAberto(Builder $query): Builder
    {
        return $query->whereNull('resolvido_em');
    }

    public function lixeira(): BelongsTo
    {
        return $this->belongsTo(Lixeira::class, 'lixeira_id');
    }

    /** Leitura que abriu o alerta; NULL em alertas sem leitura (ex.: dispositivo_silencioso). */
    public function leituraAbertura(): BelongsTo
    {
        return $this->belongsTo(Leitura::class, 'leitura_abertura_id');
    }
}
