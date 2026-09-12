-- RenVia - Tabela: dispositivos
CREATE TABLE dispositivos (
    id BIGSERIAL NOT NULL,
    organizacao_id BIGINT NOT NULL,
    codigo VARCHAR(32) NOT NULL,
    tipo VARCHAR(16) NOT NULL,
    token_hash VARCHAR(255) NULL,
    firmware VARCHAR(32) NULL,
    rssi SMALLINT NULL,
    ultimo_contato_em TIMESTAMPTZ NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_dispositivos PRIMARY KEY (id),
    CONSTRAINT fk_dispositivos_organizacao
        FOREIGN KEY (organizacao_id) REFERENCES organizacoes(id) ON DELETE RESTRICT,
    CONSTRAINT uq_dispositivos_org_codigo UNIQUE (organizacao_id, codigo),
    CONSTRAINT chk_dispositivos_tipo CHECK (tipo IN ('real','simulado'))
);

CREATE INDEX idx_dispositivos_ultimo_contato
    ON dispositivos (ultimo_contato_em);

CREATE INDEX idx_dispositivos_organizacao
    ON dispositivos (organizacao_id);
