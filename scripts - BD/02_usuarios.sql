-- RenVia - Tabela: usuarios
CREATE TABLE usuarios (
    id BIGSERIAL NOT NULL,
    organizacao_id BIGINT NULL,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL,
    password VARCHAR(255) NOT NULL,
    papel VARCHAR(16) NOT NULL,
    tag_rfid_uid VARCHAR(32) NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT pk_usuarios PRIMARY KEY (id),
    CONSTRAINT fk_usuarios_organizacao
        FOREIGN KEY (organizacao_id) REFERENCES organizacoes(id) ON DELETE RESTRICT,
    CONSTRAINT uq_usuarios_email UNIQUE (email),
    CONSTRAINT chk_usuarios_papel
        CHECK (papel IN ('superadmin','admin','operador')),
    CONSTRAINT chk_usuarios_papel_organizacao
        CHECK (
            (papel = 'superadmin' AND organizacao_id IS NULL)
            OR (papel IN ('admin','operador') AND organizacao_id IS NOT NULL)
        ),
    CONSTRAINT chk_usuarios_superadmin_sem_rfid
        CHECK (papel <> 'superadmin' OR tag_rfid_uid IS NULL)
);

CREATE UNIQUE INDEX uq_usuarios_org_rfid
    ON usuarios (organizacao_id, tag_rfid_uid)
    WHERE tag_rfid_uid IS NOT NULL;

CREATE INDEX idx_usuarios_organizacao
    ON usuarios (organizacao_id);
