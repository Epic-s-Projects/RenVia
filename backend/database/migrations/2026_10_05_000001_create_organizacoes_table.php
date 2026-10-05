<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tradução fiel de RenVia/database/01_organizacoes.sql (fonte de verdade).
 * Raiz do multi-tenancy.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organizacoes', function (Blueprint $table) {
            $table->id(); // BIGSERIAL NOT NULL + PRIMARY KEY
            $table->string('nome', 150);
            $table->char('cnpj', 18); // formatado: 00.000.000/0000-00
            $table->string('tipo', 30);
            $table->string('email', 160);
            $table->string('telefone', 30);
            $table->string('cidade', 100);
            $table->char('estado', 2);
            $table->boolean('ativo')->default(true);

            // timestampsTz() geraria colunas nullable e sem default; o script exige NOT NULL DEFAULT NOW().
            $table->timestampTz('created_at')->default(DB::raw('now()'));
            $table->timestampTz('updated_at')->default(DB::raw('now()'));

            $table->unique('cnpj', 'uq_organizacoes_cnpj');
        });

        // O Schema Builder nomeia a PK como organizacoes_pkey; o script usa pk_organizacoes.
        DB::statement('ALTER TABLE organizacoes RENAME CONSTRAINT organizacoes_pkey TO pk_organizacoes');

        // CHECKs não são representáveis no Schema Builder.
        // Nowdoc: mantém "\." literal na regex, sem interpretação do PHP.
        DB::statement(<<<'SQL'
            ALTER TABLE organizacoes
                ADD CONSTRAINT chk_organizacoes_cnpj_formato
                CHECK (cnpj ~ '^[0-9]{2}\.[0-9]{3}\.[0-9]{3}/[0-9]{4}-[0-9]{2}$')
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE organizacoes
                ADD CONSTRAINT chk_organizacoes_tipo
                CHECK (tipo IN ('universidade','empresa','escola','orgao_publico','outro'))
            SQL);

        DB::statement(<<<'SQL'
            ALTER TABLE organizacoes
                ADD CONSTRAINT chk_organizacoes_estado
                CHECK (estado ~ '^[A-Z]{2}$')
            SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('organizacoes');
    }
};
