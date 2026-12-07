# Arquitetura do banco de dados do RenVia

Material de estudo do banco PostgreSQL do RenVia. A fonte de verdade é a pasta `database/` (scripts `01_organizacoes.sql` a `10_views.sql`). Tudo aqui foi conferido contra esses scripts e contra `backend/database/migrations/`.

Duas ideias guiam o texto:

- **Dado armazenado** é uma coluna que existe no banco (ex.: `leituras.distancia_mm`).
- **Dado calculado** é o que a API monta na hora a partir do banco e **não existe como coluna** (ex.: estado Normal/Atenção/Crítico, online/offline, ocupação operacional, "última coleta" da listagem).

Exemplos usados: a lixeira `REN-001`, o dispositivo `ESP32-001` (tipo `real`) e dispositivos simulados. Os exemplos são **ilustrativos**: a troca de `ESP32-001` por `ESP32-002` descrita adiante é hipotética, não um fato do banco.

---

## 1. Visão geral

### Por que PostgreSQL

- É um banco relacional: tabelas, chaves e regras (constraints) que o próprio banco faz valer.
- Tem tipos úteis para o projeto: `TIMESTAMPTZ` (data/hora com fuso), `JSONB` (JSON consultável), `NUMERIC` (decimal exato) e **índices parciais** (índice só de parte das linhas).
- O Laravel conversa bem com ele e os testes também rodam nele (banco `renvia_test`), não em SQLite.
- Regras importantes (como "só uma instalação ativa por lixeira") ficam no banco. Se o código tiver um erro, o banco ainda recusa o dado errado.

### As 9 tabelas

| Tabela | Guarda |
|---|---|
| `organizacoes` | As instituições clientes (ex.: a FHO). É a raiz do isolamento. |
| `usuarios` | Pessoas que entram no dashboard (superadmin, admin, operador). |
| `lixeiras` | O ponto físico de descarte, com a geometria e os limiares de alerta. |
| `dispositivos` | O hardware (ESP32 real ou simulado). |
| `instalacoes` | O vínculo, no tempo, entre um dispositivo e uma lixeira. |
| `leituras` | A telemetria periódica (distância, ocupação, sinal Wi-Fi...). |
| `eventos` | Ocorrências pontuais do dispositivo (boot, RFID, erro de sensor...). |
| `alertas` | Episódios de nível Atenção ou Crítico, com início e fim. |
| `coletas` | Registros de esvaziamento da lixeira. |

### Diagrama de relacionamentos

Leitura do diagrama: `||` = exatamente um; `|o` = zero ou um; `o{` = zero ou muitos.

```mermaid
erDiagram
    organizacoes ||--o{ usuarios : "tem"
    organizacoes ||--o{ lixeiras : "tem"
    organizacoes ||--o{ dispositivos : "tem"
    dispositivos ||--o{ instalacoes : "e instalado em"
    lixeiras ||--o{ instalacoes : "recebe"
    instalacoes ||--o{ leituras : "produz"
    instalacoes ||--o{ eventos : "produz"
    lixeiras ||--o{ alertas : "tem"
    leituras |o--o{ alertas : "abre"
    lixeiras ||--o{ coletas : "tem"
    usuarios |o--o{ coletas : "registra"
    eventos |o--o| coletas : "origina"
```

### Por que lixeira e dispositivo são tabelas separadas

- A **lixeira** é o ativo físico permanente. `REN-001` continua existindo mesmo que o sensor queime.
- O **dispositivo** é um hardware trocável. `ESP32-001` pode ser substituído por `ESP32-002`.
- Se a lixeira e o ESP32 fossem uma tabela só, trocar o ESP32 apagaria ou confundiria o histórico da lixeira.

### Por que existe `instalacoes`

`instalacoes` registra **qual dispositivo esteve em qual lixeira, e de quando a quando** (`iniciada_em`, `encerrada_em`). Uma instalação com `encerrada_em` vazio está **ativa**. Também guarda a calibração de peso daquele par. As leituras apontam para `instalacao_id`, não para a lixeira nem para o dispositivo. Assim, sabe-se exatamente qual hardware mediu cada valor.

### Onde ficam leituras, eventos, alertas e coletas

- **Leituras**: `leituras`, ligadas à instalação. Imutáveis (sem `created_at`/`updated_at`).
- **Eventos**: `eventos`, também ligados à instalação. Imutáveis. Os detalhes variam por tipo e ficam num JSON (`payload`).
- **Alertas**: `alertas`, ligados à **lixeira** (o alerta é do ponto físico, não do ESP32). Têm ciclo de vida: abrem, podem ser reconhecidos, e fecham.
- **Coletas**: `coletas`, ligadas à lixeira. Guardam a ocupação de antes do esvaziamento.

---

## 2. Tabelas e atributos

Legenda da coluna "Regras importantes": **obrigatório** = `NOT NULL`; **opcional** = aceita `NULL`; **padrão** = tem `DEFAULT`; **FK** = chave estrangeira; **bruto** = valor como veio do dispositivo; **calculado gravado** = calculado pelo Laravel e gravado na linha.

### 2.1 `organizacoes`

**Para que serve?** Cadastro das instituições que usam a plataforma. Toda lixeira, dispositivo e usuário (exceto superadmin) pertence a uma organização.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_organizacoes`); gerado pelo banco |
| `nome` | `VARCHAR(150)` | Nome oficial / razão social | Obrigatório |
| `cnpj` | `CHAR(18)` | CNPJ **com máscara** (`00.000.000/0000-00`) | Obrigatório; único; formato conferido por CHECK |
| `tipo` | `VARCHAR(30)` | Tipo de instituição, como universidade ou empresa | Obrigatório; só `universidade`, `empresa`, `escola`, `orgao_publico`, `outro` |
| `email` | `VARCHAR(160)` | E-mail institucional | Obrigatório |
| `telefone` | `VARCHAR(30)` | Telefone de contato (texto livre) | Obrigatório; o banco não impõe formato |
| `cidade` | `VARCHAR(100)` | Cidade | Obrigatório |
| `estado` | `CHAR(2)` | UF, ex.: `SP` | Obrigatório; duas letras maiúsculas |
| `ativo` | `BOOLEAN` | Se a organização pode usar o sistema | Obrigatório; padrão `TRUE`; inativar substitui apagar |
| `created_at` | `TIMESTAMPTZ` | Criação do cadastro | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel (não há trigger) |

### 2.2 `usuarios`

**Para que serve?** Contas de quem acessa o dashboard. O papel define o que a pessoa pode fazer.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_usuarios`) |
| `organizacao_id` | `BIGINT` | Organização do usuário | **Opcional** (só o superadmin é `NULL`); FK para `organizacoes(id)` |
| `name` | `VARCHAR(120)` | Nome da pessoa (nome da coluna segue o padrão do Laravel) | Obrigatório |
| `email` | `VARCHAR(160)` | E-mail de login | Obrigatório; único na plataforma inteira |
| `password` | `VARCHAR(255)` | Senha guardada de forma embaralhada e sem volta (hash). A senha em si nunca é gravada | Obrigatório |
| `papel` | `VARCHAR(16)` | `superadmin`, `admin` ou `operador` | Obrigatório; CHECK dos três valores |
| `tag_rfid_uid` | `VARCHAR(32)` | Código de identificação de um cartão ou chaveiro RFID associado ao operador (ex.: `A3F91C02`). O coletor aproxima o cartão do leitor MFRC522 da lixeira para registrar uma coleta (backend da Etapa 41; o firmware ainda não envia o evento). É um número de série copiável, não uma senha. Vínculo pelo comando `renvia:vincular-cartao`; nenhuma API o grava ou devolve. O RFID não abre a tampa | Opcional; superadmin não pode ter |
| `ativo` | `BOOLEAN` | Bloqueia o acesso sem apagar o histórico | Obrigatório; padrão `TRUE` |
| `created_at` | `TIMESTAMPTZ` | Criação | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel |
| `senha_definida_em` | `TIMESTAMPTZ` | Quando a **própria pessoa** definiu a senha atual | Opcional. `NULL` = senha gerada por outra pessoa, precisa ser trocada no primeiro acesso. Acrescentada depois (migration própria) |

