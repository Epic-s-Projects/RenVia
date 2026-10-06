# RenVia — Contexto global do projeto

Este arquivo é o contexto persistente para agentes de código do projeto RenVia. Não existe outro arquivo de contexto no repositório.

## 1. Objetivo

RenVia é uma plataforma IoT para telemetria e gestão inteligente de pontos de descarte de resíduos. Projeto acadêmico do 4º semestre de Sistemas de Informação da FHO, ligado à ODS 9.

## 2. Arquitetura

Sensores → ESP32 → Wi-Fi → HTTP/JSON → Laravel REST API → PostgreSQL → React → Dashboard

**Escopo do MVP:** HC-SR04 → ESP32 → Wi-Fi → Laravel → PostgreSQL → React → Dashboard.
Marco: alterar fisicamente o conteúdo da lixeira e ver a mudança no dashboard.

## 3. Estrutura do repositório

```
RenVia/
├── backend/     → API Laravel
├── database/    → scripts SQL do projeto (FONTE DE VERDADE da modelagem)
├── docs/        → documentação acadêmica
├── firmware/    → código do ESP32
└── CLAUDE.md
```

**ATENÇÃO:** existem duas pastas `database` com finalidades diferentes.
- `RenVia/database/` = scripts SQL oficiais.
- `RenVia/backend/database/` = pasta padrão do Laravel (migrations, seeders, factories).

Nunca confundir nem unir as duas. O repositório Git é único, na raiz; não criar `.git` dentro de `backend/`.

## 4. Stack verificada

> **Ambiente de referência, não requisito de instalação.** Os caminhos e nomes desta seção e da 6.0 (como `C:\php84`, o serviço `postgresql-x64-18` e demais caminhos) descrevem a máquina de desenvolvimento onde a stack foi verificada. Cada integrante pode instalar as ferramentas em outros locais, desde que use versões compatíveis e as extensões listadas abaixo.

- PHP 8.4.26, instalação oficial em `C:\php84` (NTS x64)
- Composer 2.10.3, rodando sobre esse PHP
- PostgreSQL 18.6, serviço `postgresql-x64-18`
- Laravel Framework 13.34.0
- Node 24.15.0 / npm 11.12.1
- Testes: PHPUnit (padrão). **NÃO usar Pest.**

Resolvido nas Etapas 3 e 4. O PHP do Herd-lite era um build estático sem suporte a PostgreSQL (sem pasta ext/, sem DLLs, extensões compiladas no binário) e foi substituído pelo PHP oficial do windows.php.net. Não voltar ao Herd-lite neste ambiente.

Extensões habilitadas no php.ini, com motivo:
mbstring, openssl, fileinfo (requisitos do Laravel);
curl, zip (Composer e HTTP client);
pgsql, pdo_pgsql (PostgreSQL).

pdo_sqlite não está habilitado no ambiente atual. Independentemente das extensões disponíveis na máquina, o RenVia decidiu utilizar PostgreSQL também nos testes. O isolamento é garantido pela configuração explícita do phpunit.xml para renvia_test, não pela ausência do driver SQLite.

## 5. Princípios de trabalho

FUNCIONAMENTO REAL > COMPLEXIDADE DESNECESSÁRIA
DADOS REAIS > DADOS INVENTADOS
ARQUITETURA ORGANIZADA > CÓDIGO IMPROVISADO
ESCOPO EXECUTÁVEL > EXCESSO DE FUNCIONALIDADES

Trabalhamos **UMA ETAPA POR VEZ**. Em cada tarefa:
1. analisar antes de modificar;
2. explicar resumidamente o que pretende fazer;
3. implementar somente o escopo pedido;
4. não antecipar etapas futuras;
5. não instalar bibliotecas desnecessárias;
6. não inventar requisitos;
7. verificar o resultado;
8. informar arquivos criados/modificados e problemas encontrados;
9. parar ao concluir.

Se encontrar uma decisão arquitetural não definida, perguntar antes de implementar. Distinguir "há um problema técnico nesta decisão" de "eu normalmente faria de outra maneira": o segundo caso não justifica alterar uma decisão existente.

A equipe está aprendendo Laravel: prefira soluções simples e explicadas a abstrações elegantes.

## 6. Banco de dados

- PostgreSQL é o SGBD oficial. Não manter compatibilidade com MySQL ou SQLite.
- Bancos: `renvia` (desenvolvimento) e `renvia_test` (testes).
- Os testes rodam em PostgreSQL, **não em SQLite**, isolados do banco de desenvolvimento.

