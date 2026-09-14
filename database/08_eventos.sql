-- ============================================================
-- RenVia - 08_eventos.sql
-- Eventos pontuais do dispositivo, separados da telemetria periódica.
-- Não possui created_at/updated_at porque o evento é imutável.
-- ============================================================

CREATE TABLE eventos (
    -- Identificador interno único do evento.
    id BIGSERIAL NOT NULL,

    -- Instalação que originou o evento.
    instalacao_id BIGINT NOT NULL,

    -- Categoria do evento.
    tipo VARCHAR(24) NOT NULL,

    -- Momento em que o evento ocorreu no dispositivo.
    ocorrido_em TIMESTAMPTZ NOT NULL,

    -- Momento em que a API recebeu o evento.
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Dados adicionais específicos do tipo do evento.
    -- por exemplo, um payload de erro de sensor e um payload de boot_count possuem payloads diferentes
    -- com isso, se torna necessario q isso fique armazenado num JSON ao invés de criar uma coluna pra cada tipo de erro
    -- Usa objeto JSON vazio como padrão, evitando NULL.
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- PRIMARY KEY: identifica unicamente cada evento.
    CONSTRAINT pk_eventos PRIMARY KEY (id),

    -- FOREIGN KEY: instalação precisa existir.
    CONSTRAINT fk_eventos_instalacao
        FOREIGN KEY (instalacao_id)
        REFERENCES instalacoes(id)
        ON DELETE RESTRICT,

    -- CHECK: restringe os tipos de evento conhecidos nesta versão.
    CONSTRAINT chk_eventos_tipo
        CHECK (tipo IN ('boot','rfid_lido','aproximacao_pir',
                        'tampa_aberta','erro_sensor','wifi_reconectado')),

    -- CHECK: quando payload existe, exigimos um objeto JSON.
    CONSTRAINT chk_eventos_payload_objeto
        CHECK (jsonb_typeof(payload) = 'object')
);

-- INDEX COMPOSTO:
-- acelera o histórico de eventos de uma instalação, do mais recente ao antigo.
CREATE INDEX idx_eventos_instalacao_ocorrido
    ON eventos (instalacao_id, ocorrido_em DESC);

-- INDEX COMPOSTO:
-- acelera consultas por tipo de evento e período.
CREATE INDEX idx_eventos_tipo_ocorrido
    ON eventos (tipo, ocorrido_em DESC);
