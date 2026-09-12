-- RenVia - Tabela: organizacoes
CREATE TABLE organizacoes (
    id BIGSERIAL NOT NULL,
    nome VARCHAR(150) NOT NULL,
    nome_fantasia VARCHAR(150) NULL,
    documento VARCHAR(30) NULL,
    tipo VARCHAR(30) NOT NULL,
    email VARCHAR(160) NULL,
    telefone VARCHAR(30) NULL,
    cidade VARCHAR(100) NULL,
    estado VARCHAR(2) NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_organizacoes PRIMARY KEY (id),
    CONSTRAINT uq_organizacoes_documento UNIQUE (documento),
    CONSTRAINT chk_organizacoes_tipo
        CHECK (tipo IN ('universidade','empresa','escola','orgao_publico','outro'))
);