### 2.3 `lixeiras`

**Para que serve?** O ponto físico monitorado: onde está, a altura útil para a medição e os limiares dos alertas.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_lixeiras`) |
| `organizacao_id` | `BIGINT` | Organização dona | Obrigatório; FK para `organizacoes(id)` |
| `codigo` | `VARCHAR(32)` | Código visível, ex.: `REN-001` | Obrigatório; único **dentro da organização** |
| `descricao` | `VARCHAR(120)` | Descrição do ponto, ex.: "Bloco A - corredor principal" | Obrigatório |
| `latitude` | `NUMERIC(9,6)` | Posição norte-sul da lixeira, em graus (negativo = sul). Junto com a longitude, localiza o ponto no mapa; `(0, 0)` = localização ainda não definida | Obrigatório; entre -90 e 90 |
| `longitude` | `NUMERIC(9,6)` | Posição leste-oeste da lixeira, em graus (negativo = oeste) | Obrigatório; entre -180 e 180 |
| `altura_util_mm` | `INTEGER` | Distância do sensor até o fundo da lixeira vazia, **em mm** | Obrigatório; maior que 0 |
| `zona_morta_mm` | `INTEGER` | Faixa logo abaixo do sensor em que a medida não é confiável, **em mm**. Distância dentro dela conta como lixeira cheia | Obrigatório; padrão `20`; `>= 0` e menor que `altura_util_mm` |
| `volume_util_l` | `NUMERIC(6,2)` | Capacidade útil, **em litros** | Obrigatório; maior que 0 |
| `limiar_atencao` | `SMALLINT` | Ocupação (%) que abre o alerta de Atenção | Obrigatório; padrão `70`; entre 0 e 100 |
| `limiar_critico` | `SMALLINT` | Ocupação (%) que abre o alerta Crítico | Obrigatório; padrão `90`; entre 0 e 100; maior que o de atenção |
| `histerese_pct` | `SMALLINT` | Folga abaixo do limiar para **fechar** o alerta, evitando abrir e fechar toda hora (ex.: abre em 70 %, fecha abaixo de 65 %) | Obrigatório; padrão `5`; entre 0 e 20 |
| `intervalo_envio_s` | `INTEGER` | Intervalo esperado entre envios, **em segundos** | Obrigatório; padrão `900` (15 min); maior que 0 |
| `ativo` | `BOOLEAN` | Retira a lixeira de operação sem apagar o histórico | Obrigatório; padrão `TRUE` |
| `created_at` | `TIMESTAMPTZ` | Criação | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel |

Nota: o estado da lixeira (Normal, Atenção, Crítico) **não é coluna**. É derivado dos alertas abertos.

### 2.4 `dispositivos`

**Para que serve?** O hardware que envia dados: um ESP32 real ou um dispositivo simulado.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_dispositivos`) |
| `organizacao_id` | `BIGINT` | Organização dona | Obrigatório; FK para `organizacoes(id)` |
| `codigo` | `VARCHAR(32)` | Código visível, ex.: `ESP32-001` | Obrigatório; único dentro da organização |
| `tipo` | `VARCHAR(16)` | `real` (hardware) ou `simulado` | Obrigatório; CHECK dos dois valores |
| `token_hash` | `VARCHAR(255)` | Versão protegida do token usado pelo ESP32 real para se identificar na API. Nos dispositivos simulados, o Laravel também grava um hash, mas não entrega um token na criação. | Obrigatório; o token original nunca é guardado |
| `firmware` | `VARCHAR(32)` | Versão do programa gravado no ESP32 (ex.: `0.3.1`) | Obrigatório (sem valor padrão) |
| `rssi` | `SMALLINT` | Força do sinal Wi-Fi recebido pelo ESP32 na medição mais recente, em dBm. Os valores normalmente são negativos: −50 dBm indica sinal forte, enquanto −85 dBm indica sinal fraco. | Opcional; `NULL` antes da primeira telemetria |
| `ultimo_contato_em` | `TIMESTAMPTZ` | Momento da última comunicação válida | Opcional: `NULL` se nunca se comunicou |
| `ativo` | `BOOLEAN` | Desativa sem apagar histórico | Obrigatório; padrão `TRUE` |
| `created_at` | `TIMESTAMPTZ` | Criação | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel |

Nota: "online/offline" **não é coluna**. A API calcula a partir de `ultimo_contato_em` e do `intervalo_envio_s` da lixeira.

### 2.5 `instalacoes`

**Para que serve?** Histórico do vínculo dispositivo-lixeira. É o que permite trocar o ESP32 sem perder o passado.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_instalacoes`) |
| `dispositivo_id` | `BIGINT` | Dispositivo instalado | Obrigatório; FK para `dispositivos(id)` |
| `lixeira_id` | `BIGINT` | Lixeira que recebeu o dispositivo | Obrigatório; FK para `lixeiras(id)` |
| `iniciada_em` | `TIMESTAMPTZ` | Início do vínculo | Obrigatório; padrão `NOW()` |
| `encerrada_em` | `TIMESTAMPTZ` | Fim do vínculo | Opcional. `NULL` **significa "instalação ativa"** |
| `peso_offset` | `INTEGER` | Número registrado pela balança quando está sem carga. É descontado da leitura para o cálculo do peso (balança ainda fora do MVP) | Opcional: `NULL` sem módulo de peso |
| `peso_escala` | `NUMERIC(12,4)` | Valor usado para converter a leitura da balança em quilogramas, definido durante a calibração (quantas unidades da leitura valem 1 kg) | Opcional; se existir, não pode ser 0 |
| `observacao` | `TEXT` | Observação livre | Obrigatório; padrão `''` (texto vazio = sem observação) |
| `created_at` | `TIMESTAMPTZ` | Criação | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel |

### 2.6 `leituras`

**Para que serve?** A telemetria periódica. É a tabela que mais cresce. Cada linha é imutável.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_leituras`) |
| `instalacao_id` | `BIGINT` | Instalação que produziu a leitura | Obrigatório; FK para `instalacoes(id)` |
| `medido_em` | `TIMESTAMPTZ` | Quando o dispositivo mediu | Obrigatório; é a base da ordenação do histórico |
| `recebido_em` | `TIMESTAMPTZ` | Quando a API recebeu | Obrigatório; padrão `NOW()`; nunca é atualizado em reenvio |
| `boot_count` | `INTEGER` | Quantas vezes o ESP32 foi iniciado. Junto com a sequência, ajuda a identificar cada leitura e evitar duplicações (o firmware atual ainda não o mantém) | Obrigatório; maior que 0; parte da chave de idempotência |
| `sequencia` | `INTEGER` | Número de ordem da leitura desde a última inicialização do ESP32 (começa em 0). Volta a 0 a cada reinício | Obrigatório; `>= 0`; parte da chave de idempotência |
| `distancia_mm` | `INTEGER` | Distância do sensor HC-SR04 até a superfície do conteúdo, **em mm** | Obrigatório; **bruto**; `>= 0` |
| `distancia_desvio_mm` | `SMALLINT` | Quanto as medições de distância variaram durante um ciclo, **em mm**. Ajuda a identificar medições pouco consistentes (ainda não enviado pelo firmware) | Opcional; **bruto**; `>= 0` se existir |
| `leituras_rejeitadas` | `SMALLINT` | Quantas medições individuais do sensor foram descartadas no ciclo (sem eco ou valor absurdo). Muitas rejeições indicam problema no sensor | Obrigatório; padrão `0`; `>= 0` |
| `peso_raw` | `INTEGER` | A célula de carga percebe o peso e o módulo HX711 converte seu pequeno sinal elétrico em um número que o ESP32 consegue ler. Esse número ainda não é quilograma: o Laravel usa a calibração (`peso_offset` e `peso_escala`) para calcular o peso | Opcional; **bruto**; `NULL` sem balança |
| `temperatura_c` | `NUMERIC(4,1)` | Temperatura medida pelo sensor DS18B20, **em °C** (ex.: `27.4`). Ainda não é enviada pelo firmware nem usada em alertas | Opcional; **bruto** |
| `rssi` | `SMALLINT` | Força do sinal Wi-Fi naquele momento (dBm, negativo; ver `dispositivos.rssi`) | Obrigatório; **bruto**; é o histórico (o snapshot atual fica em `dispositivos.rssi`) |
| `ocupacao_pct` | `SMALLINT` | Quanto da lixeira está ocupado, **em %**, calculado pelo Laravel a partir da distância | Obrigatório; **calculado gravado** pelo Laravel; entre 0 e 100 |
| `peso_kg` | `NUMERIC(6,3)` | Peso em quilogramas calculado pelo Laravel a partir da leitura bruta e da calibração | Opcional; **calculado gravado**; `NULL` sem calibração; `>= 0` |

