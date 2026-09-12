-- ============================================================
-- RenVia - 07_alertas.sql
-- Episódios de atenção/crítico e outros alertas operacionais.
-- ============================================================

CREATE TABLE alertas (
    -- Identificador interno único do alerta.
    id BIGSERIAL NOT NULL,

    -- Lixeira relacionada ao alerta.
    lixeira_id BIGINT NOT NULL,

    -- Leitura que abriu o alerta.
    -- NULL apenas para alertas que surgem da ausência de leitura,
    -- como dispositivo_silencioso.
    leitura_abertura_id BIGINT NULL,

    -- Categoria do alerta.
    tipo VARCHAR(24) NOT NULL,

    -- Nível de importância do alerta.
    severidade VARCHAR(12) NOT NULL,

    -- Momento em que o episódio foi aberto.
    aberto_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Momento em que alguém reconheceu o alerta.
    -- NULL significa "ainda não reconhecido".
    reconhecido_em TIMESTAMPTZ NULL,

    -- Momento em que o alerta foi encerrado.
    -- NULL significa "alerta ainda aberto".
    resolvido_em TIMESTAMPTZ NULL,

    -- Valor que provocou o alerta, por exemplo ocupação 92.
    -- NULL para alertas sem valor numérico de disparo, como dispositivo silencioso.
    valor_disparo NUMERIC(8,2) NULL,

    -- Motivo do encerramento.
    -- NULL enquanto o alerta estiver aberto.
    motivo_resolucao VARCHAR(24) NULL,

    -- Data/hora de criação do registro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; mantida pelo Laravel/Eloquent.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: identifica unicamente cada alerta.
    CONSTRAINT pk_alertas PRIMARY KEY (id),

    -- FOREIGN KEY: lixeira precisa existir.
    CONSTRAINT fk_alertas_lixeira
        FOREIGN KEY (lixeira_id)
        REFERENCES lixeiras(id)
        ON DELETE RESTRICT,

    -- FOREIGN KEY: leitura de abertura, quando existente, precisa existir.
    -- RESTRICT mantém a rastreabilidade histórica.
    CONSTRAINT fk_alertas_leitura
        FOREIGN KEY (leitura_abertura_id)
        REFERENCES leituras(id)
        ON DELETE RESTRICT,

    -- CHECK: restringe os tipos previstos nesta versão.
    CONSTRAINT chk_alertas_tipo
        CHECK (tipo IN ('nivel_atencao','nivel_critico',
                        'temperatura_anomala','dispositivo_silencioso')),

    -- CHECK: restringe as severidades.
    CONSTRAINT chk_alertas_severidade
        CHECK (severidade IN ('atencao','critico')),

    -- CHECK: motivo de resolução, quando existir, precisa ser conhecido.
    CONSTRAINT chk_alertas_motivo
        CHECK (motivo_resolucao IS NULL
               OR motivo_resolucao IN ('histerese','coleta','manual')),

    -- CHECK: reconhecimento não pode ocorrer antes da abertura.
    CONSTRAINT chk_alertas_reconhecido
        CHECK (reconhecido_em IS NULL OR reconhecido_em >= aberto_em),

    -- CHECK: resolução não pode ocorrer antes da abertura.
    CONSTRAINT chk_alertas_resolvido
        CHECK (resolvido_em IS NULL OR resolvido_em >= aberto_em),

    -- CHECK: se houver reconhecimento e resolução, a resolução vem depois.
    CONSTRAINT chk_alertas_ordem_ciclo
        CHECK (reconhecido_em IS NULL OR resolvido_em IS NULL
               OR resolvido_em >= reconhecido_em),

    -- CHECK: alerta resolvido exige motivo; alerta aberto não pode ter motivo.
    CONSTRAINT chk_alertas_motivo_coerente
        CHECK (
            (resolvido_em IS NULL AND motivo_resolucao IS NULL)
            OR (resolvido_em IS NOT NULL AND motivo_resolucao IS NOT NULL)
        )
);

-- UNIQUE INDEX PARCIAL:
-- somente alertas ainda abertos entram no índice.
-- Impede dois alertas abertos do mesmo tipo para a mesma lixeira.
CREATE UNIQUE INDEX uq_alertas_aberto
    ON alertas (lixeira_id, tipo)
    WHERE resolvido_em IS NULL;

-- INDEX:
-- acelera histórico de alertas de uma lixeira por data.
CREATE INDEX idx_alertas_lixeira_aberto
    ON alertas (lixeira_id, aberto_em DESC);

-- INDEX PARCIAL:
-- contém apenas alertas não resolvidos e ajuda o painel de alertas ativos.
CREATE INDEX idx_alertas_abertos
    ON alertas (aberto_em DESC)
    WHERE resolvido_em IS NULL;
