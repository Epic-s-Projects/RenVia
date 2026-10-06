<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;

/**
 * Tabela usuarios (RenVia/database/02_usuarios.sql).
 * Estende Authenticatable para uso futuro na autenticação (etapa própria).
 * Possibilidade futura: adicionar Notifiable se houver notificações por e-mail ou outro canal.
 */
class Usuario extends Authenticatable
{
    protected $table = 'usuarios';

    protected $fillable = [
        'organizacao_id',
        'name',
        'email',
        'password',
        'papel',
        'tag_rfid_uid',
        'ativo',
    ];

    protected $hidden = [
        'password',
    ];

    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'ativo' => 'boolean',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function organizacao(): BelongsTo
    {
        return $this->belongsTo(Organizacao::class, 'organizacao_id');
    }

    public function coletas(): HasMany
    {
        return $this->hasMany(Coleta::class, 'usuario_id');
    }
}
