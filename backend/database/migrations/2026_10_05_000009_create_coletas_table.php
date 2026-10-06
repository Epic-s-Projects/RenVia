<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/09_coletas.sql (fonte de verdade).
 * Registros de esvaziamento/coleta das lixeiras.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('coletas', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('lixeira_id');
            $table->bigInteger('usuario_id')->nullable(); // NULL apenas em coleta inferida
            $table->bigInteger('evento_id')->nullable();
            $table->string('tag_rfid_uid', 32)->nullable();
            $table->timestampTz('ocorrida_em');
            $table->string('origem', 16);
            $table->smallInteger('ocupacao_antes');
            $table->decimal('peso_antes_kg', 6, 3)->nullable();

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->foreign('lixeira_id', 'fk_coletas_lixeira')
                ->references('id')->on('lixeiras')
                ->restrictOnDelete();

            $table->foreign('usuario_id', 'fk_coletas_usuario')
                ->references('id')->on('usuarios')
                ->restrictOnDelete();

            $table->foreign('evento_id', 'fk_coletas_evento')
                ->references('id')->on('eventos')
                ->restrictOnDelete();

            // Um evento origina no máximo uma coleta; vários NULLs são permitidos.
            $table->unique('evento_id', 'uq_coletas_evento');

            $table->rawIndex('lixeira_id, ocorrida_em DESC', 'idx_coletas_lixeira_ocorrida');
            $table->index('usuario_id', 'idx_coletas_usuario');
        });

        // O Schema Builder nomeia a PK como coletas_pkey; o script usa pk_coletas.
        DB::statement('ALTER TABLE coletas RENAME CONSTRAINT coletas_pkey TO pk_coletas');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE coletas
                ADD CONSTRAINT chk_coletas_origem
                CHECK (origem IN ('rfid','manual','inferida'))
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE coletas
                ADD CONSTRAINT chk_coletas_ocupacao
                CHECK (ocupacao_antes BETWEEN 0 AND 100)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE coletas
                ADD CONSTRAINT chk_coletas_peso
                CHECK (peso_antes_kg IS NULL OR peso_antes_kg >= 0)
            SQL);

        // CHECKs condicionais por origem.
        DB::statement(<<<'SQL'
            ALTER TABLE coletas
                ADD CONSTRAINT chk_coletas_rfid_dados
                CHECK (
                    origem <> 'rfid'
                    OR (tag_rfid_uid IS NOT NULL AND evento_id IS NOT NULL)
                )
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE coletas
                ADD CONSTRAINT chk_coletas_inferida_sem_usuario
                CHECK (origem <> 'inferida' OR usuario_id IS NULL)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE coletas
                ADD CONSTRAINT chk_coletas_manual_com_usuario
                CHECK (origem <> 'manual' OR usuario_id IS NOT NULL)
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('coletas');
    }
};
