-- ============================================================
-- RenVia - 02_usuarios.sql
-- Usuários da plataforma: superadmin, admin e operador.
-- ============================================================

CREATE TABLE usuarios (
    -- Identificador interno único do usuário.
    id BIGSERIAL NOT NULL,

    -- Organização à qual o usuário pertence.
    -- É o único NULL estrutural desta parte do cadastro:
    -- superadmin é global e, por definição, não pertence a um tenant.
    organizacao_id BIGINT NULL,

    -- Nome do usuário. Mantém o padrão de nomenclatura do Laravel.
    name VARCHAR(120) NOT NULL,

    -- E-mail usado no login. É único em toda a plataforma.
    email VARCHAR(160) NOT NULL,

    -- Hash da senha gerenciado pelo Laravel; nunca armazena senha em texto puro.
    password VARCHAR(255) NOT NULL,

    -- Papel de autorização do usuário.
    papel VARCHAR(16) NOT NULL,

    -- UID da tag RFID usada futuramente para identificar operadores em coletas.
    -- Pode ser NULL porque RFID não é obrigatório para todo usuário.
    -- exemplo: A3F91C02
    tag_rfid_uid VARCHAR(32) NULL,

    -- Permite bloquear o acesso sem apagar o usuário e seu histórico.
    ativo BOOLEAN NOT NULL DEFAULT TRUE,

    -- Data/hora de criação do cadastro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; mantida pelo Laravel/Eloquent.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: identifica unicamente cada usuário.
    CONSTRAINT pk_usuarios
        PRIMARY KEY (id),

    -- FOREIGN KEY: organização precisa existir.
    -- RESTRICT impede apagar uma organização que ainda possui usuários.
    CONSTRAINT fk_usuarios_organizacao
        FOREIGN KEY (organizacao_id)
        REFERENCES organizacoes(id)
        ON DELETE RESTRICT,

    -- UNIQUE: o mesmo e-mail não pode ser usado por duas contas.
    CONSTRAINT uq_usuarios_email
        UNIQUE (email),

    -- CHECK: aceita somente os três papéis definidos no RenVia.
    CONSTRAINT chk_usuarios_papel
        CHECK (papel IN ('superadmin','admin','operador')),

    -- CHECK central do multi-tenancy:
    -- superadmin => sem organização;
    -- admin/operador => organização obrigatória.
    CONSTRAINT chk_usuarios_papel_organizacao
        CHECK (
            (papel = 'superadmin' AND organizacao_id IS NULL)
            OR (papel IN ('admin','operador') AND organizacao_id IS NOT NULL)
        ),

    -- CHECK: superadmin administra a plataforma e não participa de coleta por RFID.
    CONSTRAINT chk_usuarios_superadmin_sem_rfid
        CHECK (papel <> 'superadmin' OR tag_rfid_uid IS NULL)
);

-- UNIQUE INDEX PARCIAL:
-- entre usuários que possuem RFID, o UID não pode se repetir
-- dentro da mesma organização. Linhas sem RFID ficam fora do índice.
CREATE UNIQUE INDEX uq_usuarios_org_rfid
    ON usuarios (organizacao_id, tag_rfid_uid)
    WHERE tag_rfid_uid IS NOT NULL;

-- INDEX:
-- acelera filtros e joins de usuários pertencentes a uma organização.
CREATE INDEX idx_usuarios_organizacao
    ON usuarios (organizacao_id);
