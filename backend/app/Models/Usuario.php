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

    /**
     * senha_definida_em (Etapa 24) NÃO está no $fillable: só o fluxo de senha a grava, por forceFill.
     * NULL = a senha atual foi gerada por terceiro (cadastro ou redefinição administrativa) e precisa
     * ser trocada no primeiro acesso.
     */
    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'ativo' => 'boolean',
            'senha_definida_em' => 'datetime',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /**
     * O usuário ainda não definiu a própria senha (Etapa 24). Enquanto true, o middleware
     * senha.definida só libera /auth/me, /auth/primeiro-acesso (Etapa 27), /auth/senha e /auth/logout.
     */
    public function precisaTrocarSenha(): bool
    {
        return $this->senha_definida_em === null;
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
