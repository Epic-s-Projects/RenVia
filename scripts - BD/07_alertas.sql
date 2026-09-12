-- RenVia - Tabela: alertas
CREATE TABLE alertas (
    id BIGSERIAL NOT NULL,
    lixeira_id BIGINT NOT NULL,
    leitura_abertura_id BIGINT NULL,
    tipo VARCHAR(24) NOT NULL,
    severidade VARCHAR(12) NOT NULL,
    aberto_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reconhecido_em TIMESTAMPTZ NULL,
    resolvido_em TIMESTAMPTZ NULL,
    valor_disparo NUMERIC(8,2) NULL,
    motivo_resolucao VARCHAR(24) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_alertas PRIMARY KEY (id),
    CONSTRAINT fk_alertas_lixeira
        FOREIGN KEY (lixeira_id) REFERENCES lixeiras(id) ON DELETE RESTRICT,
    CONSTRAINT fk_alertas_leitura
        FOREIGN KEY (leitura_abertura_id) REFERENCES leituras(id) ON DELETE RESTRICT,
    CONSTRAINT chk_alertas_tipo
        CHECK (tipo IN ('nivel_atencao','nivel_critico',
                        'temperatura_anomala','dispositivo_silencioso')),
    CONSTRAINT chk_alertas_severidade
        CHECK (severidade IN ('atencao','critico')),
    CONSTRAINT chk_alertas_motivo
        CHECK (motivo_resolucao IS NULL
               OR motivo_resolucao IN ('histerese','coleta','manual')),
    CONSTRAINT chk_alertas_reconhecido
        CHECK (reconhecido_em IS NULL OR reconhecido_em >= aberto_em),
    CONSTRAINT chk_alertas_resolvido
        CHECK (resolvido_em IS NULL OR resolvido_em >= aberto_em),
    CONSTRAINT chk_alertas_ordem_ciclo
        CHECK (reconhecido_em IS NULL OR resolvido_em IS NULL
               OR resolvido_em >= reconhecido_em),
    CONSTRAINT chk_alertas_motivo_coerente
        CHECK (
            (resolvido_em IS NULL AND motivo_resolucao IS NULL)
            OR (resolvido_em IS NOT NULL AND motivo_resolucao IS NOT NULL)
        )
);

CREATE UNIQUE INDEX uq_alertas_aberto
    ON alertas (lixeira_id, tipo)
    WHERE resolvido_em IS NULL;

CREATE INDEX idx_alertas_lixeira_aberto
    ON alertas (lixeira_id, aberto_em DESC);

CREATE INDEX idx_alertas_abertos
    ON alertas (aberto_em DESC)
    WHERE resolvido_em IS NULL;
