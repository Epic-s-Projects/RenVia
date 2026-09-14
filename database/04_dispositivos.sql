-- ============================================================
-- RenVia - 04_dispositivos.sql
-- ESP32 físicos e dispositivos simulados.
-- ============================================================

CREATE TABLE dispositivos (
    -- Identificador interno único do dispositivo.
    id BIGSERIAL NOT NULL,

    -- Organização proprietária do dispositivo.
    organizacao_id BIGINT NOT NULL,

    -- Código visível, por exemplo ESP32-001.
    codigo VARCHAR(32) NOT NULL,

    -- Origem do dispositivo: hardware real ou simulador.
    tipo VARCHAR(16) NOT NULL,

    -- Hash do token usado para autenticar o dispositivo na API.
    -- É obrigatório para que real e simulado usem o mesmo modelo de autenticação.
    token_hash VARCHAR(255) NOT NULL,

    -- Versão do firmware/software do dispositivo.
    firmware VARCHAR(32) NOT NULL,

    -- Último RSSI recebido. RSSI é sinal de wifi, com isso vamos captar a intensidade do sinal wifi do esp32
    -- NULL somente antes da primeira telemetria/comunicação válida.
    rssi SMALLINT NULL,

    -- Momento da última comunicação válida.
    -- NULL somente enquanto o dispositivo nunca tiver se comunicado.
    ultimo_contato_em TIMESTAMPTZ NULL,

    -- Permite desativar o dispositivo sem apagar o histórico.
    ativo BOOLEAN NOT NULL DEFAULT TRUE,

    -- Data/hora de criação do cadastro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; mantida pelo Laravel/Eloquent.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: identifica unicamente cada dispositivo.
    CONSTRAINT pk_dispositivos PRIMARY KEY (id),

    -- FOREIGN KEY: organização precisa existir.
    CONSTRAINT fk_dispositivos_organizacao
        FOREIGN KEY (organizacao_id)
        REFERENCES organizacoes(id)
        ON DELETE RESTRICT,

    -- UNIQUE COMPOSTA: código único apenas dentro da organização.
    CONSTRAINT uq_dispositivos_org_codigo
        UNIQUE (organizacao_id, codigo),

    -- CHECK: aceita somente dispositivo real ou simulado.
    CONSTRAINT chk_dispositivos_tipo
        CHECK (tipo IN ('real','simulado'))
);

-- INDEX:
-- acelera a busca por dispositivos sem comunicação recente.
CREATE INDEX idx_dispositivos_ultimo_contato
    ON dispositivos (ultimo_contato_em);

-- INDEX:
-- acelera filtros e joins de dispositivos por organização.
CREATE INDEX idx_dispositivos_organizacao
    ON dispositivos (organizacao_id);