Não existem em `leituras`: `created_at`, `updated_at`, `status` e `firmware` (o firmware fica em `dispositivos`).

### 2.7 `eventos`

**Para que serve?** Ocorrências pontuais do dispositivo, separadas da telemetria periódica. Cada tipo de evento traz dados diferentes, então ficam num JSON em vez de uma coluna por caso.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_eventos`) |
| `instalacao_id` | `BIGINT` | Instalação que originou o evento | Obrigatório; FK para `instalacoes(id)` |
| `tipo` | `VARCHAR(24)` | Que tipo de fato ocorreu no dispositivo | Obrigatório; `boot`, `rfid_lido`, `aproximacao_pir`, `tampa_aberta`, `erro_sensor`, `wifi_reconectado` |
| `ocorrido_em` | `TIMESTAMPTZ` | Quando aconteceu no dispositivo | Obrigatório |
| `recebido_em` | `TIMESTAMPTZ` | Quando a API recebeu | Obrigatório; padrão `NOW()` |
| `payload` | `JSONB` | Detalhes do evento em JSON; cada tipo traz campos diferentes (ex.: o código do cartão em `rfid_lido`) | Obrigatório; padrão `'{}'`; precisa ser um **objeto** JSON |

Sem `created_at` e `updated_at` (evento é imutável).

### 2.8 `alertas`

**Para que serve?** Um alerta por **episódio** (não por leitura): de quando a ocupação passou do limiar até quando voltou ao normal ou a lixeira foi coletada.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_alertas`) |
| `lixeira_id` | `BIGINT` | Lixeira do alerta | Obrigatório; FK para `lixeiras(id)` |
| `leitura_abertura_id` | `BIGINT` | Leitura que abriu o alerta | Opcional (`NULL` para alertas que nascem da ausência de leitura); FK para `leituras(id)` |
| `tipo` | `VARCHAR(24)` | Categoria | Obrigatório; `nivel_atencao`, `nivel_critico`, `temperatura_anomala`, `dispositivo_silencioso` |
| `severidade` | `VARCHAR(12)` | Importância | Obrigatório; `atencao` ou `critico` |
| `aberto_em` | `TIMESTAMPTZ` | Início do episódio | Obrigatório; padrão `NOW()` |
| `reconhecido_em` | `TIMESTAMPTZ` | Quando alguém deu ciência do alerta (não o resolve) | Opcional; `NULL` = ainda não reconhecido |
| `resolvido_em` | `TIMESTAMPTZ` | Quando o alerta foi encerrado | Opcional; `NULL` = **alerta aberto** |
| `valor_disparo` | `NUMERIC(8,2)` | Valor medido que abriu o alerta (ex.: ocupação 92) | Opcional |
| `motivo_resolucao` | `VARCHAR(24)` | Por que fechou | Opcional; `histerese`, `coleta` ou `manual`; só existe se `resolvido_em` existe |
| `created_at` | `TIMESTAMPTZ` | Criação | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel |

Hoje a aplicação só gera `nivel_atencao` e `nivel_critico`. Os outros dois tipos estão permitidos pelo CHECK, mas não são usados.

### 2.9 `coletas`

**Para que serve?** Registro de cada esvaziamento. Guarda um "retrato" da ocupação imediatamente antes.

| Atributo | Tipo SQL | Significado | Regras importantes |
|---|---|---|---|
| `id` | `BIGSERIAL` | Identificador interno | PK (`pk_coletas`) |
| `lixeira_id` | `BIGINT` | Lixeira coletada | Obrigatório; FK para `lixeiras(id)` |
| `usuario_id` | `BIGINT` | Quem fez/registrou a coleta | Opcional (`NULL` só em coleta `inferida`); FK para `usuarios(id)` |
| `evento_id` | `BIGINT` | Evento que originou a coleta | Opcional (`NULL` em coleta manual); FK para `eventos(id)`; único |
| `tag_rfid_uid` | `VARCHAR(32)` | Código do cartão RFID usado na coleta. Preenchido nas coletas `rfid` (Etapa 41); vazio nas manuais | Opcional; obrigatório quando `origem = 'rfid'` |
| `ocorrida_em` | `TIMESTAMPTZ` | Quando a coleta ocorreu | Obrigatório |
| `origem` | `VARCHAR(16)` | Como a coleta foi registrada. `manual` (dashboard) e `rfid` (evento `rfid_lido`, Etapa 41) são gerados; `inferida` não | Obrigatório; `rfid`, `manual` ou `inferida` |
| `ocupacao_antes` | `SMALLINT` | Ocupação **antes** do esvaziamento, **em %** | Obrigatório; entre 0 e 100 |
| `peso_antes_kg` | `NUMERIC(6,3)` | Peso antes da coleta, **em kg** | Opcional; `>= 0` |
| `created_at` | `TIMESTAMPTZ` | Criação | Obrigatório; padrão `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | Última alteração | Obrigatório; padrão `NOW()`; mantido pelo Laravel |

A coleta **não zera** nada no banco e não cria leitura. Ela registra o fato. Ver seção 5.

---

## 3. Constraints

**Constraint** é uma regra que o banco faz valer em toda gravação. Se o dado viola a regra, o `INSERT`/`UPDATE` falha. Os nomes seguem um padrão:

| Prefixo | Tipo |
|---|---|
| `pk_` | `PRIMARY KEY` |
| `fk_` | `FOREIGN KEY` |
| `uq_` | `UNIQUE` (constraint comum, ou índice único parcial, conforme abaixo) |
| `chk_` | `CHECK` |
| `idx_` | índice comum (não é constraint) |

**Diferença simples entre constraint comum e índice único parcial**

- Uma `UNIQUE` comum vale para **todas** as linhas. Ex.: `uq_organizacoes_cnpj`: dois CNPJs iguais nunca.
- Um **índice único parcial** vale só para as linhas que atendem a um `WHERE`. Ex.: `uq_instalacoes_lixeira_ativa` olha só instalações com `encerrada_em IS NULL`. Uma lixeira pode ter várias instalações no histórico, mas só **uma** ativa.
- Por isso essas regras são índices (`CREATE UNIQUE INDEX ... WHERE ...`): o `UNIQUE` comum não aceita condição.

**Destaques**

- **Código único por organização:** `uq_lixeiras_org_codigo` e `uq_dispositivos_org_codigo`. Duas organizações podem ter `REN-001`; a mesma organização não.
- **Idempotência das leituras:** `uq_leituras_idempotencia (instalacao_id, boot_count, sequencia)`. Reenviar a mesma leitura não duplica.
- **Limites de ocupação:** `chk_leituras_ocupacao` e `chk_coletas_ocupacao` (0 a 100).
- **Alertas abertos:** `uq_alertas_aberto` impede dois alertas abertos do mesmo tipo na mesma lixeira.
- **`ON DELETE RESTRICT` em todas as FKs:** não se apaga uma linha que ainda é referenciada. Não há `CASCADE` em nenhuma FK.
- **`DEFAULT`:** não é constraint, mas faz parte da regra de preenchimento (ver seção 2).

### 3.1 `organizacoes` (5)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_organizacoes` | PK | `(id)` | Identificação única | Cada organização tem um `id` |
| `uq_organizacoes_cnpj` | UNIQUE | `(cnpj)` | Sem organização duplicada | Dois cadastros de `11.111.111/1111-11` falham |
| `chk_organizacoes_cnpj_formato` | CHECK | `cnpj ~ '^[0-9]{2}\.[0-9]{3}\.[0-9]{3}/[0-9]{4}-[0-9]{2}$'` | Formato com máscara | `12345678000199` (sem máscara) é recusado |
| `chk_organizacoes_tipo` | CHECK | `tipo IN ('universidade','empresa','escola','orgao_publico','outro')` | Tipos conhecidos | `tipo = 'ong'` é recusado |
| `chk_organizacoes_estado` | CHECK | `estado ~ '^[A-Z]{2}$'` | UF em duas letras maiúsculas | `sp` é recusado |

