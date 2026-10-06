<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Tabela eventos (RenVia/database/08_eventos.sql). Registro imutável, sem created_at/updated_at.
 */
class Evento extends Model
{
    public $timestamps = false;

    protected $table = 'eventos';

    protected $fillable = [
        'instalacao_id',
        'tipo',
        'ocorrido_em',
        'recebido_em',
        'payload',
    ];

    protected function casts(): array
    {
        return [
            'ocorrido_em' => 'datetime',
            'recebido_em' => 'datetime',
            'payload' => 'array',
        ];
    }

    public function instalacao(): BelongsTo
    {
        return $this->belongsTo(Instalacao::class, 'instalacao_id');
    }

    /** hasOne, não hasMany: coletas.evento_id é UNIQUE. */
    public function coleta(): HasOne
    {
        return $this->hasOne(Coleta::class, 'evento_id');
    }
}
