-- ============================================================
-- RenVia - 06_leituras.sql
-- Telemetria periódica recebida dos dispositivos.
-- Não possui created_at/updated_at porque a leitura é imutável.
-- ============================================================

CREATE TABLE leituras (
    -- Identificador interno único da leitura.
    id BIGSERIAL NOT NULL,

    -- Instalação que produziu a leitura.
    instalacao_id BIGINT NOT NULL,

    -- Momento em que o dispositivo realizou a medição.
    medido_em TIMESTAMPTZ NOT NULL,

    -- Momento em que a API recebeu a leitura.
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Contador persistente de inicializações do ESP32. 
    -- isso ajuda a identificar em qual inicializacao do esp32 a leitura foi produzida
    boot_count INTEGER NOT NULL,

    -- Número sequencial da leitura dentro do boot atual.
    sequencia INTEGER NOT NULL,

    -- Distância bruta do HC-SR04 em milímetros.
    -- É obrigatória no MVP porque ocupação é a telemetria principal.
    distancia_mm INTEGER NOT NULL,

    -- Medida de dispersão/variação das amostras de distância.
    -- NULL quando o firmware ainda não calcular esse diagnóstico.
    distancia_desvio_mm SMALLINT NULL,

    -- Quantidade de amostras de distância descartadas no ciclo.
    -- Valor padrão zero evita NULL quando nenhuma amostra foi rejeitada.
    leituras_rejeitadas SMALLINT NOT NULL DEFAULT 0,

    -- Valor bruto do HX711.
    -- NULL até o sensor de peso fazer parte da instalação.
    peso_raw INTEGER NULL,

    -- Temperatura medida pelo DS18B20.
    -- NULL até o sensor de temperatura fazer parte da instalação.
    temperatura_c NUMERIC(4,1) NULL,

    -- Intensidade do sinal Wi-Fi informada na leitura.
    -- É obrigatória na telemetria para acompanhar qualidade da conexão.
    rssi SMALLINT NOT NULL,

    -- Ocupação calculada pelo Laravel a partir da distância e calibração.
    -- É obrigatória para leituras válidas aceitas no histórico.
    ocupacao_pct SMALLINT NOT NULL,

    -- Peso calibrado em quilogramas.
    -- NULL até o módulo de peso estar disponível/calibrado.
    peso_kg NUMERIC(6,3) NULL,

    -- PRIMARY KEY: identifica unicamente cada leitura.
    CONSTRAINT pk_leituras PRIMARY KEY (id),

    -- FOREIGN KEY: a instalação precisa existir.
    -- RESTRICT impede apagar a instalação que originou telemetria.
    CONSTRAINT fk_leituras_instalacao
        FOREIGN KEY (instalacao_id)
        REFERENCES instalacoes(id)
        ON DELETE RESTRICT,

    -- UNIQUE COMPOSTA / IDEMPOTÊNCIA:
    -- a mesma leitura de uma instalação, boot e sequência só pode existir uma vez.
    CONSTRAINT uq_leituras_idempotencia
        UNIQUE (instalacao_id, boot_count, sequencia),

    -- CHECK: boot_count começa em 1 e precisa ser positivo.
    CONSTRAINT chk_leituras_boot_count
        CHECK (boot_count > 0),

    -- CHECK: sequência começa em zero e não pode ser negativa.
    CONSTRAINT chk_leituras_sequencia
        CHECK (sequencia >= 0),

    -- CHECK: distância física não pode ser negativa.
    CONSTRAINT chk_leituras_distancia
        CHECK (distancia_mm >= 0),

    -- CHECK: desvio, quando calculado, não pode ser negativo.
    CONSTRAINT chk_leituras_desvio
        CHECK (distancia_desvio_mm IS NULL OR distancia_desvio_mm >= 0),

    -- CHECK: quantidade rejeitada não pode ser negativa.
    CONSTRAINT chk_leituras_rejeitadas
        CHECK (leituras_rejeitadas >= 0),

    -- CHECK: ocupação derivada deve permanecer entre 0% e 100%.
    CONSTRAINT chk_leituras_ocupacao
        CHECK (ocupacao_pct BETWEEN 0 AND 100),

    -- CHECK: peso calibrado, quando disponível, não pode ser negativo.
    CONSTRAINT chk_leituras_peso
        CHECK (peso_kg IS NULL OR peso_kg >= 0)
);

-- INDEX COMPOSTO:
-- acelera o histórico de uma instalação e consultas ordenadas pelas
-- medições mais recentes.
CREATE INDEX idx_leituras_instalacao_medido
    ON leituras (instalacao_id, medido_em DESC);

-- IMPORTANTE PARA A API:
-- se a mesma chave (instalacao_id, boot_count, sequencia) chegar novamente,
-- o Laravel deve usar ON CONFLICT DO NOTHING (ou equivalente).
-- Isso preserva o primeiro recebido_em e mantém a leitura imutável.
