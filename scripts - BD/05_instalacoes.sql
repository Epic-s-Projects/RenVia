-- ============================================================
-- RenVia - 05_instalacoes.sql
-- Histórico do vínculo entre dispositivo e lixeira.
-- ============================================================

CREATE TABLE instalacoes (
    -- Identificador interno único da instalação.
    id BIGSERIAL NOT NULL,

    -- Dispositivo instalado.
    dispositivo_id BIGINT NOT NULL,

    -- Lixeira que recebeu o dispositivo.
    lixeira_id BIGINT NOT NULL,

    -- Início do vínculo.
    iniciada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Fim do vínculo.
    -- NULL tem significado de negócio: instalação ainda está ativa.
    encerrada_em TIMESTAMPTZ NULL,

    -- Offset de calibração do HX711.
    -- NULL enquanto o módulo de peso ainda não estiver instalado/calibrado.
    peso_offset INTEGER NULL,

    -- Fator de escala da calibração do HX711.
    -- NULL enquanto o módulo de peso ainda não estiver instalado/calibrado.
    peso_escala NUMERIC(12,4) NULL,

    -- Observação da instalação. String vazia representa ausência de observação,
    -- evitando NULL em um campo puramente textual.
    observacao TEXT NOT NULL DEFAULT '',

    -- Data/hora de criação do registro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; mantida pelo Laravel/Eloquent.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: identifica unicamente cada instalação.
    CONSTRAINT pk_instalacoes PRIMARY KEY (id),

    -- FOREIGN KEY: dispositivo precisa existir.
    -- RESTRICT impede apagar hardware que já possui histórico.
    CONSTRAINT fk_instalacoes_dispositivo
        FOREIGN KEY (dispositivo_id)
        REFERENCES dispositivos(id)
        ON DELETE RESTRICT,

    -- FOREIGN KEY: lixeira precisa existir.
    CONSTRAINT fk_instalacoes_lixeira
        FOREIGN KEY (lixeira_id)
        REFERENCES lixeiras(id)
        ON DELETE RESTRICT,

    -- CHECK: quando encerrada, a instalação precisa terminar depois de começar.
    CONSTRAINT chk_instalacoes_periodo
        CHECK (encerrada_em IS NULL OR encerrada_em > iniciada_em),

    -- CHECK: fator de escala não pode ser zero, pois inviabiliza a calibração.
    CONSTRAINT chk_instalacoes_escala
        CHECK (peso_escala IS NULL OR peso_escala <> 0)
);

-- UNIQUE INDEX PARCIAL:
-- considera somente instalações sem data de encerramento.
-- Assim uma lixeira pode ter várias instalações históricas,
-- mas apenas UMA instalação ativa.
CREATE UNIQUE INDEX uq_instalacoes_lixeira_ativa
    ON instalacoes (lixeira_id)
    WHERE encerrada_em IS NULL;

-- UNIQUE INDEX PARCIAL:
-- impede o mesmo dispositivo de estar ativo em duas lixeiras ao mesmo tempo.
CREATE UNIQUE INDEX uq_instalacoes_dispositivo_ativo
    ON instalacoes (dispositivo_id)
    WHERE encerrada_em IS NULL;
