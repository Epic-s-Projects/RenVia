<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/07_alertas.sql (fonte de verdade).
 * Episódios de atenção/crítico e outros alertas operacionais.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('alertas', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->bigInteger('lixeira_id');
            $table->bigInteger('leitura_abertura_id')->nullable(); // NULL em alertas sem leitura (ex.: dispositivo_silencioso)
            $table->string('tipo', 24);
            $table->string('severidade', 12);
            $table->timestampTz('aberto_em')->default(DB::raw('now()'));
            $table->timestampTz('reconhecido_em')->nullable();
            $table->timestampTz('resolvido_em')->nullable(); // NULL = alerta aberto
            $table->decimal('valor_disparo', 8, 2)->nullable();
            $table->string('motivo_resolucao', 24)->nullable();

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->foreign('lixeira_id', 'fk_alertas_lixeira')
                ->references('id')->on('lixeiras')
                ->restrictOnDelete();

            $table->foreign('leitura_abertura_id', 'fk_alertas_leitura')
                ->references('id')->on('leituras')
                ->restrictOnDelete();

            $table->rawIndex('lixeira_id, aberto_em DESC', 'idx_alertas_lixeira_aberto');
        });

        // O Schema Builder nomeia a PK como alertas_pkey; o script usa pk_alertas.
        DB::statement('ALTER TABLE alertas RENAME CONSTRAINT alertas_pkey TO pk_alertas');

        // CHECKs não são representáveis no Schema Builder.
        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_tipo
                CHECK (tipo IN ('nivel_atencao','nivel_critico',
                                'temperatura_anomala','dispositivo_silencioso'))
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_severidade
                CHECK (severidade IN ('atencao','critico'))
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_motivo
                CHECK (motivo_resolucao IS NULL
                       OR motivo_resolucao IN ('histerese','coleta','manual'))
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_reconhecido
                CHECK (reconhecido_em IS NULL OR reconhecido_em >= aberto_em)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_resolvido
                CHECK (resolvido_em IS NULL OR resolvido_em >= aberto_em)
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_ordem_ciclo
                CHECK (reconhecido_em IS NULL OR resolvido_em IS NULL
                       OR resolvido_em >= reconhecido_em)
            SQL);

        // Alerta resolvido exige motivo; alerta aberto não pode ter motivo.
        DB::statement(<<<'SQL'
            ALTER TABLE alertas
                ADD CONSTRAINT chk_alertas_motivo_coerente
                CHECK (
                    (resolvido_em IS NULL AND motivo_resolucao IS NULL)
                    OR (resolvido_em IS NOT NULL AND motivo_resolucao IS NOT NULL)
                )
            SQL);

        // Índice único parcial: um alerta aberto por tipo e lixeira (um alerta por episódio).
        DB::statement(<<<'SQL'
            CREATE UNIQUE INDEX uq_alertas_aberto
                ON alertas (lixeira_id, tipo)
                WHERE resolvido_em IS NULL
            SQL);

        // Índice parcial com DESC: painel de alertas ativos.
        DB::statement(<<<'SQL'
            CREATE INDEX idx_alertas_abertos
                ON alertas (aberto_em DESC)
                WHERE resolvido_em IS NULL
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('alertas');
    }
};
