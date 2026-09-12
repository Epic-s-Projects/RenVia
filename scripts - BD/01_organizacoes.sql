-- ============================================================
-- RenVia - 01_organizacoes.sql
-- Cadastro das instituições que utilizam a plataforma.
-- Esta tabela é a raiz do multi-tenancy.
-- ============================================================

CREATE TABLE organizacoes (
    -- Identificador interno único da organização.
    id BIGSERIAL NOT NULL,

    -- Nome oficial/razão social da instituição.
    nome VARCHAR(150) NOT NULL,

    -- CNPJ armazenado no formato 00.000.000/0000-00.
    -- É obrigatório porque, nesta versão, toda organização cadastrada
    -- deve representar uma instituição formal identificável.
    cnpj CHAR(18) NOT NULL,

    -- Classificação da organização para fins de cadastro.
    tipo VARCHAR(30) NOT NULL,

    -- E-mail institucional ou administrativo principal.
    email VARCHAR(160) NOT NULL,

    -- Telefone principal para contato.
    telefone VARCHAR(30) NOT NULL,

    -- Cidade onde a organização está localizada.
    cidade VARCHAR(100) NOT NULL,

    -- Sigla da unidade federativa, por exemplo: SP.
    estado CHAR(2) NOT NULL,

    -- Indica se a organização pode utilizar o sistema.
    -- A inativação substitui a exclusão física no fluxo normal.
    ativo BOOLEAN NOT NULL DEFAULT TRUE,

    -- Data/hora de criação do cadastro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; o Laravel/Eloquent mantém este campo.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: garante que cada organização tenha um ID único.
    CONSTRAINT pk_organizacoes
        PRIMARY KEY (id),

    -- UNIQUE: impede duas organizações com o mesmo CNPJ.
    CONSTRAINT uq_organizacoes_cnpj
        UNIQUE (cnpj),

    -- CHECK: exige exatamente a máscara 00.000.000/0000-00.
    -- A validação matemática dos dígitos verificadores fica no Laravel.
    CONSTRAINT chk_organizacoes_cnpj_formato
        CHECK (cnpj ~ '^[0-9]{2}\.[0-9]{3}\.[0-9]{3}/[0-9]{4}-[0-9]{2}$'),

    -- CHECK: limita os tipos aceitos pela regra de negócio.
    CONSTRAINT chk_organizacoes_tipo
        CHECK (tipo IN ('universidade','empresa','escola','orgao_publico','outro')),

    -- CHECK: exige duas letras maiúsculas para a UF.
    CONSTRAINT chk_organizacoes_estado
        CHECK (estado ~ '^[A-Z]{2}$')
);
