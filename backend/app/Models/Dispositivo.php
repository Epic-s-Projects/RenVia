<?php

namespace App\Models;

use App\Models\Concerns\IsoladoPorOrganizacao;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

/**
 * Tabela dispositivos (RenVia/database/04_dispositivos.sql). ESP32 real ou simulado.
 * Online/offline não é coluna: é derivado de ultimo_contato_em.
 */
class Dispositivo extends Model
{
    // Isolamento por organização: scope LOCAL visivelPara($usuario), só nas rotas de usuário.
    // O middleware AutenticarDispositivo NÃO o usa: o dispositivo se identifica pelo próprio token.
    use IsoladoPorOrganizacao;

    protected $table = 'dispositivos';

    protected $fillable = [
        'organizacao_id',
        'codigo',
        'tipo',
        'token_hash',
        'firmware',
        'rssi',
        'ultimo_contato_em',
        'ativo',
    ];

    protected $hidden = [
        'token_hash',
    ];

    protected function casts(): array
    {
        return [
            'ultimo_contato_em' => 'datetime',
            'ativo' => 'boolean',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /**
     * Registra o contato do dispositivo agora, com o relógio do PostgreSQL (TIMESTAMPTZ, sem depender
     * do fuso da sessão). Usado pelo AutenticarDispositivo (toda requisição autenticada de dispositivo
     * ativo) e pela simulação manual (Etapa 30), para as duas darem o MESMO efeito.
     *
     * Por que não save(): save() também atualizaria updated_at, e ultimo_contato_em é estado de
     * comunicação, não alteração de cadastro. toBase() pula o Eloquent e grava só esta coluna.
     */
    public function registrarContato(): void
    {
        static::whereKey($this->getKey())->toBase()->update(['ultimo_contato_em' => DB::raw('now()')]);
    }

    public function scopeAtivo(Builder $query): Builder
    {
        return $query->where('ativo', true);
    }

    public function organizacao(): BelongsTo
    {
        return $this->belongsTo(Organizacao::class, 'organizacao_id');
    }

    public function instalacoes(): HasMany
    {
        return $this->hasMany(Instalacao::class, 'dispositivo_id');
    }
}
