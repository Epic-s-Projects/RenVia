<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/02_usuarios.sql (fonte de verdade).
 * Usuários da plataforma: superadmin, admin e operador.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('usuarios', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('organizacao_id')->nullable(); // NULL apenas para superadmin
            $table->string('name', 120);
            $table->string('email', 160);
            $table->string('password', 255);
            $table->string('papel', 16);
            $table->string('tag_rfid_uid', 32)->nullable();
            $table->boolean('ativo')->default(true);

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->foreign('organizacao_id', 'fk_usuarios_organizacao')
                ->references('id')->on('organizacoes')
                ->restrictOnDelete();

            $table->unique('email', 'uq_usuarios_email');

            $table->index('organizacao_id', 'idx_usuarios_organizacao');
        });

        // O Schema Builder nomeia a PK como usuarios_pkey; o script usa pk_usuarios.
        DB::statement('ALTER TABLE usuarios RENAME CONSTRAINT usuarios_pkey TO pk_usuarios');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE usuarios
                ADD CONSTRAINT chk_usuarios_papel
                CHECK (papel IN ('superadmin','admin','operador'))
            SQL);

        // CHECK central do multi-tenancy: superadmin sem organização; admin/operador com organização.
        DB::statement(<<<'SQL'
            ALTER TABLE usuarios
                ADD CONSTRAINT chk_usuarios_papel_organizacao
                CHECK (
                    (papel = 'superadmin' AND organizacao_id IS NULL)
                    OR (papel IN ('admin','operador') AND organizacao_id IS NOT NULL)
                )
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE usuarios
                ADD CONSTRAINT chk_usuarios_superadmin_sem_rfid
                CHECK (papel <> 'superadmin' OR tag_rfid_uid IS NULL)
            SQL);

        // Índice único parcial: não representável no Schema Builder.
        DB::statement(<<<'SQL'
            CREATE UNIQUE INDEX uq_usuarios_org_rfid
                ON usuarios (organizacao_id, tag_rfid_uid)
                WHERE tag_rfid_uid IS NOT NULL
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('usuarios');
    }
};
