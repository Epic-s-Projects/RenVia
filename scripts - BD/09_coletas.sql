-- RenVia - Tabela: coletas
CREATE TABLE coletas (
    id BIGSERIAL NOT NULL,
    lixeira_id BIGINT NOT NULL,
    usuario_id BIGINT NULL,
    evento_id BIGINT NULL,
    tag_rfid_uid VARCHAR(32) NULL,
    ocorrida_em TIMESTAMPTZ NOT NULL,
    origem VARCHAR(16) NOT NULL,
    ocupacao_antes SMALLINT NULL,
    peso_antes_kg NUMERIC(6,3) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_coletas PRIMARY KEY (id),
    CONSTRAINT fk_coletas_lixeira
        FOREIGN KEY (lixeira_id) REFERENCES lixeiras(id) ON DELETE RESTRICT,
    CONSTRAINT fk_coletas_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE RESTRICT,
    CONSTRAINT fk_coletas_evento
        FOREIGN KEY (evento_id) REFERENCES eventos(id) ON DELETE RESTRICT,
    CONSTRAINT uq_coletas_evento UNIQUE (evento_id),
    CONSTRAINT chk_coletas_origem CHECK (origem IN ('rfid','manual','inferida')),
    CONSTRAINT chk_coletas_ocupacao
        CHECK (ocupacao_antes IS NULL OR ocupacao_antes BETWEEN 0 AND 100),
    CONSTRAINT chk_coletas_peso
        CHECK (peso_antes_kg IS NULL OR peso_antes_kg >= 0),
    CONSTRAINT chk_coletas_rfid_exige_uid
        CHECK (origem <> 'rfid' OR tag_rfid_uid IS NOT NULL)
);

CREATE INDEX idx_coletas_lixeira_ocorrida
    ON coletas (lixeira_id, ocorrida_em DESC);

CREATE INDEX idx_coletas_usuario
    ON coletas (usuario_id);