### 6.0 Configuração atual do ambiente

- Bancos: `renvia` (dev) e `renvia_test` (testes), ambos criados.
- Conexão: pgsql, 127.0.0.1:5432, usuário `postgres`.
- O fuso é fixo em UTC em `config/app.php`. Esta versão do Laravel não lê `APP_TIMEZONE` do .env.
- Isolamento dos testes: `phpunit.xml` define `DB_CONNECTION=pgsql` e `DB_DATABASE=renvia_test` com `force="true"`, impedindo que os testes toquem no banco de desenvolvimento. Credenciais continuam vindo do .env, nunca do phpunit.xml (que é versionado).
- Drivers: `SESSION_DRIVER=file`, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`.
- As migrations padrão do Laravel (users, cache, jobs) foram removidas. O banco `renvia` deve conter apenas as 9 tabelas do RenVia e a tabela de controle `migrations`.
- Nota de evolução: no ambiente local acadêmico atual, conectar como `postgres` é aceitável. Antes de um deploy real, aplicar o princípio de menor privilégio com um usuário dedicado de aplicação passa a ser uma preocupação relevante.

### 6.1 Os scripts SQL são a fonte de verdade

`RenVia/database/` contém 9 scripts PostgreSQL revisados: `01_organizacoes.sql` até `09_coletas.sql`.

As migrations são traduções **fiéis** desses scripts (ver 6.5). Qualquer mudança de schema começa no script SQL e só depois é refletida na migration. Não redesenhar o banco com base neste arquivo ou em memória.

Preservar: PKs, FKs, UNIQUEs, CHECKs, índices, índices parciais, NULL/NOT NULL, `ON DELETE RESTRICT`, idempotência das leituras.

Usar `DB::statement()` quando o Schema Builder não representar algo. Nunca simplificar silenciosamente uma constraint.

Não assumir a existência de triggers, funções ou constraints com base em versões anteriores da modelagem. Em caso de dúvida, consultar os scripts atuais em `RenVia/database/`.

### 6.2 Entidades (9 tabelas)

`organizacoes`, `usuarios`, `lixeiras`, `dispositivos`, `instalacoes`, `leituras`, `alertas`, `eventos`, `coletas`.

A tabela `leituras_hora` foi descartada e não deve ser criada.

### 6.3 Timestamps de auditoria

Não há triggers para `updated_at`.
- `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- Após a criação, o Laravel/Eloquent mantém `updated_at`.
- Atualização manual via SQL deve atualizar `updated_at` explicitamente quando necessário.
- Não existe `fn_atualiza_updated_at` nem trigger equivalente.

`leituras` e `eventos` NÃO possuem `created_at`/`updated_at` (registros imutáveis). Nos models correspondentes: `public $timestamps = false;`.

### 6.4 CNPJ

`organizacoes.cnpj CHAR(18) NOT NULL UNIQUE`, armazenado **formatado** (`00.000.000/0000-00`).
- CHECK no PostgreSQL valida apenas o formato (regex).
- O Laravel valida formato E dígitos verificadores.
- NÃO converter para VARCHAR(14) nem armazenar sem máscara.

### 6.5 Migrations implementadas

As 9 tabelas já existem como migrations em `backend/database/migrations/`, de `2026_10_05_000001_create_organizacoes_table.php` a `2026_10_05_000009_create_coletas_table.php`. O prefixo comum faz a ordem alfabética seguir a ordem das dependências (FKs). O schema gerado foi validado como idêntico ao dos scripts SQL, e `migrate:rollback` desfaz tudo sem erro.

**Validação de schema** (`backend/scripts/validacao/`):
- `validar_schema.sh` (Git Bash) recria `renvia_ref` a partir dos scripts listados em `SCRIPTS_SQL`, migra `renvia_test` e compara colunas, constraints e índices. A única diferença aceita é a tabela `migrations`.
- `migrar_teste.php` é a trava: só roda `migrate:fresh` se o banco conectado for `renvia_test`.
- `extrair_schema.sql` gera a extração determinística usada no diff.
- Toda alteração de schema (script SQL ou migration) deve terminar com essa validação passando.