### 3.2 `usuarios` (6 constraints + 2 índices)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_usuarios` | PK | `(id)` | Identificação única | |
| `fk_usuarios_organizacao` | FK | `organizacao_id` → `organizacoes(id)`, `ON DELETE RESTRICT` | Organização precisa existir; não se apaga organização com usuários | Apagar a FHO com usuários cadastrados falha |
| `uq_usuarios_email` | UNIQUE | `(email)` | Um e-mail, uma conta | |
| `chk_usuarios_papel` | CHECK | `papel IN ('superadmin','admin','operador')` | Só os três papéis | `papel = 'dono'` é recusado |
| `chk_usuarios_papel_organizacao` | CHECK | superadmin com `organizacao_id IS NULL`; admin/operador com `organizacao_id IS NOT NULL` | Núcleo do isolamento por organização | Um operador sem organização é recusado |
| `chk_usuarios_superadmin_sem_rfid` | CHECK | `papel <> 'superadmin' OR tag_rfid_uid IS NULL` | Superadmin não participa de coleta | Superadmin com tag RFID é recusado |

Índices da tabela: `uq_usuarios_org_rfid` (único parcial) e `idx_usuarios_organizacao` (ver seção 6).

### 3.3 `lixeiras` (15)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_lixeiras` | PK | `(id)` | Identificação única | |
| `fk_lixeiras_organizacao` | FK | `organizacao_id` → `organizacoes(id)`, `RESTRICT` | Toda lixeira tem dono | |
| `uq_lixeiras_org_codigo` | UNIQUE | `(organizacao_id, codigo)` | Código único por organização | Duas `REN-001` na mesma organização falham |
| `chk_lixeiras_altura` | CHECK | `altura_util_mm > 0` | Altura positiva | |
| `chk_lixeiras_zona_morta` | CHECK | `zona_morta_mm >= 0 AND zona_morta_mm < altura_util_mm` | Zona morta cabe dentro da altura | 260 mm de altura e 300 de zona morta falha |
| `chk_lixeiras_volume` | CHECK | `volume_util_l > 0` | Capacidade positiva | |
| `chk_lixeiras_limiar_atencao` | CHECK | `limiar_atencao BETWEEN 0 AND 100` | Percentual válido | |
| `chk_lixeiras_limiar_critico` | CHECK | `limiar_critico BETWEEN 0 AND 100` | Percentual válido | |
| `chk_lixeiras_ordem_limiares` | CHECK | `limiar_atencao < limiar_critico` | Atenção vem antes de crítico | 90 e 70 invertidos falham |
| `chk_lixeiras_histerese` | CHECK | `histerese_pct BETWEEN 0 AND 20` | Histerese em faixa razoável | |
| `chk_lixeiras_histerese_atencao` | CHECK | `limiar_atencao - histerese_pct >= 0` | O fechamento da atenção não fica negativo | |
| `chk_lixeiras_histerese_critico` | CHECK | `limiar_critico - histerese_pct > limiar_atencao` | O fechamento do crítico fica acima da abertura da atenção | 90 - 5 = 85, maior que 70: ok |
| `chk_lixeiras_intervalo` | CHECK | `intervalo_envio_s > 0` | Intervalo positivo | |
| `chk_lixeiras_latitude` | CHECK | `latitude BETWEEN -90 AND 90` | Coordenada válida | |
| `chk_lixeiras_longitude` | CHECK | `longitude BETWEEN -180 AND 180` | Coordenada válida | |

### 3.4 `dispositivos` (4)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_dispositivos` | PK | `(id)` | Identificação única | |
| `fk_dispositivos_organizacao` | FK | `organizacao_id` → `organizacoes(id)`, `RESTRICT` | Todo dispositivo tem dono | |
| `uq_dispositivos_org_codigo` | UNIQUE | `(organizacao_id, codigo)` | Código único por organização | Dois `ESP32-001` na mesma organização falham |
| `chk_dispositivos_tipo` | CHECK | `tipo IN ('real','simulado')` | Distingue hardware de simulação | `tipo = 'teste'` é recusado |

### 3.5 `instalacoes` (5 constraints + 2 índices únicos parciais)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_instalacoes` | PK | `(id)` | Identificação única | |
| `fk_instalacoes_dispositivo` | FK | `dispositivo_id` → `dispositivos(id)`, `RESTRICT` | Não se apaga hardware com histórico | |
| `fk_instalacoes_lixeira` | FK | `lixeira_id` → `lixeiras(id)`, `RESTRICT` | Não se apaga lixeira com instalações | |
| `chk_instalacoes_periodo` | CHECK | `encerrada_em IS NULL OR encerrada_em > iniciada_em` | Fim depois do início | |
| `chk_instalacoes_escala` | CHECK | `peso_escala IS NULL OR peso_escala <> 0` | Calibração utilizável | `peso_escala = 0` falha |
| `uq_instalacoes_lixeira_ativa` | índice único parcial | `(lixeira_id) WHERE encerrada_em IS NULL` | **Uma instalação ativa por lixeira** | Instalar `ESP32-002` em `REN-001` sem encerrar a do `ESP32-001` falha |
| `uq_instalacoes_dispositivo_ativo` | índice único parcial | `(dispositivo_id) WHERE encerrada_em IS NULL` | **Uma instalação ativa por dispositivo** | O mesmo `ESP32-001` não fica ativo em duas lixeiras |

### 3.6 `leituras` (10)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_leituras` | PK | `(id)` | Identificação única | |
| `fk_leituras_instalacao` | FK | `instalacao_id` → `instalacoes(id)`, `RESTRICT` | Não se apaga instalação que gerou telemetria | |
| `uq_leituras_idempotencia` | UNIQUE | `(instalacao_id, boot_count, sequencia)` | Reenvio não duplica leitura | O mesmo trio chegando de novo vira "duplicada" |
| `chk_leituras_boot_count` | CHECK | `boot_count > 0` | Boot começa em 1 | |
| `chk_leituras_sequencia` | CHECK | `sequencia >= 0` | Sequência começa em 0 | |
| `chk_leituras_distancia` | CHECK | `distancia_mm >= 0` | Distância física | |
| `chk_leituras_desvio` | CHECK | `distancia_desvio_mm IS NULL OR distancia_desvio_mm >= 0` | Desvio não negativo | |
| `chk_leituras_rejeitadas` | CHECK | `leituras_rejeitadas >= 0` | Contagem não negativa | |
| `chk_leituras_ocupacao` | CHECK | `ocupacao_pct BETWEEN 0 AND 100` | Ocupação válida | 120 % é recusado |
| `chk_leituras_peso` | CHECK | `peso_kg IS NULL OR peso_kg >= 0` | Peso não negativo | |

### 3.7 `eventos` (4)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_eventos` | PK | `(id)` | Identificação única | |
| `fk_eventos_instalacao` | FK | `instalacao_id` → `instalacoes(id)`, `RESTRICT` | Evento sempre tem origem | |
| `chk_eventos_tipo` | CHECK | `tipo IN ('boot','rfid_lido','aproximacao_pir','tampa_aberta','erro_sensor','wifi_reconectado')` | Tipos conhecidos | |
| `chk_eventos_payload_objeto` | CHECK | `jsonb_typeof(payload) = 'object'` | O JSON é um objeto, não lista nem número | `payload = '[1,2]'` é recusado |

