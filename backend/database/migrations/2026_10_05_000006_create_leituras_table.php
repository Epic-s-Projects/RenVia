<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/06_leituras.sql (fonte de verdade).
 * Telemetria periódica recebida dos dispositivos.
 * Sem created_at/updated_at: a leitura é imutável.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('leituras', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('instalacao_id');
            $table->timestampTz('medido_em');
            $table->timestampTz('recebido_em')->default(DB::raw('now()'));
            $table->integer('boot_count');
            $table->integer('sequencia');
            $table->integer('distancia_mm');
            $table->smallInteger('distancia_desvio_mm')->nullable();
            $table->smallInteger('leituras_rejeitadas')->default(DB::raw('0'));
            $table->integer('peso_raw')->nullable();
            $table->decimal('temperatura_c', 4, 1)->nullable();
            $table->smallInteger('rssi');
            $table->smallInteger('ocupacao_pct');
            $table->decimal('peso_kg', 6, 3)->nullable();

            $table->foreign('instalacao_id', 'fk_leituras_instalacao')
                ->references('id')->on('instalacoes')
                ->restrictOnDelete();

            // Chave de idempotência da telemetria.
            $table->unique(['instalacao_id', 'boot_count', 'sequencia'], 'uq_leituras_idempotencia');

            $table->rawIndex('instalacao_id, medido_em DESC', 'idx_leituras_instalacao_medido');
        });

        // O Schema Builder nomeia a PK como leituras_pkey; o script usa pk_leituras.
        DB::statement('ALTER TABLE leituras RENAME CONSTRAINT leituras_pkey TO pk_leituras');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_boot_count
                CHECK (boot_count > 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_sequencia
                CHECK (sequencia >= 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_distancia
                CHECK (distancia_mm >= 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_desvio
                CHECK (distancia_desvio_mm IS NULL OR distancia_desvio_mm >= 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_rejeitadas
                CHECK (leituras_rejeitadas >= 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_ocupacao
                CHECK (ocupacao_pct BETWEEN 0 AND 100)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE leituras
                ADD CONSTRAINT chk_leituras_peso
                CHECK (peso_kg IS NULL OR peso_kg >= 0)
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('leituras');
    }
};