**Convenções de tradução** (cada uma resolve uma diferença real detectada pela validação):
- `Schema::defaultTimePrecision(null)` no `AppServiceProvider`: sem isso, `timestampTz()` gera `timestamp(0) with time zone` em vez de `TIMESTAMPTZ`. Não remover.
- PK: `$table->id()` seguido de `ALTER TABLE ... RENAME CONSTRAINT <tabela>_pkey TO pk_<tabela>`.
- Nomes de constraints e índices idênticos aos dos scripts.
- FKs: `foreign('col', 'fk_...')->references('id')->on('t')->restrictOnDelete()`. Nunca `foreignId()->constrained()`.
- Timestamps: `timestampTz('created_at')->default(DB::raw('now()'))`. Nunca `timestamps()`, `timestampsTz()` nem `useCurrent()`.
- Defaults: **todo default numérico usa `->default(DB::raw('N'))`**, porque o Laravel põe aspas no valor e o PostgreSQL guardaria, por exemplo, `'70'::smallint` em vez de `70`. Strings usam `->default('')`, booleanos `->default(true)`, jsonb `->default('{}')` e `now()` usa `DB::raw('now()')`.
- `DB::statement()` com nowdoc (`<<<'SQL'`) para CHECKs, índices parciais e índices parciais com DESC. Índices com DESC não parciais usam `rawIndex()`.
- `down()`: apenas `Schema::dropIfExists('<tabela>')`.

## 7. Multi-tenancy

- `organizacoes` é a raiz do isolamento.
- `organizacao_id` existe fisicamente apenas em `usuarios`, `lixeiras` e `dispositivos`.
- As demais tabelas chegam à organização pelos relacionamentos.
- Para `admin` e `operador`, a organização é derivada do usuário autenticado, **NUNCA enviada pelo frontend**.
- O isolamento deve ser centralizado (scope/service), não repetido em cada controller.
- Não usar bibliotecas externas de multi-tenancy.

## 8. Papéis de usuário

- `superadmin`: global, `organizacao_id IS NULL`, provisiona organizações.
- `admin`: pertence a uma organização, gerencia usuários dela.
- `operador`: pertence a uma organização, não cria usuários.

Regras:
- não há cadastro público;
- usuários não escolhem o próprio papel;
- admin não cria nem promove superadmin;
- uma organização não deve ficar sem pelo menos um admin ativo;
- o primeiro superadmin vem de Seeder.

## 9. Autenticação: dois fluxos separados

- **Usuários** (React → Laravel): papéis superadmin/admin/operador. Preferência por Sanctum, a confirmar na etapa de autenticação.
- **Dispositivos** (ESP32/simulador → Laravel): token próprio. O banco guarda apenas `token_hash`, nunca o token em claro.
- NÃO tratar o ESP32 como usuário para reaproveitar a autenticação.

No Laravel 13, `php artisan install:api` cria `routes/api.php` E instala o Sanctum. Hoje o projeto tem apenas `web.php` e `console.php`. Não rodar sem etapa própria.

## 10. Domínio: lixeira, dispositivo e instalação

Lixeira ≠ Dispositivo. A lixeira é o ativo físico permanente; o ESP32 é hardware trocável. `instalacoes` registra o vínculo ao longo do tempo e guarda a calibração de peso daquele par.

As leituras referenciam `instalacao_id`, não `lixeira_id` nem `dispositivo_id`.

Índices únicos parciais (instalação ativa = `encerrada_em IS NULL`):
- no máximo uma instalação ativa por lixeira;
- no máximo uma instalação ativa por dispositivo.

### 10.1 Dispositivos reais e simulados

`dispositivos.tipo` ∈ ('real', 'simulado'). O simulador usa a MESMA API de telemetria do ESP32. Não criar API nem arquitetura paralela. O dashboard deve distinguir visualmente real de simulado.

### 10.2 Online/offline

NÃO armazenar como booleano. Derivar de `ultimo_contato_em` + intervalo esperado de envio + margem de tolerância.

### 10.3 firmware e rssi

- `firmware` existe em `dispositivos`. NÃO existe em `leituras` e NÃO deve ser criado lá.
- O payload pode trazer `firmware`; ele atualiza `dispositivos.firmware`.
- `dispositivos.rssi` = snapshot atual. `leituras.rssi` = histórico. Não são redundantes.

## 11. Telemetria e leituras

### 11.1 Dados brutos e derivados

Princípio: preservar dados brutos para auditoria, análise histórica e recálculo de derivados quando calibrações ou regras mudarem.