### 3.8 `alertas` (10 constraints + 1 índice único parcial)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_alertas` | PK | `(id)` | Identificação única | |
| `fk_alertas_lixeira` | FK | `lixeira_id` → `lixeiras(id)`, `RESTRICT` | Alerta sempre tem lixeira | |
| `fk_alertas_leitura` | FK | `leitura_abertura_id` → `leituras(id)`, `RESTRICT` | Rastreabilidade: qual leitura abriu o alerta | |
| `chk_alertas_tipo` | CHECK | `tipo IN ('nivel_atencao','nivel_critico','temperatura_anomala','dispositivo_silencioso')` | Tipos previstos | |
| `chk_alertas_severidade` | CHECK | `severidade IN ('atencao','critico')` | Severidades conhecidas | |
| `chk_alertas_motivo` | CHECK | `motivo_resolucao IS NULL OR motivo_resolucao IN ('histerese','coleta','manual')` | Motivos conhecidos | |
| `chk_alertas_reconhecido` | CHECK | `reconhecido_em IS NULL OR reconhecido_em >= aberto_em` | Reconhecer depois de abrir | |
| `chk_alertas_resolvido` | CHECK | `resolvido_em IS NULL OR resolvido_em >= aberto_em` | Fechar depois de abrir | |
| `chk_alertas_ordem_ciclo` | CHECK | `reconhecido_em IS NULL OR resolvido_em IS NULL OR resolvido_em >= reconhecido_em` | Reconhecer antes de resolver | |
| `chk_alertas_motivo_coerente` | CHECK | (`resolvido_em IS NULL` e `motivo_resolucao IS NULL`) ou (os dois preenchidos) | Alerta fechado exige motivo; aberto não pode ter motivo | |
| `uq_alertas_aberto` | índice único parcial | `(lixeira_id, tipo) WHERE resolvido_em IS NULL` | **No máximo um alerta aberto de cada tipo por lixeira** | Dois `nivel_atencao` abertos em `REN-001` falham; um `nivel_atencao` e um `nivel_critico` abertos juntos são permitidos |

### 3.9 `coletas` (11)

| Nome | Tipo | Condição / colunas | O que protege | Exemplo |
|---|---|---|---|---|
| `pk_coletas` | PK | `(id)` | Identificação única | |
| `fk_coletas_lixeira` | FK | `lixeira_id` → `lixeiras(id)`, `RESTRICT` | Coleta sempre tem lixeira | |
| `fk_coletas_usuario` | FK | `usuario_id` → `usuarios(id)`, `RESTRICT` | Preserva a autoria histórica | |
| `fk_coletas_evento` | FK | `evento_id` → `eventos(id)`, `RESTRICT` | Liga a coleta ao evento de origem | |
| `uq_coletas_evento` | UNIQUE | `(evento_id)` | Um evento origina no máximo uma coleta. Vários `NULL` são permitidos | Duas coletas manuais (ambas sem evento) convivem |
| `chk_coletas_origem` | CHECK | `origem IN ('rfid','manual','inferida')` | Origens conhecidas | |
| `chk_coletas_ocupacao` | CHECK | `ocupacao_antes BETWEEN 0 AND 100` | Ocupação válida | |
| `chk_coletas_peso` | CHECK | `peso_antes_kg IS NULL OR peso_antes_kg >= 0` | Peso não negativo | |
| `chk_coletas_rfid_dados` | CHECK | `origem <> 'rfid' OR (tag_rfid_uid IS NOT NULL AND evento_id IS NOT NULL)` | Coleta RFID exige UID e evento | |
| `chk_coletas_inferida_sem_usuario` | CHECK | `origem <> 'inferida' OR usuario_id IS NULL` | Inferida não tem operador | |
| `chk_coletas_manual_com_usuario` | CHECK | `origem <> 'manual' OR usuario_id IS NOT NULL` | Manual exige responsável | |

### 3.10 Resumo de contagem (conferida nos scripts)

| Tabela | PK | FK | UNIQUE | CHECK | Total de constraints | Índices (comuns + únicos parciais) |
|---|---|---|---|---|---|---|
| `organizacoes` | 1 | 0 | 1 | 3 | 5 | 0 |
| `usuarios` | 1 | 1 | 1 | 3 | 6 | 2 (1 + 1) |
| `lixeiras` | 1 | 1 | 1 | 12 | 15 | 1 (1 + 0) |
| `dispositivos` | 1 | 1 | 1 | 1 | 4 | 2 (2 + 0) |
| `instalacoes` | 1 | 2 | 0 | 2 | 5 | 2 (0 + 2) |
| `leituras` | 1 | 1 | 1 | 7 | 10 | 1 (1 + 0) |
| `eventos` | 1 | 1 | 0 | 2 | 4 | 2 (2 + 0) |
| `alertas` | 1 | 2 | 0 | 7 | 10 | 3 (2 + 1) |
| `coletas` | 1 | 3 | 1 | 6 | 11 | 2 (2 + 0) |
| **Total** | **9** | **12** | **6** | **43** | **70** | **15 (11 + 4)** |

Observações:

- Contagem feita com `grep` nos scripts. Os títulos de 3.x mostram o total de constraints de cada tabela; os índices únicos parciais aparecem junto de suas tabelas porque protegem regras de negócio, mas são contados como índices.
- Além dos 15 índices explícitos, o PostgreSQL cria **automaticamente** um índice para cada `PRIMARY KEY` e cada `UNIQUE` comum. O PostgreSQL **não** cria índice automático para colunas de `FOREIGN KEY`.

### O que o banco **não** garante (fica para o Laravel)

- Que o dispositivo e a lixeira de uma instalação sejam da **mesma organização**. Um CHECK não consulta outras tabelas. O `InstalacaoService::criar()` confere.
- Que `ocupacao_pct` esteja **certa**. O banco só confere a faixa 0 a 100. O cálculo é do Laravel.
- Que a `severidade` combine com o `tipo` do alerta, ou que `leitura_abertura_id` seja de uma instalação da mesma lixeira.
- Que o telefone ou o CNPJ sejam "reais". O CHECK do CNPJ confere só o formato. O Laravel também (`App\Rules\Cnpj`: formato e unicidade, sem dígitos verificadores; decisão acadêmica). Atenção: um comentário em `01_organizacoes.sql` diz que a validação dos dígitos "fica no Laravel"; isso está desatualizado em relação ao código, e esta documentação segue o código.

---

## 4. Relacionamentos e cardinalidades

| Relação | Cardinalidade | Como é feita | Exemplo |
|---|---|---|---|
| organização → usuários | 1 : N | `usuarios.organizacao_id` (opcional; superadmin é `NULL`) | A FHO tem vários admins e operadores |
| organização → lixeiras | 1 : N | `lixeiras.organizacao_id` | A FHO tem `REN-001`, `REN-002`... |
| organização → dispositivos | 1 : N | `dispositivos.organizacao_id` | A FHO tem `ESP32-001`... |
| dispositivo → instalações | 1 : N | `instalacoes.dispositivo_id` | Um dispositivo pode, ao longo do tempo, ter estado em mais de uma lixeira (só uma ativa por vez) |
| lixeira → instalações | 1 : N | `instalacoes.lixeira_id` | Por exemplo, `REN-001` com `ESP32-001` e, depois da troca, `ESP32-002` (só uma ativa por vez) |
| instalação → leituras | 1 : N | `leituras.instalacao_id` | Cada leitura sabe qual hardware, em qual lixeira, mediu |
| instalação → eventos | 1 : N | `eventos.instalacao_id` | Um `boot` ou `erro_sensor` |
| lixeira → alertas | 1 : N | `alertas.lixeira_id` | Episódios de Atenção/Crítico de `REN-001` |
| leitura → alertas | 1 : N (opcional) | `alertas.leitura_abertura_id` | A leitura de 92 % abriu o alerta Crítico (e, se for o caso, também o de Atenção) |
| lixeira → coletas | 1 : N | `coletas.lixeira_id` | Cada esvaziamento de `REN-001` |
| usuário → coletas | 1 : N (opcional) | `coletas.usuario_id` | Quem registrou a coleta manual |
| evento → coleta | 1 : 0..1 | `coletas.evento_id` (único) | Um evento `rfid_lido` origina no máximo uma coleta |

### Exemplo hipotético: trocar o ESP32 da `REN-001`

