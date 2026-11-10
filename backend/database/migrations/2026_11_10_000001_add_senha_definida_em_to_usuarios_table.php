<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Etapa 24: usuarios.senha_definida_em (RenVia/database/02_usuarios.sql, fonte de verdade).
 *
 * Migration NOVA, e não edição da 000002: o banco de desenvolvimento ganha a coluna com um
 * "php artisan migrate" comum, sem migrate:fresh e sem perder dados.
 *
 * Semântica: NULL = a senha atual foi gerada por terceiro e precisa ser trocada no primeiro acesso.
 *
 * Backfill: as contas que já existiam recebem senha_definida_em = created_at, para NÃO virarem
 * retroativamente contas pendentes. É uma CONVENÇÃO DE COMPATIBILIDADE, não o instante real em que a
 * senha foi escolhida (desconhecido). updated_at não é tocado: não é uma alteração feita pelo
 * usuário, e sim o preenchimento de uma coluna nova (exceção consciente ao CLAUDE.md §6.3).
 * Verificado sobre registros preexistentes por scripts/validacao/verificar_backfill_senha.php.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('usuarios', function (Blueprint $table) {
            // defaultTimePrecision(null) (AppServiceProvider): gera TIMESTAMPTZ, como o script.
            $table->timestampTz('senha_definida_em')->nullable();
        });

        DB::update('UPDATE usuarios SET senha_definida_em = created_at WHERE senha_definida_em IS NULL');
    }

    public function down(): void
    {
        Schema::table('usuarios', function (Blueprint $table) {
            $table->dropColumn('senha_definida_em');
        });
    }
};
