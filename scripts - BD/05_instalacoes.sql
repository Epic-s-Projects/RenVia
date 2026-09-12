-- RenVia - Tabela: instalacoes
CREATE TABLE instalacoes (
    id BIGSERIAL NOT NULL,
    dispositivo_id BIGINT NOT NULL,
    lixeira_id BIGINT NOT NULL,
    iniciada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    encerrada_em TIMESTAMPTZ NULL,
    peso_offset INTEGER NULL,
    peso_escala NUMERIC(12,4) NULL,
    observacao TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_instalacoes PRIMARY KEY (id),
    CONSTRAINT fk_instalacoes_dispositivo
        FOREIGN KEY (dispositivo_id) REFERENCES dispositivos(id) ON DELETE RESTRICT,
    CONSTRAINT fk_instalacoes_lixeira
        FOREIGN KEY (lixeira_id) REFERENCES lixeiras(id) ON DELETE RESTRICT,
    CONSTRAINT chk_instalacoes_periodo
        CHECK (encerrada_em IS NULL OR encerrada_em > iniciada_em),
    CONSTRAINT chk_instalacoes_escala
        CHECK (peso_escala IS NULL OR peso_escala <> 0)
);

CREATE UNIQUE INDEX uq_instalacoes_lixeira_ativa
    ON instalacoes (lixeira_id)
    WHERE encerrada_em IS NULL;

CREATE UNIQUE INDEX uq_instalacoes_dispositivo_ativo
    ON instalacoes (dispositivo_id)
    WHERE encerrada_em IS NULL;