1. `REN-001` (tabela `lixeiras`, `id = 1`) tem uma instalação ativa com `ESP32-001`: `instalacoes` linha A com `encerrada_em = NULL`.
2. As leituras de `REN-001` apontam para a linha A (`leituras.instalacao_id`).
3. O `ESP32-001` quebra. Encerra-se a linha A: `encerrada_em` recebe a data/hora.
4. Cadastra-se `ESP32-002` (tabela `dispositivos`) e cria-se a linha B em `instalacoes` (`lixeira_id = 1`, `dispositivo_id` do `ESP32-002`, `encerrada_em = NULL`).
5. Novas leituras apontam para a linha B.

Resultado:

- A lixeira `REN-001` e seu `id` não mudaram.
- Alertas (`alertas.lixeira_id`) e coletas (`coletas.lixeira_id`) continuam ligados à lixeira.
- O histórico das leituras antigas continua ligado à linha A, ou seja, ao `ESP32-001`.
- O índice `uq_instalacoes_lixeira_ativa` obriga a ordem certa: antes de instalar o `ESP32-002`, é preciso encerrar a instalação anterior.

---

## 5. Como o banco participa das funcionalidades

Quem escreve no banco é o Laravel. Abaixo, cada funcionalidade com a tabela envolvida e o arquivo real.

### Cadastrar uma lixeira

- Grava uma linha em `lixeiras` com `organizacao_id` do usuário logado (nunca vem do navegador).
- Os CHECKs validam geometria e limiares. Código repetido na organização é recusado por `uq_lixeiras_org_codigo`.
- Coordenadas `(0, 0)` significam "localização não cadastrada" (convenção do frontend; o banco apenas guarda os números).

### Instalar um dispositivo

- `backend/app/Services/InstalacaoService.php`, método `criar()`.
- Confere que dispositivo e lixeira são da mesma organização, e que ambos estão ativos.
- Trava as linhas (`lockForUpdate`) e verifica se já há instalação ativa. Insere em `instalacoes`.
- Última barreira: os índices `uq_instalacoes_lixeira_ativa` e `uq_instalacoes_dispositivo_ativo`. Se duas pessoas tentarem ao mesmo tempo, o banco recusa uma.

### Onde a leitura é guardada

- `leituras`. A entrada é `backend/app/Services/TelemetriaService.php`.
- O dispositivo é autenticado pelo token (comparado com `dispositivos.token_hash`) e a instalação ativa é encontrada pelo middleware `AutenticarDispositivo`.
- O insert usa `INSERT ... ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING`. Leitura repetida vira "duplicada" e não altera `recebido_em`.
- `distancia_mm`, `peso_raw`, `temperatura_c` e `rssi` são gravados **como vieram** (dados brutos).

Real × simulado: o que muda é `dispositivos.tipo`. O dashboard tem um simulador manual (`SimulacaoManual`) que entra pelo mesmo `TelemetriaService`. Os dados dele ficam no banco como leituras de dispositivos `tipo = 'simulado'`, e **não são medições do ESP32**.

Situação atual do firmware: o firmware do ESP32 (0.2.0) mede com o HC-SR04 e o DS18B20, envia a telemetria por HTTP/JSON à API, mostra na OLED a ocupação devolvida pelo Laravel e lê cartões RFID. Detalhes em `arquitetura-firmware.md`.

### Onde `ocupacao_pct` é gravada

- Em `leituras.ocupacao_pct`, **calculada pelo Laravel** no momento do recebimento (`TelemetriaService`, usando `Lixeira::ocupacaoPara()`), a partir de `distancia_mm`, `altura_util_mm` e `zona_morta_mm`.
- O dispositivo não envia a ocupação. Se enviar, o valor é ignorado.
- Fórmula: `(altura_util_mm - distancia_mm) / (altura_util_mm - zona_morta_mm) x 100`, arredondada e limitada a 0 a 100.
- `peso_kg` segue a mesma ideia (`Instalacao::pesoKgPara()`); fica `NULL` sem calibração.

### Como um alerta é armazenado

- `backend/app/Services/AlertaService.php`, chamado na mesma transação que grava as leituras.
- **Abre:** insere uma linha em `alertas` (`tipo = 'nivel_atencao'` ou `'nivel_critico'`, `resolvido_em = NULL`, `leitura_abertura_id` = a leitura que atingiu o limiar, `valor_disparo` = a ocupação).
- **Fecha:** preenche `resolvido_em` e `motivo_resolucao` (`histerese` quando a ocupação cai abaixo do limiar menos a histerese; `coleta` quando uma coleta é registrada).
- **Reconhecer** (`reconhecido_em`) não fecha. São coisas separadas.
- O estado da lixeira não é coluna: Crítico = há `nivel_critico` aberto; Atenção = só `nivel_atencao` aberto; Normal = nenhum.

### Como uma coleta é registrada

- `backend/app/Services/ColetaService.php`, método `registrarManual()`.
- Insere em `coletas` com `origem = 'manual'`, `usuario_id` do usuário, `evento_id` nulo.
- `ocupacao_antes` vem da última leitura até o instante da coleta (ou 0 em lixeira simulada já coletada sem leitura nova).
- Na mesma transação, fecha os alertas abertos da lixeira (`motivo_resolucao = 'coleta'`).
- Duas coletas da mesma lixeira em menos de 60 s viram uma só (regra do Laravel, não do banco).
- A coleta **não cria leitura** e não zera a ocupação armazenada.
- O banco aceita coletas `rfid` e `inferida`. A aplicação gera `rfid` desde a Etapa 41 (via `POST /eventos`, com evento e UID na mesma transação); `inferida` ainda não é gerada.

### Como o histórico é consultado

- Endpoint de leituras: `ListarLeiturasController`, sempre **ordenado por `medido_em`** (nunca por `recebido_em`), com período limitado.
- Usa o índice `idx_leituras_instalacao_medido`.
- Leituras de várias instalações da mesma lixeira (por exemplo, antes e depois da troca do ESP32) aparecem juntas, porque a consulta passa pela lixeira.

### Como o Laravel acha a última medição

- `backend/app/Services/ConsultaLixeiras.php`, método `ultimasLeituras()`.
- Um único SQL em lote (`DISTINCT ON` + `LATERAL`): para cada instalação da lixeira pega a leitura de maior `medido_em` e, entre as instalações, escolhe a mais recente.
- Aproveita `idx_leituras_instalacao_medido`, então o custo não cresce com o histórico.
- Outros métodos da mesma classe: `instalacoes()`, `ultimasColetas()` (`MAX(ocorrida_em)` por lixeira, com `idx_coletas_lixeira_ocorrida`) e `alertasAbertos()` (com `idx_alertas_abertos` e `uq_alertas_aberto`).
- Estado, online/offline (`conectividade()`), origem real/simulado e `ocupacao_operacional` são **calculados nesse serviço**. Não são colunas.

### Isolamento por organização

**O que o BANCO garante**

- `organizacao_id` existe fisicamente só em `usuarios`, `lixeiras` e `dispositivos`. As outras tabelas chegam à organização pelos relacionamentos.
- `chk_usuarios_papel_organizacao`: superadmin sem organização; admin e operador com organização.
- Códigos únicos por organização (`uq_lixeiras_org_codigo`, `uq_dispositivos_org_codigo`).
- FKs com `RESTRICT`: não se apaga uma organização que ainda tem dados.

**O que o LARAVEL garante**

- **Scope `visivelPara`** (`App\Models\Concerns\IsoladoPorOrganizacao` em `Usuario`, `Lixeira`, `Dispositivo`; `IsoladoPorLixeira` em `Instalacao` e `Alerta`; `Leitura::scopeVisivelPara`). Filtra pela organização do usuário logado. Outra organização responde 404, igual a id inexistente.
- **Policies** (`backend/app/Policies/`) como segunda camada.
- **Middleware** (`ExigirPapelOrganizacional`, `GarantirAcessoAtivo`, `ExigirSenhaDefinida`): superadmin recebe 403 nas rotas operacionais.
- **A regra "dispositivo e lixeira da mesma organização"**: o schema não a garante; o `InstalacaoService` valida.

Em resumo: o banco impede estados impossíveis; o Laravel decide quem **vê** o quê.

---

## 6. Índices

**Índice** é uma estrutura auxiliar que permite ao PostgreSQL achar linhas sem ler a tabela inteira (como o índice remissivo de um livro). Acelera consultas, mas ocupa espaço e custa um pouco em cada gravação.

