<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Tabela coletas (RenVia/database/09_coletas.sql). Esvaziamento/coleta de uma lixeira.
 */
class Coleta extends Model
{
    protected $table = 'coletas';

    protected $fillable = [
        'lixeira_id',
        'usuario_id',
        'evento_id',
        'tag_rfid_uid',
        'ocorrida_em',
        'origem',
        'ocupacao_antes',
        'peso_antes_kg',
    ];

    protected function casts(): array
    {
        return [
            'ocorrida_em' => 'datetime',
            'peso_antes_kg' => 'decimal:3',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function lixeira(): BelongsTo
    {
        return $this->belongsTo(Lixeira::class, 'lixeira_id');
    }

    /** NULL apenas quando a origem for "inferida". */
    public function usuario(): BelongsTo
    {
        return $this->belongsTo(Usuario::class, 'usuario_id');
    }

    /** NULL em coleta manual ou inferida sem evento correspondente. */
    public function evento(): BelongsTo
    {
        return $this->belongsTo(Evento::class, 'evento_id');
    }
}
