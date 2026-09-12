-- ============================================================
-- RenVia - 09_coletas.sql
-- Registros de esvaziamento/coleta das lixeiras.
-- ============================================================

CREATE TABLE coletas (
    -- Identificador interno único da coleta.
    id BIGSERIAL NOT NULL,

    -- Lixeira que foi coletada.
    lixeira_id BIGINT NOT NULL,

    -- Usuário associado à coleta.
    -- NULL apenas quando a origem for "inferida", pois não há operador conhecido.
    usuario_id BIGINT NULL,

    -- Evento que originou a coleta.
    -- NULL em coleta manual ou inferida sem evento correspondente.
    evento_id BIGINT NULL,

    -- UID lido no momento da coleta.
    -- NULL quando a origem não for RFID.
    tag_rfid_uid VARCHAR(32) NULL,

    -- Momento em que a coleta ocorreu.
    ocorrida_em TIMESTAMPTZ NOT NULL,

    -- Forma pela qual a coleta foi registrada.
    origem VARCHAR(16) NOT NULL,

    -- Ocupação imediatamente antes do esvaziamento.
    -- É obrigatória para manter um snapshot operacional do ciclo.
    ocupacao_antes SMALLINT NOT NULL,

    -- Peso antes da coleta.
    -- NULL enquanto o módulo de peso ainda não estiver disponível.
    peso_antes_kg NUMERIC(6,3) NULL,

    -- Data/hora de criação do registro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; mantida pelo Laravel/Eloquent.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: identifica unicamente cada coleta.
    CONSTRAINT pk_coletas PRIMARY KEY (id),

    -- FOREIGN KEY: lixeira precisa existir.
    CONSTRAINT fk_coletas_lixeira
        FOREIGN KEY (lixeira_id)
        REFERENCES lixeiras(id)
        ON DELETE RESTRICT,

    -- FOREIGN KEY: usuário, quando informado, precisa existir.
    -- RESTRICT preserva a autoria histórica.
    CONSTRAINT fk_coletas_usuario
        FOREIGN KEY (usuario_id)
        REFERENCES usuarios(id)
        ON DELETE RESTRICT,

    -- FOREIGN KEY: evento, quando informado, precisa existir.
    CONSTRAINT fk_coletas_evento
        FOREIGN KEY (evento_id)
        REFERENCES eventos(id)
        ON DELETE RESTRICT,

    -- UNIQUE: um mesmo evento pode originar no máximo uma coleta.
    -- PostgreSQL permite vários NULLs, portanto coletas sem evento continuam válidas.
    CONSTRAINT uq_coletas_evento
        UNIQUE (evento_id),

    -- CHECK: restringe as origens permitidas.
    CONSTRAINT chk_coletas_origem
        CHECK (origem IN ('rfid','manual','inferida')),

    -- CHECK: snapshot de ocupação deve ficar entre 0% e 100%.
    CONSTRAINT chk_coletas_ocupacao
        CHECK (ocupacao_antes BETWEEN 0 AND 100),

    -- CHECK: peso, quando disponível, não pode ser negativo.
    CONSTRAINT chk_coletas_peso
        CHECK (peso_antes_kg IS NULL OR peso_antes_kg >= 0),

    -- CHECK: coleta RFID obrigatoriamente registra UID e evento.
    CONSTRAINT chk_coletas_rfid_dados
        CHECK (
            origem <> 'rfid'
            OR (tag_rfid_uid IS NOT NULL AND evento_id IS NOT NULL)
        ),

    -- CHECK: coleta inferida não possui operador humano.
    CONSTRAINT chk_coletas_inferida_sem_usuario
        CHECK (origem <> 'inferida' OR usuario_id IS NULL),

    -- CHECK: coleta manual precisa possuir usuário responsável.
    CONSTRAINT chk_coletas_manual_com_usuario
        CHECK (origem <> 'manual' OR usuario_id IS NOT NULL)
);

-- INDEX COMPOSTO:
-- acelera o histórico de coletas de uma lixeira por data.
CREATE INDEX idx_coletas_lixeira_ocorrida
    ON coletas (lixeira_id, ocorrida_em DESC);

-- INDEX:
-- acelera consultas de coletas associadas a determinado usuário.
CREATE INDEX idx_coletas_usuario
    ON coletas (usuario_id);