Índices explícitos dos scripts (15):

| Índice | Tabela | Colunas | Tipo | Consulta que beneficia |
|---|---|---|---|---|
| `uq_usuarios_org_rfid` | `usuarios` | `(organizacao_id, tag_rfid_uid) WHERE tag_rfid_uid IS NOT NULL` | único parcial | Tag RFID única por organização, entre quem tem tag |
| `idx_usuarios_organizacao` | `usuarios` | `(organizacao_id)` | comum | Listar usuários da organização |
| `idx_lixeiras_organizacao_ativo` | `lixeiras` | `(organizacao_id, ativo)` | comum | Listar lixeiras ativas/inativas da organização |
| `idx_dispositivos_ultimo_contato` | `dispositivos` | `(ultimo_contato_em)` | comum | Achar dispositivos sem contato recente |
| `idx_dispositivos_organizacao` | `dispositivos` | `(organizacao_id)` | comum | Listar dispositivos da organização |
| `uq_instalacoes_lixeira_ativa` | `instalacoes` | `(lixeira_id) WHERE encerrada_em IS NULL` | único parcial | Garante uma ativa por lixeira; acha a instalação ativa |
| `uq_instalacoes_dispositivo_ativo` | `instalacoes` | `(dispositivo_id) WHERE encerrada_em IS NULL` | único parcial | Garante uma ativa por dispositivo |
| `idx_leituras_instalacao_medido` | `leituras` | `(instalacao_id, medido_em DESC)` | comum | Histórico e última leitura de uma instalação |
| `uq_alertas_aberto` | `alertas` | `(lixeira_id, tipo) WHERE resolvido_em IS NULL` | único parcial | Garante um aberto por tipo e lixeira |
| `idx_alertas_lixeira_aberto` | `alertas` | `(lixeira_id, aberto_em DESC)` | comum | Histórico de alertas de uma lixeira |
| `idx_alertas_abertos` | `alertas` | `(aberto_em DESC) WHERE resolvido_em IS NULL` | parcial | Painel de alertas abertos |
| `idx_eventos_instalacao_ocorrido` | `eventos` | `(instalacao_id, ocorrido_em DESC)` | comum | Eventos de uma instalação, do mais novo ao mais antigo |
| `idx_eventos_tipo_ocorrido` | `eventos` | `(tipo, ocorrido_em DESC)` | comum | Eventos por tipo e período |
| `idx_coletas_lixeira_ocorrida` | `coletas` | `(lixeira_id, ocorrida_em DESC)` | comum | Coletas de uma lixeira; última coleta |
| `idx_coletas_usuario` | `coletas` | `(usuario_id)` | comum | Coletas de um usuário |

Pontos para lembrar:

- "Parcial" = tem `WHERE`: só parte da tabela entra no índice, que fica pequeno.
- O `DESC` casa com a pergunta mais comum: "as mais recentes primeiro".
- `idx_leituras_instalacao_medido` é o índice mais importante: a tabela `leituras` é a que mais cresce.

---

## 7. Views

**View** é uma consulta `SELECT` salva no banco com um nome. Não guarda dados: a cada consulta, o PostgreSQL roda o `SELECT` por trás e mostra o resultado atual.

**View × tabela**

| | Tabela | View |
|---|---|---|
| Guarda dados? | Sim | Não, só a consulta |
| Aceita `INSERT` direto? | Sim | Não (aqui, só leitura) |
| Atualiza sozinha? | Não se aplica | Sim, sempre reflete as tabelas |
| Tem migration? | Sim | Não |

As Views estão em `database/10_views.sql` (`CREATE OR REPLACE`, pode ser rodado várias vezes; rodar depois dos scripts 01 a 09). Existe também o guia `docs/views-postgresql.md`. **O Laravel não usa as Views**: elas existem para consulta direta (pgAdmin) e para a entrega acadêmica. Todas trazem `organizacao_id` para filtrar por organização.

### `vw_lixeiras_monitoradas`

- **Mostra:** cada lixeira com o dispositivo da instalação ativa.
- **Tabelas:** `lixeiras`, `organizacoes` (JOIN), `instalacoes` e `dispositivos` (LEFT JOIN).
- **Colunas:** `organizacao_id`, `organizacao`, `lixeira_id`, `codigo_lixeira`, `descricao_lixeira`, `lixeira_ativa`, `codigo_dispositivo`, `origem_dispositivo` (`REAL` ou `SIMULADO`), `instalado_desde`, `ultima_comunicacao`.
- Lixeira sem dispositivo aparece, com as colunas do dispositivo `NULL` (por causa do `LEFT JOIN`).
- Não duplica linhas porque `uq_instalacoes_lixeira_ativa` garante no máximo uma instalação ativa por lixeira. O `token_hash` não é exposto.

```sql
SELECT * FROM public.vw_lixeiras_monitoradas;

-- só as lixeiras com dispositivo real
SELECT codigo_lixeira, codigo_dispositivo, ultima_comunicacao
FROM public.vw_lixeiras_monitoradas
WHERE origem_dispositivo = 'REAL';
```

### `vw_alertas_abertos`

- **Mostra:** alertas com `resolvido_em IS NULL`, com a lixeira.
- **Tabelas:** `alertas`, `lixeiras`, `organizacoes` (JOIN + WHERE).
- **Colunas:** `organizacao_id`, `organizacao`, `lixeira_id`, `codigo_lixeira`, `alerta_id`, `tipo`, `severidade`, `aberto_em`, `valor_disparo`, `situacao_reconhecimento` (`RECONHECIDO` ou `NAO RECONHECIDO`), `reconhecido_em`.
- Atenção e Crítico são linhas separadas: uma lixeira pode aparecer duas vezes.

```sql
SELECT * FROM public.vw_alertas_abertos ORDER BY aberto_em;

SELECT codigo_lixeira, valor_disparo
FROM public.vw_alertas_abertos
WHERE severidade = 'critico';
```

### `vw_resumo_coletas`

- **Mostra:** por lixeira, o total de coletas e a data da última.
- **Tabelas:** `lixeiras`, `organizacoes` (JOIN), `coletas` (LEFT JOIN); usa `COUNT`, `MAX` e `GROUP BY`.
- **Colunas:** `organizacao_id`, `organizacao`, `lixeira_id`, `codigo_lixeira`, `total_coletas`, `ultima_coleta_em`.
- Lixeira sem coleta aparece com `total_coletas = 0` e `ultima_coleta_em` nulo. `COUNT(c.id)` não conta a linha vazia do `LEFT JOIN`.
- Atenção: `ultima_coleta_em` aqui é uma coluna **da View**. Na tabela `coletas` esse dado não existe como coluna. A API calcula o equivalente com `MAX(ocorrida_em)`.

```sql
SELECT * FROM public.vw_resumo_coletas ORDER BY total_coletas DESC;

SELECT codigo_lixeira, ultima_coleta_em
FROM public.vw_resumo_coletas
WHERE organizacao_id = 1;
```

---

## 8. Scripts SQL e migrations

### Quem manda em quem

- `database/*.sql` (na raiz do repositório) é a **fonte de verdade** do modelo. Qualquer mudança de schema começa no script SQL.
- `backend/database/migrations/` contém as **traduções fiéis** desses scripts para o Laravel. Mesmos nomes de tabelas, colunas, constraints e índices.
- São duas pastas `database` diferentes. Não se misturam.
- A migration `2026_11_10_000001_add_senha_definida_em_to_usuarios_table.php` acrescenta `usuarios.senha_definida_em TIMESTAMPTZ NULL`. No script `02_usuarios.sql` a coluna aparece depois de `updated_at`, porque o `ADD COLUMN` põe a coluna no fim. As contas que já existiam receberam `senha_definida_em = created_at`, para não virarem "pendentes".
- As Views (`10_views.sql`) não têm migration e não entram na validação.

Confirmado: os 85 nomes de constraints e índices (`pk_`, `fk_`, `uq_`, `chk_`, `idx_`) dos scripts são os mesmos das migrations.

### Validação do schema

`backend/scripts/validacao/validar_schema.sh` (Git Bash):

