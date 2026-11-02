<?php

namespace App\Models;

use App\Models\Concerns\IsoladoPorOrganizacao;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;

/**
 * Tabela usuarios (RenVia/database/02_usuarios.sql).
 * Autentica por sessão (Sanctum em modo SPA, Etapa 18). NÃO usa HasApiTokens: não há tokens de
 * usuário nem a tabela personal_access_tokens.
 * Possibilidade futura: adicionar Notifiable se houver notificações por e-mail ou outro canal.
 */
class Usuario extends Authenticatable
{
    use IsoladoPorOrganizacao;

    protected $table = 'usuarios';

    /**
     * "Lembrar-me" desligado: a tabela usuarios não tem a coluna remember_token. Com o nome
     * padrão, um login com remember = true tentaria gravar a coluna e daria erro de SQL. Vazio,
     * o Laravel trata o recurso como inexistente.
     */
    protected $rememberTokenName = '';

    /**
     * ATENÇÃO: papel e organizacao_id estão aqui porque os seeders precisam. Por isso NUNCA usar
     * fill($request->all()) nem update($request->all()) em Usuario: seria escalada de privilégio.
     * Os Form Requests marcam os dois como "prohibited" (CLAUDE.md §14).
     */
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

    public function ehSuperadmin(): bool
    {
        return $this->papel === 'superadmin';
    }

    public function ehAdmin(): bool
    {
        return $this->papel === 'admin';
    }

    /**
     * O usuário pode usar o sistema agora: ele está ativo e, se não for superadmin, a organização
     * dele também. Conferido no login e a cada requisição (middleware usuario.ativo).
     */
    public function temAcessoAtivo(): bool
    {
        if (! $this->ativo) {
            return false;
        }

        if ($this->ehSuperadmin()) {
            return true;
        }

        return $this->organizacao?->ativo === true;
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
