<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/05_instalacoes.sql (fonte de verdade).
 * Histórico do vínculo entre dispositivo e lixeira.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('instalacoes', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('dispositivo_id');
            $table->bigInteger('lixeira_id');
            $table->timestampTz('iniciada_em')->default(DB::raw('now()'));
            $table->timestampTz('encerrada_em')->nullable(); // NULL = instalação ativa
            $table->integer('peso_offset')->nullable();
            $table->decimal('peso_escala', 12, 4)->nullable();
            $table->text('observacao')->default('');

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->foreign('dispositivo_id', 'fk_instalacoes_dispositivo')
                ->references('id')->on('dispositivos')
                ->restrictOnDelete();

            $table->foreign('lixeira_id', 'fk_instalacoes_lixeira')
                ->references('id')->on('lixeiras')
                ->restrictOnDelete();
        });

        // O Schema Builder nomeia a PK como instalacoes_pkey; o script usa pk_instalacoes.
        DB::statement('ALTER TABLE instalacoes RENAME CONSTRAINT instalacoes_pkey TO pk_instalacoes');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE instalacoes
                ADD CONSTRAINT chk_instalacoes_periodo
                CHECK (encerrada_em IS NULL OR encerrada_em > iniciada_em)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE instalacoes
                ADD CONSTRAINT chk_instalacoes_escala
                CHECK (peso_escala IS NULL OR peso_escala <> 0)
            SQL);

        // Índices únicos parciais: no máximo uma instalação ativa por lixeira e por dispositivo.
        DB::statement(<<<'SQL'
            CREATE UNIQUE INDEX uq_instalacoes_lixeira_ativa
                ON instalacoes (lixeira_id)
                WHERE encerrada_em IS NULL
            SQL);

        DB::statement(<<<'SQL'
            CREATE UNIQUE INDEX uq_instalacoes_dispositivo_ativo
                ON instalacoes (dispositivo_id)
                WHERE encerrada_em IS NULL
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('instalacoes');
    }
};
