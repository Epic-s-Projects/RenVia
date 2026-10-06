<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/04_dispositivos.sql (fonte de verdade).
 * ESP32 físicos e dispositivos simulados.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('dispositivos', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('organizacao_id');
            $table->string('codigo', 32);
            $table->string('tipo', 16);
            $table->string('token_hash', 255); // apenas o hash; nunca o token em claro
            $table->string('firmware', 32);
            $table->smallInteger('rssi')->nullable(); // snapshot atual; NULL antes da primeira comunicação
            $table->timestampTz('ultimo_contato_em')->nullable();
            $table->boolean('ativo')->default(true);

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->foreign('organizacao_id', 'fk_dispositivos_organizacao')
                ->references('id')->on('organizacoes')
                ->restrictOnDelete();

            $table->unique(['organizacao_id', 'codigo'], 'uq_dispositivos_org_codigo');

            $table->index('ultimo_contato_em', 'idx_dispositivos_ultimo_contato');
            $table->index('organizacao_id', 'idx_dispositivos_organizacao');
        });

        // O Schema Builder nomeia a PK como dispositivos_pkey; o script usa pk_dispositivos.
        DB::statement('ALTER TABLE dispositivos RENAME CONSTRAINT dispositivos_pkey TO pk_dispositivos');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE dispositivos
                ADD CONSTRAINT chk_dispositivos_tipo
                CHECK (tipo IN ('real','simulado'))
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('dispositivos');
    }
};
