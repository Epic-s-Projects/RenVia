-- RenVia - Tabela: lixeiras
CREATE TABLE lixeiras (
    id BIGSERIAL NOT NULL,
    organizacao_id BIGINT NOT NULL,
    codigo VARCHAR(32) NOT NULL,
    descricao VARCHAR(120) NULL,
    latitude NUMERIC(9,6) NULL,
    longitude NUMERIC(9,6) NULL,
    altura_util_mm INTEGER NOT NULL,
    zona_morta_mm INTEGER NOT NULL DEFAULT 20,
    volume_util_l NUMERIC(6,2) NULL,
    limiar_atencao SMALLINT NOT NULL DEFAULT 70,
    limiar_critico SMALLINT NOT NULL DEFAULT 90,
    histerese_pct SMALLINT NOT NULL DEFAULT 5,
    intervalo_envio_s INTEGER NOT NULL DEFAULT 900,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_lixeiras PRIMARY KEY (id),
    CONSTRAINT fk_lixeiras_organizacao
        FOREIGN KEY (organizacao_id) REFERENCES organizacoes(id) ON DELETE RESTRICT,
    CONSTRAINT uq_lixeiras_org_codigo UNIQUE (organizacao_id, codigo),
    CONSTRAINT chk_lixeiras_altura CHECK (altura_util_mm > 0),
    CONSTRAINT chk_lixeiras_zona_morta
        CHECK (zona_morta_mm >= 0 AND zona_morta_mm < altura_util_mm),
    CONSTRAINT chk_lixeiras_volume
        CHECK (volume_util_l IS NULL OR volume_util_l > 0),
    CONSTRAINT chk_lixeiras_limiar_atencao CHECK (limiar_atencao BETWEEN 0 AND 100),
    CONSTRAINT chk_lixeiras_limiar_critico CHECK (limiar_critico BETWEEN 0 AND 100),
    CONSTRAINT chk_lixeiras_ordem_limiares CHECK (limiar_atencao < limiar_critico),
    CONSTRAINT chk_lixeiras_histerese CHECK (histerese_pct BETWEEN 0 AND 20),
    CONSTRAINT chk_lixeiras_histerese_atencao
        CHECK (limiar_atencao - histerese_pct >= 0),
    CONSTRAINT chk_lixeiras_histerese_critico
        CHECK (limiar_critico - histerese_pct > limiar_atencao),
    CONSTRAINT chk_lixeiras_intervalo CHECK (intervalo_envio_s > 0)
);

CREATE INDEX idx_lixeiras_organizacao_ativo
    ON lixeiras (organizacao_id, ativo);
