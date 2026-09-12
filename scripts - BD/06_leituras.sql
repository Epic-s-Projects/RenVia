-- RenVia - Tabela: leituras
CREATE TABLE leituras (
    id BIGSERIAL NOT NULL,
    instalacao_id BIGINT NOT NULL,
    medido_em TIMESTAMPTZ NOT NULL,
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    boot_count INTEGER NOT NULL,
    sequencia INTEGER NOT NULL,
    distancia_mm INTEGER NULL,
    distancia_desvio_mm SMALLINT NULL,
    leituras_rejeitadas SMALLINT NULL,
    peso_raw INTEGER NULL,
    temperatura_c NUMERIC(4,1) NULL,
    rssi SMALLINT NULL,
    ocupacao_pct SMALLINT NULL,
    peso_kg NUMERIC(6,3) NULL,

    CONSTRAINT pk_leituras PRIMARY KEY (id),
    CONSTRAINT fk_leituras_instalacao
        FOREIGN KEY (instalacao_id) REFERENCES instalacoes(id) ON DELETE RESTRICT,
    CONSTRAINT uq_leituras_idempotencia
        UNIQUE (instalacao_id, boot_count, sequencia),
    CONSTRAINT chk_leituras_boot_count CHECK (boot_count > 0),
    CONSTRAINT chk_leituras_sequencia CHECK (sequencia >= 0),
    CONSTRAINT chk_leituras_distancia
        CHECK (distancia_mm IS NULL OR distancia_mm >= 0),
    CONSTRAINT chk_leituras_desvio
        CHECK (distancia_desvio_mm IS NULL OR distancia_desvio_mm >= 0),
    CONSTRAINT chk_leituras_rejeitadas
        CHECK (leituras_rejeitadas IS NULL OR leituras_rejeitadas >= 0),
    CONSTRAINT chk_leituras_ocupacao
        CHECK (ocupacao_pct IS NULL OR ocupacao_pct BETWEEN 0 AND 100),
    CONSTRAINT chk_leituras_peso
        CHECK (peso_kg IS NULL OR peso_kg >= 0)
);

CREATE INDEX idx_leituras_instalacao_medido
    ON leituras (instalacao_id, medido_em DESC);
