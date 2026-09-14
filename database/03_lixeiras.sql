-- ============================================================
-- RenVia - 03_lixeiras.sql
-- Pontos físicos de descarte monitorados.
-- ============================================================

CREATE TABLE lixeiras (
    -- Identificador interno único da lixeira.
    id BIGSERIAL NOT NULL,

    -- Tenant proprietário da lixeira.
    organizacao_id BIGINT NOT NULL,

    -- Código visível da lixeira, por exemplo REN-001.
    codigo VARCHAR(32) NOT NULL,

    -- Nome/descrição do ponto, por exemplo "Bloco A - corredor principal".
    descricao VARCHAR(120) NOT NULL,

    -- Coordenadas do ponto. São obrigatórias nesta modelagem porque
    -- localização faz parte do cadastro do ponto monitorado.
    latitude NUMERIC(9,6) NOT NULL,
    longitude NUMERIC(9,6) NOT NULL,

    -- Distância útil entre a face do sensor e o fundo, em milímetros.
    altura_util_mm INTEGER NOT NULL,

    -- Faixa próxima ao sensor que deve ser desconsiderada na calibração.
    zona_morta_mm INTEGER NOT NULL DEFAULT 20,

    -- Capacidade útil do recipiente em litros.
    volume_util_l NUMERIC(6,2) NOT NULL,

    -- Percentual que faz o estado entrar em ATENÇÃO.
    limiar_atencao SMALLINT NOT NULL DEFAULT 70,

    -- Percentual que faz o estado entrar em CRÍTICO.
    limiar_critico SMALLINT NOT NULL DEFAULT 90,

    -- Margem usada para sair de ATENÇÃO/CRÍTICO sem oscilar perto do limite.
    -- por exemplo, Imagine que a lixeira chegou a 70% e entrou em ATENÇÃO. O HC-SR04 pode oscilar um pouco:
    -- 69%; 71%; 70%; 68%; 71%
    -- Sem histerese, o sistema poderia ficar: NORMAL, ATENÇÃO, ATENÇÃO, NORMAL, ATENÇÃO
    -- Isso geraria alertas instáveis. Com histerese, depois de entrar em ATENÇÃO aos 70%, ela só volta para NORMAL quando cair abaixo de 65%.
    -- Da mesma maneira, depois de entrar em CRÍTICO aos 90%, só volta para ATENÇÃO abaixo de 85%.
    histerese_pct SMALLINT NOT NULL DEFAULT 5,

    -- Intervalo esperado entre envios de telemetria, em segundos.
    intervalo_envio_s INTEGER NOT NULL DEFAULT 900,

    -- Permite retirar uma lixeira de operação sem apagar seu histórico.
    ativo BOOLEAN NOT NULL DEFAULT TRUE,

    -- Data/hora de criação do cadastro.
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Data/hora da última alteração; mantida pelo Laravel/Eloquent.
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PRIMARY KEY: identifica unicamente cada lixeira.
    CONSTRAINT pk_lixeiras PRIMARY KEY (id),

    -- FOREIGN KEY: a organização precisa existir.
    -- RESTRICT preserva o histórico caso a organização tenha lixeiras.
    CONSTRAINT fk_lixeiras_organizacao
        FOREIGN KEY (organizacao_id)
        REFERENCES organizacoes(id)
        ON DELETE RESTRICT,

    -- UNIQUE COMPOSTA: o código só precisa ser único dentro do tenant.
    CONSTRAINT uq_lixeiras_org_codigo
        UNIQUE (organizacao_id, codigo),

    -- CHECK: altura útil precisa ser positiva.
    CONSTRAINT chk_lixeiras_altura
        CHECK (altura_util_mm > 0),

    -- CHECK: zona morta não pode ser negativa nem ocupar toda a altura útil.
    CONSTRAINT chk_lixeiras_zona_morta
        CHECK (zona_morta_mm >= 0 AND zona_morta_mm < altura_util_mm),

    -- CHECK: capacidade útil precisa ser positiva.
    CONSTRAINT chk_lixeiras_volume
        CHECK (volume_util_l > 0),

    -- CHECK: limiar de atenção deve estar entre 0% e 100%.
    CONSTRAINT chk_lixeiras_limiar_atencao
        CHECK (limiar_atencao BETWEEN 0 AND 100),

    -- CHECK: limiar crítico deve estar entre 0% e 100%.
    CONSTRAINT chk_lixeiras_limiar_critico
        CHECK (limiar_critico BETWEEN 0 AND 100),

    -- CHECK: atenção obrigatoriamente ocorre antes de crítico.
    CONSTRAINT chk_lixeiras_ordem_limiares
        CHECK (limiar_atencao < limiar_critico),

    -- CHECK: limita a histerese a uma faixa razoável de configuração.
    CONSTRAINT chk_lixeiras_histerese
        CHECK (histerese_pct BETWEEN 0 AND 20),

    -- CHECK: retorno de ATENÇÃO não pode resultar em percentual negativo.
    CONSTRAINT chk_lixeiras_histerese_atencao
        CHECK (limiar_atencao - histerese_pct >= 0),

    -- CHECK: retorno de CRÍTICO deve continuar acima do limiar de ATENÇÃO.
    CONSTRAINT chk_lixeiras_histerese_critico
        CHECK (limiar_critico - histerese_pct > limiar_atencao),

    -- CHECK: intervalo entre envios precisa ser positivo.
    CONSTRAINT chk_lixeiras_intervalo
        CHECK (intervalo_envio_s > 0),

    -- CHECKs geográficos básicos.
    CONSTRAINT chk_lixeiras_latitude
        CHECK (latitude BETWEEN -90 AND 90),
    CONSTRAINT chk_lixeiras_longitude
        CHECK (longitude BETWEEN -180 AND 180)
);

-- INDEX:
-- acelera a listagem das lixeiras ativas/inativas de cada organização.
CREATE INDEX idx_lixeiras_organizacao_ativo
    ON lixeiras (organizacao_id, ativo);