- **Brutos (nunca sobrescritos):** `distancia_mm`, `peso_raw`, `temperatura_c`, `rssi`.
- **Derivados armazenados em `leituras`:** `ocupacao_pct`; `peso_kg` quando o módulo de peso estiver disponível e calibrado.
- **Derivados / regras de negócio (fora da leitura):** estado operacional da lixeira e alertas.

Alertas pertencem à tabela `alertas`, com ciclo de vida próprio; não são campo materializado da leitura.

NÃO existe `leituras.status`. Não criar sem nova decisão explícita da equipe.

### 11.2 boot_count, sequencia e idempotência

O ESP32 mantém `boot_count` persistente na NVS, incrementado a cada inicialização. `sequencia` reinicia em 0 a cada boot.

Chave de idempotência: `UNIQUE (instalacao_id, boot_count, sequencia)`.

Em reenvio, comportamento obrigatório:

```sql
ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING
```

NÃO usar upsert que atualize `recebido_em`. O primeiro recebimento deve ser preservado.

### 11.3 medido_em vs recebido_em

- `medido_em`: momento da medição pelo dispositivo.
- `recebido_em`: momento em que a API recebeu a telemetria.
- Ambos `TIMESTAMPTZ`.

A estratégia de obtenção/sincronização de `medido_em` no ESP32 será definida depois, na etapa de firmware/integração. NTP é possibilidade, não decisão. **Não inventar essa estratégia no backend.**

Conversões de fuso para apresentação ocorrem na camada de aplicação/interface; o armazenamento permanece consistente.

## 12. Alertas e histerese

Estados: NORMAL, ATENÇÃO, CRÍTICO.
Configuração por lixeira: `limiar_atencao` (70), `limiar_critico` (90), `histerese_pct` (5).

| Transição | Condição |
|---|---|
| NORMAL → ATENÇÃO | ocupação >= 70 |
| ATENÇÃO → CRÍTICO | ocupação >= 90 |
| CRÍTICO → ATENÇÃO | ocupação < 85 |
| ATENÇÃO → NORMAL | ocupação < 65 |

Não existe mais o campo `limiar_fechamento`.

Um alerta por episódio, não por leitura. Índice único parcial impede dois alertas abertos do mesmo tipo na mesma lixeira: `(lixeira_id, tipo) WHERE resolvido_em IS NULL`.

## 13. Endpoints previstos (NÃO implementar ainda)

```
POST /api/v1/telemetria
POST /api/v1/eventos
GET  /api/v1/lixeiras
GET  /api/v1/lixeiras/{id}
GET  /api/v1/lixeiras/{id}/leituras
GET  /api/v1/alertas
```

## 14. O que NÃO fazer sem decisão explícita

- NÃO criar triggers de `updated_at` ou `fn_atualiza_updated_at`
- NÃO criar coluna `status` em `leituras`
- NÃO criar coluna `firmware` em `leituras`
- NÃO criar a tabela `leituras_hora`
- NÃO criar coluna booleana de online/offline
- NÃO usar SQLite em testes
- NÃO instalar Pest
- NÃO instalar bibliotecas de multi-tenancy
- NÃO adicionar `organizacao_id` nas tabelas que não o têm
- NÃO alterar o formato do CNPJ
- NÃO atualizar `recebido_em` em caso de conflito de telemetria
- NÃO usar `ON DELETE CASCADE` em nenhuma FK
- NÃO definir estratégia de sincronização de relógio do ESP32 no backend
- NÃO recriar as migrations padrão do Laravel sem uma nova decisão arquitetural
- NÃO voltar a usar o PHP do Herd-lite neste ambiente
- NÃO configurar os testes para SQLite; os testes do RenVia usam PostgreSQL/renvia_test

## 15. Sequência de etapas

1. Criar e validar o projeto Laravel — concluída
2. Criar o CLAUDE.md — concluída
3. Limpeza de contexto e investigação do ambiente — concluída
4. Configurar PostgreSQL (dev e testes) — concluída
5. Limpeza do scaffold Laravel e atualização do CLAUDE.md — concluída
6. Analisar os 9 scripts SQL e apresentar o plano de tradução — concluída
7. Migration de `organizacoes` e ferramenta de validação de schema — concluída
8. Migrations das 8 tabelas restantes — concluída
9. Models e relacionamentos — próxima
10. Seeders mínimos
11. Contrato da API de telemetria

As etapas seguintes serão definidas conforme o projeto avançar.
Trabalhamos uma etapa por vez.
