-- RenVia - Tabela: eventos
CREATE TABLE eventos (
    id BIGSERIAL NOT NULL,
    instalacao_id BIGINT NOT NULL,
    tipo VARCHAR(24) NOT NULL,
    ocorrido_em TIMESTAMPTZ NOT NULL,
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload JSONB NULL,

    CONSTRAINT pk_eventos PRIMARY KEY (id),
    CONSTRAINT fk_eventos_instalacao
        FOREIGN KEY (instalacao_id) REFERENCES instalacoes(id) ON DELETE RESTRICT,
    CONSTRAINT chk_eventos_tipo
        CHECK (tipo IN ('boot','rfid_lido','aproximacao_pir',
                        'tampa_aberta','erro_sensor','wifi_reconectado'))
);

CREATE INDEX idx_eventos_instalacao_ocorrido
    ON eventos (instalacao_id, ocorrido_em DESC);

CREATE INDEX idx_eventos_tipo_ocorrido
    ON eventos (tipo, ocorrido_em DESC);
