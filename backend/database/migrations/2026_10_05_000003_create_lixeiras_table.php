<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/03_lixeiras.sql (fonte de verdade).
 * Pontos físicos de descarte monitorados.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('lixeiras', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('organizacao_id');
            $table->string('codigo', 32);
            $table->string('descricao', 120);
            $table->decimal('latitude', 9, 6);
            $table->decimal('longitude', 9, 6);
            $table->integer('altura_util_mm');
            $table->integer('zona_morta_mm')->default(DB::raw('20'));
            $table->decimal('volume_util_l', 6, 2);
            $table->smallInteger('limiar_atencao')->default(DB::raw('70'));
            $table->smallInteger('limiar_critico')->default(DB::raw('90'));
            $table->smallInteger('histerese_pct')->default(DB::raw('5'));
            $table->integer('intervalo_envio_s')->default(DB::raw('900'));
            $table->boolean('ativo')->default(true);

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->foreign('organizacao_id', 'fk_lixeiras_organizacao')
                ->references('id')->on('organizacoes')
                ->restrictOnDelete();

            $table->unique(['organizacao_id', 'codigo'], 'uq_lixeiras_org_codigo');

            $table->index(['organizacao_id', 'ativo'], 'idx_lixeiras_organizacao_ativo');
        });

        // O Schema Builder nomeia a PK como lixeiras_pkey; o script usa pk_lixeiras.
        DB::statement('ALTER TABLE lixeiras RENAME CONSTRAINT lixeiras_pkey TO pk_lixeiras');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_altura
                CHECK (altura_util_mm > 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_zona_morta
                CHECK (zona_morta_mm >= 0 AND zona_morta_mm < altura_util_mm)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_volume
                CHECK (volume_util_l > 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_limiar_atencao
                CHECK (limiar_atencao BETWEEN 0 AND 100)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_limiar_critico
                CHECK (limiar_critico BETWEEN 0 AND 100)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_ordem_limiares
                CHECK (limiar_atencao < limiar_critico)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_histerese
                CHECK (histerese_pct BETWEEN 0 AND 20)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_histerese_atencao
                CHECK (limiar_atencao - histerese_pct >= 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_histerese_critico
                CHECK (limiar_critico - histerese_pct > limiar_atencao)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_intervalo
                CHECK (intervalo_envio_s > 0)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_latitude
                CHECK (latitude BETWEEN -90 AND 90)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE lixeiras
                ADD CONSTRAINT chk_lixeiras_longitude
                CHECK (longitude BETWEEN -180 AND 180)
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('lixeiras');
    }
};
