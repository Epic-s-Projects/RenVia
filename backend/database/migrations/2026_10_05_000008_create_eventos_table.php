<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/08_eventos.sql (fonte de verdade).
 * Eventos pontuais do dispositivo, separados da telemetria periódica.
 * Sem created_at/updated_at: o evento é imutável.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('eventos', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('instalacao_id');
            $table->string('tipo', 24);
            $table->timestampTz('ocorrido_em');
            $table->timestampTz('recebido_em')->default(DB::raw('now()'));
            $table->jsonb('payload')->default('{}');

            $table->foreign('instalacao_id', 'fk_eventos_instalacao')
                ->references('id')->on('instalacoes')
                ->restrictOnDelete();

            $table->rawIndex('instalacao_id, ocorrido_em DESC', 'idx_eventos_instalacao_ocorrido');
            $table->rawIndex('tipo, ocorrido_em DESC', 'idx_eventos_tipo_ocorrido');
        });

        // O Schema Builder nomeia a PK como eventos_pkey; o script usa pk_eventos.
        DB::statement('ALTER TABLE eventos RENAME CONSTRAINT eventos_pkey TO pk_eventos');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE eventos
                ADD CONSTRAINT chk_eventos_tipo
                CHECK (tipo IN ('boot','rfid_lido','aproximacao_pir',
                                'tampa_aberta','erro_sensor','wifi_reconectado'))
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE eventos
                ADD CONSTRAINT chk_eventos_payload_objeto
                CHECK (jsonb_typeof(payload) = 'object')
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('eventos');
    }
};
