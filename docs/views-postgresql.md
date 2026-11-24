# Views do RenVia (PostgreSQL)

Uma **View** é uma consulta `SELECT` salva no banco com um nome. Ela não guarda dados: toda vez que você consulta a View, o PostgreSQL executa a consulta por trás e mostra o resultado atual das tabelas. Serve para reaproveitar consultas com JOIN e deixar a leitura mais simples.

## As três Views

| View | O que mostra | Conceito | Tabelas |
|---|---|---|---|
| `vw_lixeiras_monitoradas` | Cada lixeira com o dispositivo instalado agora (REAL ou SIMULADO) e a última comunicação. Lixeira sem dispositivo aparece com esses campos vazios | `JOIN`, `LEFT JOIN` | `lixeiras`, `organizacoes`, `instalacoes`, `dispositivos` |
| `vw_alertas_abertos` | Alertas ainda abertos, com a lixeira e se foram reconhecidos. Atenção e Crítico são linhas separadas | `JOIN`, `WHERE` | `alertas`, `lixeiras`, `organizacoes` |
| `vw_resumo_coletas` | Total de coletas e data da última coleta por lixeira (0 se nunca houve) | `COUNT`, `MAX`, `GROUP BY` | `lixeiras`, `organizacoes`, `coletas` |

Todas têm `organizacao_id`, para filtrar por organização. Nenhuma mostra token nem senha.

## Como criar no pgAdmin 4

1. Abra o pgAdmin e conecte no servidor **PostgreSQL 18**.
2. Clique com o botão direito em **Databases → renvia** e escolha **Query Tool**.
3. Abra o arquivo `database/10_views.sql` (ícone de pasta) e clique em **Executar** (▶, ou F5).
4. Pode executar de novo sem erro: o script usa `CREATE OR REPLACE`.

## Onde ver as Views

**PostgreSQL 18 → Databases → renvia → Schemas → public → Views.** Se não aparecerem, clique com o botão direito em **Views** e escolha **Refresh**.

## Exemplos de consulta

```sql
SELECT * FROM public.vw_lixeiras_monitoradas;

SELECT * FROM public.vw_alertas_abertos WHERE severidade = 'critico';

SELECT * FROM public.vw_resumo_coletas ORDER BY total_coletas DESC;
```

## Como explicar ao professor

"As Views guardam consultas prontas do RenVia: quem usa o banco consulta `vw_alertas_abertos` como se fosse uma tabela, sem reescrever os JOINs. Elas só leem, não alteram dados nem tabelas, e sempre mostram o estado atual do banco."
