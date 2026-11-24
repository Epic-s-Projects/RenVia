-- ============================================================
-- RenVia - 10_views.sql
-- Três Views de consulta (só leitura) para a entrega acadêmica.
-- Não alteram tabelas nem dados. Pode ser executado várias vezes
-- (CREATE OR REPLACE). Execute DEPOIS dos scripts 01 a 09.
-- Todas trazem organizacao_id para permitir filtro por organização:
--   SELECT * FROM public.vw_alertas_abertos WHERE organizacao_id = 1;
-- ============================================================


-- ------------------------------------------------------------
-- 1) vw_lixeiras_monitoradas
-- Cada lixeira com o dispositivo da sua INSTALAÇÃO ATIVA
-- (encerrada_em IS NULL). Conceito: JOIN / LEFT JOIN.
-- LEFT JOIN mantém lixeiras sem dispositivo (colunas do dispositivo
-- ficam NULL). Sem duplicação: o índice parcial
-- uq_instalacoes_lixeira_ativa garante no máximo 1 instalação ativa
-- por lixeira. token_hash NÃO é exposto.
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_lixeiras_monitoradas AS
SELECT
    o.id                AS organizacao_id,
    o.nome              AS organizacao,
    l.id                AS lixeira_id,
    l.codigo            AS codigo_lixeira,
    l.descricao         AS descricao_lixeira,
    l.ativo             AS lixeira_ativa,
    d.codigo            AS codigo_dispositivo,
    UPPER(d.tipo)       AS origem_dispositivo,   -- REAL ou SIMULADO
    i.iniciada_em       AS instalado_desde,
    d.ultimo_contato_em AS ultima_comunicacao
FROM lixeiras l
JOIN organizacoes o       ON o.id = l.organizacao_id
LEFT JOIN instalacoes i   ON i.lixeira_id = l.id
                         AND i.encerrada_em IS NULL
LEFT JOIN dispositivos d  ON d.id = i.dispositivo_id;


-- ------------------------------------------------------------
-- 2) vw_alertas_abertos
-- Alertas ainda abertos (resolvido_em IS NULL) com sua lixeira.
-- Conceito: JOIN + WHERE.
-- "Atenção" e "Crítico" são episódios separados (tipos
-- nivel_atencao e nivel_critico): uma lixeira pode ter os dois
-- ao mesmo tempo, em duas linhas.
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_alertas_abertos AS
SELECT
    o.id            AS organizacao_id,
    o.nome          AS organizacao,
    l.id            AS lixeira_id,
    l.codigo        AS codigo_lixeira,
    a.id            AS alerta_id,
    a.tipo,
    a.severidade,
    a.aberto_em,
    a.valor_disparo,
    CASE WHEN a.reconhecido_em IS NULL
         THEN 'NAO RECONHECIDO'
         ELSE 'RECONHECIDO'
    END             AS situacao_reconhecimento,
    a.reconhecido_em
FROM alertas a
JOIN lixeiras l      ON l.id = a.lixeira_id
JOIN organizacoes o  ON o.id = l.organizacao_id
WHERE a.resolvido_em IS NULL;


-- ------------------------------------------------------------
-- 3) vw_resumo_coletas
-- Por lixeira: quantidade de coletas registradas e data da última.
-- Conceito: COUNT, MAX e GROUP BY.
-- LEFT JOIN mantém lixeiras sem coleta (total 0, última coleta NULL).
-- COUNT(c.id) conta só coletas existentes (não conta a linha vazia).
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_resumo_coletas AS
SELECT
    o.id                AS organizacao_id,
    o.nome              AS organizacao,
    l.id                AS lixeira_id,
    l.codigo            AS codigo_lixeira,
    COUNT(c.id)         AS total_coletas,
    MAX(c.ocorrida_em)  AS ultima_coleta_em
FROM lixeiras l
JOIN organizacoes o   ON o.id = l.organizacao_id
LEFT JOIN coletas c   ON c.lixeira_id = l.id
GROUP BY o.id, o.nome, l.id, l.codigo;


-- Comentários que aparecem no pgAdmin (aba "Comentários" da View).
COMMENT ON VIEW public.vw_lixeiras_monitoradas IS
    'Lixeiras com o dispositivo da instalação ativa (REAL/SIMULADO) e última comunicação.';
COMMENT ON VIEW public.vw_alertas_abertos IS
    'Alertas ainda abertos (atenção e crítico) com a lixeira e o estado de reconhecimento.';
COMMENT ON VIEW public.vw_resumo_coletas IS
    'Total de coletas e data da última coleta por lixeira (0 quando não há coletas).';
