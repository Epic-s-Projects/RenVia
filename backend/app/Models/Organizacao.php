<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Tabela organizacoes (RenVia/database/01_organizacoes.sql). Raiz do multi-tenancy.
 */
class Organizacao extends Model
{
    protected $table = 'organizacoes';

    protected $fillable = [
        'nome',
        'cnpj',
        'tipo',
        'email',
        'telefone',
        'cidade',
        'estado',
        'ativo',
    ];

    protected function casts(): array
    {
        return [
            'ativo' => 'boolean',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function usuarios(): HasMany
    {
        return $this->hasMany(Usuario::class, 'organizacao_id');
    }

    public function lixeiras(): HasMany
    {
        return $this->hasMany(Lixeira::class, 'organizacao_id');
    }

    public function dispositivos(): HasMany
    {
        return $this->hasMany(Dispositivo::class, 'organizacao_id');
    }
}