1. Recria o banco `renvia_ref` a partir dos scripts `01` a `09`.
2. Migra o `renvia_test` (com a trava `migrar_teste.php`, que só roda se o banco for `renvia_test`).
3. Extrai colunas, constraints e índices dos dois e compara com `diff`.
4. Resultado `PASSOU` quando são idênticos. A única diferença aceita é a tabela `migrations`, que é do Laravel.

Toda alteração de schema deve terminar com essa validação passando.

### Os bancos

| Banco | Para que serve | Observação |
|---|---|---|
| `renvia` | Desenvolvimento e demonstração; guarda os dados do projeto | Não deve ser recriado sem necessidade |
| `renvia_test` | Testes automatizados (PHPUnit) e alvo da validação de migrations | Pode ser apagado e recriado a cada teste; o `phpunit.xml` o fixa para os testes |
| `renvia_ref` | Banco de referência criado só pelo `validar_schema.sh` a partir dos scripts SQL | Recriado a cada execução; nunca recebe migrations |

### Por que não recriar o `renvia`

- Ele contém as leituras, alertas e coletas acumulados (reais e simulados) e os cadastros.
- Rodar `php artisan migrate:fresh` com o `.env` apontando para `renvia` **apaga tudo**. Por isso os testes usam `renvia_test` e o script `migrar_teste.php`.
- Para aplicar só a coluna nova (`senha_definida_em`), basta `php artisan migrate`, sem `fresh`.
- Cópias do banco podem ser restauradas conforme `docs/restauracao-banco.md`.

---

## 9. Perguntas prováveis

**O que é chave primária?**
A coluna que identifica cada linha de forma única e nunca é nula. No RenVia, toda tabela tem `id BIGSERIAL` com `pk_<tabela>`. Onde ver: `CONSTRAINT pk_...` em cada script.

**O que é chave estrangeira?**
Uma coluna que aponta para a chave primária de outra tabela e obriga que o registro apontado exista. Ex.: `leituras.instalacao_id` aponta para `instalacoes.id`. Onde ver: `fk_leituras_instalacao` em `06_leituras.sql`.

**O que é UNIQUE?**
Regra que proíbe valores repetidos. Ex.: `uq_organizacoes_cnpj`. Onde ver: `01_organizacoes.sql`.

**O que é CHECK?**
Regra que valida o valor de uma coluna (ou combinação). Ex.: `chk_leituras_ocupacao` só aceita 0 a 100. Onde ver: `06_leituras.sql`.

**O que é constraint?**
Qualquer regra que o banco faz valer: PK, FK, UNIQUE e CHECK. Se o dado viola, a gravação falha.

**O que são índices?**
Estruturas que aceleram buscas, como o índice de um livro. Ex.: `idx_leituras_instalacao_medido`. Onde ver: fim de cada script e seção 6.

**Como o banco evita instalações duplicadas?**
Com dois índices únicos parciais em `instalacoes`: `uq_instalacoes_lixeira_ativa` (uma ativa por lixeira) e `uq_instalacoes_dispositivo_ativo` (uma ativa por dispositivo). Valem só para linhas com `encerrada_em IS NULL`, então o histórico pode ter várias. Onde ver: `05_instalacoes.sql`.

**Por que dispositivo e lixeira são separados?**
Porque a lixeira é permanente e o ESP32 é trocável. Se fossem uma tabela só, trocar o hardware misturaria ou apagaria o histórico. A tabela `instalacoes` registra o vínculo no tempo.

**Como o histórico é preservado?**
Nada é apagado: as FKs usam `ON DELETE RESTRICT`, as entidades são desativadas (`ativo = FALSE`) em vez de excluídas, e `leituras` e `eventos` são imutáveis.

**Como substituir um ESP32?**
Encerra-se a instalação atual (`encerrada_em` preenchido), cadastra-se o novo dispositivo e cria-se nova instalação na mesma lixeira. A lixeira, os alertas e as coletas continuam. Ver seção 4.

**Como o banco registra alertas?**
Uma linha em `alertas` por episódio: abre com `resolvido_em` nulo e fecha com `resolvido_em` e `motivo_resolucao`. `uq_alertas_aberto` impede dois abertos do mesmo tipo na mesma lixeira. Onde ver: `07_alertas.sql`.

**O que é uma View?**
Uma consulta salva com nome. Não guarda dados e sempre mostra o resultado atual. Onde ver: `10_views.sql`.

**Qual a diferença entre View e tabela?**
Tabela guarda dados; View só guarda o `SELECT` e calcula na hora. Ver seção 7.

**Por que PostgreSQL?**
Banco relacional robusto, com constraints fortes, `TIMESTAMPTZ`, `JSONB` e índices parciais, e que o Laravel suporta. Os testes também rodam nele.

**Por que o código da lixeira não é único no banco inteiro?**
Porque duas organizações podem usar `REN-001`. A unicidade é por organização: `uq_lixeiras_org_codigo (organizacao_id, codigo)`.

**Como o banco evita leitura duplicada?**
Com `uq_leituras_idempotencia (instalacao_id, boot_count, sequencia)` e `ON CONFLICT DO NOTHING` na inserção. O primeiro recebimento é preservado.

**A ocupação, o estado e o online/offline estão no banco?**
`ocupacao_pct` da leitura está (calculada pelo Laravel e gravada). Estado e online/offline **não**: são calculados na API a partir dos alertas abertos e de `ultimo_contato_em`.

---

## 10. Glossário

| Termo | Explicação simples |
|---|---|
| **Banco relacional** | Dados em tabelas ligadas por chaves |
| **Tabela** | Conjunto de linhas com as mesmas colunas |
| **Coluna / atributo** | Um campo da tabela (ex.: `codigo`) |
| **Linha / registro** | Uma ocorrência (ex.: a lixeira `REN-001`) |
| **PK (chave primária)** | Identificador único de cada linha |
| **FK (chave estrangeira)** | Coluna que aponta para a PK de outra tabela |
| **Constraint** | Regra do banco: PK, FK, UNIQUE ou CHECK |
| **UNIQUE** | Proíbe valores repetidos |
| **CHECK** | Valida o valor de uma coluna |
| **NOT NULL** | Coluna obrigatória |
| **NULL** | "Sem valor". Em alguns campos tem significado (ex.: `encerrada_em NULL` = instalação ativa) |
| **DEFAULT** | Valor usado quando nada é informado |
| **ON DELETE RESTRICT** | Impede apagar uma linha que ainda é referenciada |
| **Índice** | Estrutura que acelera buscas |
| **Índice único parcial** | Índice que também proíbe repetição, mas só para linhas que atendem a um `WHERE` |
| **View** | Consulta salva com nome; não guarda dados |
| **JOIN / LEFT JOIN** | Junta tabelas; o `LEFT JOIN` mantém linhas sem correspondência |
| **TIMESTAMPTZ** | Data e hora com fuso (o RenVia grava em UTC) |
| **JSONB** | JSON guardado de forma consultável (`eventos.payload`) |
| **BIGSERIAL** | Número inteiro que o banco incrementa sozinho (usado nos `id`) |
| **Multi-tenancy** | Várias organizações no mesmo sistema, cada uma vendo só os seus dados |
| **Idempotência** | Repetir a mesma operação não gera efeito duplicado |
| **Histerese** | Margem entre abrir e fechar um alerta, para não oscilar no limite |
| **Instalação ativa** | Instalação com `encerrada_em` vazio |
| **Dado bruto** | Valor como veio do dispositivo (ex.: `distancia_mm`) |
| **Dado calculado gravado** | Valor derivado e guardado na linha (ex.: `ocupacao_pct`) |
| **Dado calculado na API** | Valor derivado na hora, sem coluna (ex.: estado, online/offline) |
| **RSSI** | Intensidade do sinal Wi-Fi |
| **HC-SR04** | Sensor ultrassônico que mede a distância até o conteúdo |
| **HX711** | Módulo que lê a célula de carga (balança); ainda não faz parte do MVP |
| **Migration** | Arquivo do Laravel que cria ou altera tabelas |
| **Dispositivo real / simulado** | `dispositivos.tipo`: hardware físico ou simulação |
| **pgAdmin** | Ferramenta gráfica para consultar o PostgreSQL |
