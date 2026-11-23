# RenVia — Contrato da API de Telemetria (v1)

> **Status:** aprovado pela equipe (Etapa 10). O contrato existe para permitir que firmware, backend e simulador sejam desenvolvidos em paralelo. **Implementado na Etapa 12:** autenticação (§2), resolução da instalação ativa (§3), formato único de erro (§4.1) e os endpoints de apoio (§1.1). **Implementado na Etapa 14:** telemetria (§5), com rate limit por dispositivo (§4.3) e os códigos 400/413/415 (§4.4); os esclarecimentos decididos nessa etapa estão marcados com "(Etapa 14)". Eventos (§6) **ainda não**. As perguntas do §15 que ainda não foram decididas continuam em aberto.
> **Público:** quem escreve o firmware do ESP32, o simulador e o backend Laravel.
> **Fonte de verdade da modelagem:** `RenVia/database/*.sql`. Este contrato foi derivado deles; se houver conflito, os scripts SQL vencem e este documento deve ser corrigido.

Este documento define **o formato exato da conversa entre dispositivo e backend**. Firmware, simulador e backend podem ser desenvolvidos em paralelo desde que todos sigam o que está escrito aqui.

## Sumário

1. [Visão geral e convenções](#1-visão-geral-e-convenções)
2. [Autenticação do dispositivo](#2-autenticação-do-dispositivo)
3. [Como o backend descobre a lixeira e a organização](#3-como-o-backend-descobre-a-lixeira-e-a-organização)
4. [Erros, limites e proteções](#4-erros-limites-e-proteções)
5. [POST /api/v1/telemetria](#5-post-apiv1telemetria)
6. [POST /api/v1/eventos](#6-post-apiv1eventos)
7. [Tempo: `medido_em` e relógio não sincronizado](#7-tempo-medido_em-e-relógio-não-sincronizado)
8. [Idempotência e reenvio](#8-idempotência-e-reenvio)
9. [Dados brutos e derivados](#9-dados-brutos-e-derivados)
10. [Falha de sensor](#10-falha-de-sensor)
11. [Versionamento](#11-versionamento)
12. [Guia para o firmware](#12-guia-para-o-firmware)
13. [Guia para o simulador](#13-guia-para-o-simulador)
14. [Exemplos de teste com curl](#14-exemplos-de-teste-com-curl)
15. [Perguntas abertas](#15-perguntas-abertas)

---

## 1. Visão geral e convenções

```
ESP32 / simulador ──HTTP+JSON──▶ Laravel (/api/v1) ──▶ PostgreSQL
```

| Convenção | Regra |
|---|---|
| Formato | JSON, UTF-8. `Content-Type: application/json` |
| Nomes de campos | `snake_case`, em português, iguais aos nomes das colunas quando representam a mesma coisa (`distancia_mm`, `boot_count`). |
| Unidades | O sufixo do nome diz a unidade: `_mm` milímetros, `_c` graus Celsius, `_kg` quilogramas, `_pct` percentual, `_s` segundos, `_ms` milissegundos. |
| Datas | ISO 8601 **em UTC com sufixo `Z`**: `2026-10-10T14:30:00Z`. Nunca enviar horário local. |
| Números | Número JSON (`123`), nunca string (`"123"`). |
| Campos desconhecidos | O backend **ignora** campos que não conhece (permite firmware novo falar com backend antigo). Nunca os usa. |
| Campos desconhecidos na resposta | O dispositivo **deve ignorar** campos que não conhece (permite ao backend evoluir). |

### Resumo dos endpoints desta etapa

| Método | Caminho | Para quê |
|---|---|---|
| `POST` | `/api/v1/telemetria` | Enviar uma ou várias leituras periódicas (distância, RSSI, etc.). |
| `POST` | `/api/v1/eventos` | Enviar um evento pontual (boot, erro de sensor, etc.). |
| `GET` | `/api/v1/health` | Verificar se a API está no ar (§1.1). |
| `GET` | `/api/v1/dispositivo` | Diagnóstico: o token funciona e o dispositivo está vinculado a uma lixeira? (§1.1). |

Os endpoints de consulta (`GET /lixeiras`, `/alertas`…) **não** fazem parte deste contrato.

### 1.1 Endpoints de apoio

Acrescentados na Etapa 12. São mudança compatível (§11: novo endpoint). Nenhum dos dois grava leitura nem evento.

**`GET /api/v1/health`**

- **Autenticação:** nenhuma. Não consulta o banco; só confirma que a API responde.
- **Resposta 200:**

  ```json
  {"status": "ok"}
  ```

**`GET /api/v1/dispositivo`**

- **Autenticação:** a mesma do dispositivo (§2), com as mesmas respostas de erro: 401 `nao_autenticado`, 403 `dispositivo_inativo`, 409 `sem_instalacao_ativa` (§3).
- **Para quê:** quem monta o hardware ou configura o simulador confirma, numa só chamada, que o token funciona **e** a qual lixeira o dispositivo está vinculado.
- **Efeito colateral:** como toda requisição autenticada de dispositivo ativo, atualiza `dispositivos.ultimo_contato_em` (§5.7), inclusive quando a resposta é 409.
- **Resposta 200:**

  ```json
  {
    "dispositivo": {"id": 17, "codigo": "ESP32-001", "tipo": "real"},
    "instalacao": {"id": 4, "lixeira": {"codigo": "REN-001"}}
  }
  ```

---

## 2. Autenticação do dispositivo

O ESP32 **não é um usuário**: tem fluxo próprio, separado do login do dashboard (CLAUDE.md §9).

### 2.1 O problema

O banco guarda apenas `dispositivos.token_hash` (bcrypt). Bcrypt gera um hash diferente a cada vez (tem *salt* embutido), logo **não dá para fazer `WHERE token_hash = ?`**. O backend precisa localizar o dispositivo por outro caminho e só então comparar o token com `Hash::check`.

### 2.2 Alternativas consideradas

| | A. Token composto `id.segredo` (**recomendada**) | B. Cabeçalho extra com o código (`X-Device-Code`) | C. Coluna `token_prefix` pesquisável | D. Trocar bcrypt por SHA-256 |
|---|---|---|---|---|
| Como localiza | O token carrega o `dispositivos.id` antes do ponto. Busca por PK. | Dispositivo envia o `codigo` (ex.: `ESP32-001`). | Primeiros N caracteres do token ficam em coluna indexada. | `WHERE token_hash = sha256(token)` |
| Mudança no schema | **Nenhuma** | **Nenhuma** | Nova coluna (muda o script SQL) | Muda a decisão registrada (bcrypt) |
| Problema | Token um pouco mais longo. | `codigo` só é único **dentro da organização** (`uq_dispositivos_org_codigo`); não identifica o dispositivo sozinho. Exigiria também enviar a organização — contraria §3.9. | Vaza parte do segredo no banco; exige alterar schema. | Rápido e pesquisável, mas contraria o desenho atual. |
| Um cabeçalho só | Sim | Não (dois) | Sim | Sim |

**Recomendação: A.** Não exige alterar o schema, usa a PK (única globalmente) e mantém um cabeçalho só.

**Trade-off assumido:** `Hash::check` com bcrypt custa algumas dezenas de milissegundos de CPU por requisição. Com um envio a cada 15 min por dispositivo isso é irrelevante; o rate limit (§4.3) limita o abuso.

### 2.3 Formato exato

```
Authorization: Bearer <dispositivo_id>.<segredo>
```

Exemplo (dispositivo de `id = 17`):

```
Authorization: Bearer 17.q3F8vK2mXb9LtR7yZc1WnH4dJp0AsEu6GoIeYkVxM5w
```

- `<dispositivo_id>`: inteiro, o `dispositivos.id`.
- `<segredo>`: 32 bytes aleatórios criptograficamente seguros, codificados em base64url (43 caracteres, alfabeto `A-Z a-z 0-9 - _`, **nunca contém ponto**). Isso mantém o token inteiro abaixo do limite de 72 bytes do bcrypt.
- O separador é o **primeiro** ponto.

### 2.4 Algoritmo no backend (descrição, não código)

1. Ler o cabeçalho; sem `Bearer` ou fora do formato `<inteiro>.<segredo>` → **401**.
2. Buscar `dispositivos` por `id`. Não existe → **401**.
3. `Hash::check(segredo, token_hash)` falhou → **401**.
4. `ativo = false` → **403**.
5. Autenticado: seguir para a resolução da instalação (§3).

**Os três casos de 401 devolvem exatamente a mesma resposta**, para não revelar se um `id` existe.

**Limitação conhecida (tempo de resposta):** o **corpo** da resposta é idêntico, mas o **tempo** não. Com `id` inexistente o backend responde sem rodar bcrypt (rápido); com segredo errado, responde depois do bcrypt (dezenas de ms). Medindo o tempo, dá para descobrir se um `id` existe.

- **Decisão (Etapa 12):** não mitigar agora. O `id` não é segredo: é sequencial e faz parte do próprio token, e saber que ele existe não ajuda a adivinhar os 256 bits do segredo. A mitigação usual (rodar bcrypt contra um hash fictício quando o `id` não existe) faria **toda** requisição anônima custar um bcrypt, criando superfície de DoS enquanto não existe o rate limit por IP (§4.3).
- **Revisitar** quando o rate limit de falhas de autenticação for implementado.

### 2.5 Geração e entrega do token

- Gerado **no cadastro do dispositivo** (pelo admin, ou por seeder/comando para dispositivos simulados). Como o `id` só existe depois do `INSERT`, a ordem é: criar o registro → gerar o segredo → gravar o `token_hash` → montar `id.segredo`.
- O token completo é **exibido uma única vez**, na tela/saída do cadastro. **Nunca mais é recuperável**: o banco só tem o hash.
- Perdeu o token? Gera-se um novo (rotação); o hash antigo é substituído e o token antigo deixa de funcionar. (O endpoint/comando de rotação é de outra etapa.)
- No firmware, o token fica em arquivo de configuração **fora do Git** (ex.: `secrets.h` no `.gitignore`). Nunca commitar token.

### 2.6 HTTPS

- **Produção:** HTTPS obrigatório. O token viaja em cabeçalho e, sem TLS, qualquer pessoa na rede o lê. O backend não deve ser exposto em HTTP em produção.
- **Local/desenvolvimento:** HTTP puro é aceito (ex.: `http://192.168.0.10:8000`). Nada no contrato muda; só o esquema da URL.
- Observação para o firmware: HTTPS no ESP32 exige embutir o certificado raiz (ou o *bundle* de CAs) e consome mais RAM. Ver pergunta aberta 15.7.

---

## 3. Como o backend descobre a lixeira e a organização

O dispositivo **nunca** envia `lixeira_id`, `organizacao_id` nem `instalacao_id`. Tudo é derivado do token:

```
token → dispositivo → instalação ativa → lixeira → organização
        (dispositivos)  (encerrada_em IS NULL)  (lixeiras)  (organizacoes)
```

1. O token identifica o `dispositivo` (§2).
2. A **instalação ativa** do dispositivo é a linha de `instalacoes` com `dispositivo_id = X AND encerrada_em IS NULL`. O índice parcial `uq_instalacoes_dispositivo_ativo` garante no máximo uma.
3. A instalação aponta a `lixeira` (altura útil, zona morta, intervalo de envio) e guarda a calibração de peso.
4. A organização vem do dispositivo/lixeira. Para o dispositivo é só contexto interno; **nada disso aparece no payload**.

### Dispositivo sem instalação ativa

Dispositivo autenticado e ativo, mas sem instalação ativa (nunca instalado, ou instalação encerrada):

- **HTTP 409** `sem_instalacao_ativa`
- Mensagem: `"O dispositivo não tem instalação ativa em nenhuma lixeira. Peça ao administrador para vinculá-lo a uma lixeira."`
- Nada é gravado (exceto `ultimo_contato_em`, ver §5.7).
- O dispositivo deve **guardar os dados e tentar de novo mais tarde** (§12.3). A situação é temporária e se resolve do lado do backend.

---

## 4. Erros, limites e proteções

### 4.1 Formato único de erro

**Todo** erro de **toda** rota da API usa este formato, sem exceção (inclusive 404, 405, 429 e 500):

```json
{
  "erro": {
    "codigo": "validacao_falhou",
    "mensagem": "Texto legível por humanos, em português.",
    "detalhes": {}
  }
}
```

| Campo | Descrição |
|---|---|
| `erro.codigo` | Identificador estável em `snake_case`. **O firmware deve decidir por este campo (e pelo status HTTP), nunca pelo texto.** |
| `erro.mensagem` | Texto para humanos/logs. Pode mudar sem aviso. |
| `erro.detalhes` | Objeto. Vazio quando não há nada a detalhar. Em erros de validação: `{ "campo": ["motivo", ...] }`. |

> **Nota para o backend:** o formato padrão de erros do Laravel é diferente (`message`/`errors`). Será preciso customizar o tratamento de exceções para que a API inteira devolva o formato acima. Também é necessário forçar resposta JSON mesmo que o cliente esqueça `Accept: application/json`.

### 4.2 Tabela geral de códigos HTTP

| HTTP | `erro.codigo` | Quando | O dispositivo deve… |
|---|---|---|---|
| **200** | — | Telemetria processada (ler `resultados[]`, ver §5.5). | Ler o resultado de cada item. |
| **201** | — | Evento registrado. | Considerar enviado. |
| **400** | `json_invalido` | Corpo não é JSON válido ou está vazio. | **Não** reenviar igual; é bug do firmware. |
| **401** | `nao_autenticado` | Cabeçalho ausente/malformado, dispositivo inexistente ou token errado (resposta idêntica nos três casos). | Parar de enviar; **manter** os dados; tentar de novo em intervalo longo (ex.: 1 h). Requer ação humana. |
| **403** | `dispositivo_inativo` | Dispositivo existe, token certo, mas `ativo = false`. | Igual ao 401. |
| **404** | `rota_nao_encontrada` | URL errada. | Bug de configuração. Não reenviar. |
| **405** | `metodo_nao_permitido` | Método não aceito pela rota (ex.: `GET` em `/telemetria`). | Bug do firmware. |
| **409** | `sem_instalacao_ativa` | Dispositivo sem instalação ativa (§3). | **Manter** os dados; tentar de novo com *backoff* longo. |
| **413** | `corpo_grande_demais` | Corpo acima de 16 KB. | Enviar menos itens por lote. |
| **415** | `tipo_nao_suportado` | `Content-Type` diferente de `application/json`. | Bug do firmware. |
| **422** | `validacao_falhou` | JSON válido, mas o **envelope** (ou o evento) viola o contrato. | **Não** reenviar igual; é bug do firmware. |
| **429** | `limite_excedido` | Rate limit (§4.3). Cabeçalho `Retry-After: <segundos>`. | Esperar `Retry-After`; manter dados. |
| **500** | `erro_interno` | Falha inesperada no backend. | Tentar de novo com *backoff*. |
| **503** | `indisponivel` | Backend/banco temporariamente fora. | Tentar de novo com *backoff*. |

**Códigos de erro por item** (dentro de um **200** da telemetria, em `resultados[].erro.codigo`, ver §5.5). Em todos eles o item tem `status: "rejeitada"`, que é final: remover da fila e registrar em log.

| `erro.codigo` | Quando | De quem é o problema |
|---|---|---|
| `validacao_falhou` | Campo ausente, de tipo errado ou fora da faixa (§5.3); `medido_em` fora do formato; nenhum ou os dois entre `medido_em` e `uptime_ms`; `uptime_ms` sem `uptime_envio_ms`; `uptime_ms > uptime_envio_ms` (§5.10). | Do dado enviado (bug do firmware). |
| `tempo_invalido` | O instante final da medição está fora da faixa de plausibilidade do tipo do dispositivo (§7.2). | Do relógio do dispositivo. |
| `erro_persistencia` | (Etapa 14) O dado passou em todas as validações, mas o banco recusou a gravação. `detalhes` vem vazio. | **Do backend**, não do dado. O backend registra o item completo em log de nível `error`, para recuperação manual. |

> **Por que `erro_persistencia` não é 500 (Etapa 14).** Se o banco recusar um valor que a validação deixou passar, é um bug determinístico do backend: responder 500 faria o dispositivo reenviar o mesmo lote para sempre e a fila nunca drenaria. Por isso, quando o banco recusa o lote por causa dos dados (SQLSTATE classe 22 ou 23), o backend tenta item a item: os válidos são gravados e só o problemático volta como `erro_persistencia`. Falhas que não vêm dos dados (conexão, deadlock) continuam sendo 500.

**Regra de ouro para o firmware:**

- **2xx** → a requisição foi entendida e processada; **não reenviar**.
- **4xx (exceto 409 e 429)** → o problema é o que foi enviado; reenviar igual **nunca** vai funcionar.
- **409, 429, 5xx, timeout, sem rede** → o problema não está nos dados; **guardar e tentar de novo**.

### 4.3 Limites

| Proteção | Valor proposto | Observação |
|---|---|---|
| Rate limit por dispositivo | **10 requisições/minuto** (chave = `dispositivo_id`, aplicado após autenticar) | Com lote de até 50 itens permite escoar até 500 leituras/min — muito acima do necessário (1 leitura a cada 15 min por padrão). |
| Rate limit para falhas de autenticação | **20 requisições/minuto por IP** | Protege contra tentativa de adivinhar token. |
| Tamanho máximo do corpo | **16 KB** | Um item de telemetria completo tem ~250 bytes; 50 itens ≈ 12 KB. |
| Itens por lote | **1 a 50** | Ver §5.4. |
| Payload de evento | até **2 KB** (campo `payload`) | Evita lixo no JSONB. |
| Timeout sugerido no cliente | **10 s** | Passou disso, tratar como falha de rede e reenviar (seguro por causa da idempotência, §8). |

**Como foi implementado (Etapa 14):**

- **Rate limit por dispositivo:** um único balde de 10/min por `dispositivo_id`, **compartilhado por todas as rotas de dispositivo** (`GET /dispositivo`, `POST /telemetria` e, no futuro, `POST /eventos`). Roda depois da autenticação: requisições com token inválido não consomem o balde do dispositivo. Toda requisição autenticada conta, inclusive as que terminam em 400/413/415/422.
- **Rate limit para falhas de autenticação (por IP): ainda não implementado.** Vários ESP32 atrás do mesmo NAT compartilham o IP, e antes de autenticar não dá para saber quem vai falhar: um aparelho com token antigo poderia bloquear os saudáveis da mesma rede. Fica para uma etapa própria, junto com a mitigação de tempo do §2.4.
- **Tamanho do corpo:** "acima de 16 KB" = mais de **16384 bytes** do corpo recebido. Exatamente 16384 bytes é aceito.

### 4.4 Payload malformado

| Situação | Resposta |
|---|---|
| Corpo vazio (ou só espaços) ou JSON quebrado | 400 `json_invalido` |
| Corpo > 16 KB | 413 `corpo_grande_demais` |
| `Content-Type` errado | 415 `tipo_nao_suportado`. O media type precisa ser exatamente `application/json`; parâmetros como `; charset=utf-8` são aceitos, variantes como `application/vnd.x+json` não (Etapa 14). |
| JSON válido mas envelope inválido (ex.: `leituras` ausente, vazio, com mais de 50 itens, ou não é array) | 422 `validacao_falhou` |
| **Item** de telemetria inválido dentro de um lote válido | **200**, com aquele item marcado `rejeitada` (§5.5). Os demais itens seguem normalmente. |
| Evento com campo inválido | 422 `validacao_falhou` |

**Ordem das checagens (Etapa 14):** autenticação (401/403/409) → rate limit (429) → `Content-Type` (415) → tamanho (413) → JSON (400) → envelope (422). Um corpo ruim com token inválido responde 401.

Exemplo de 422:

```json
{
  "erro": {
    "codigo": "validacao_falhou",
    "mensagem": "Os dados enviados são inválidos.",
    "detalhes": {
      "tipo": ["O valor 'alarme' não é um tipo de evento válido."]
    }
  }
}
```

---

## 5. POST /api/v1/telemetria

Envia **de 1 a 50 leituras** de uma vez. Uma leitura é o resultado de um ciclo de medição.

### 5.1 Cabeçalhos

| Cabeçalho | Obrigatório | Valor |
|---|---|---|
| `Authorization` | Sim | `Bearer <dispositivo_id>.<segredo>` (§2.3) |
| `Content-Type` | Sim | `application/json` |
| `Accept` | Recomendado | `application/json` |

### 5.2 Decisão: lote, sempre

O corpo **sempre** carrega um array `leituras`, mesmo com uma só leitura. Justificativa (decisão completa em §15.3):

- **Um formato só.** O firmware não precisa de dois caminhos de código (um para "tempo real", outro para "recuperação após queda de Wi-Fi").
- **Store-and-forward** fica simples: o ESP32 acumula e manda tudo de uma vez ao reconectar, em vez de dezenas de requisições (cada uma com *handshake*, e possivelmente TLS).
- **Falha parcial resolvida pela idempotência:** cada item é independente; o resultado vem por item (§5.5).

### 5.3 Corpo da requisição

#### Envelope

| Campo | Tipo | Unidade | Obrig. | Descrição |
|---|---|---|---|---|
| `firmware` | string (1–32) | — | Não | Versão do firmware (ex.: `"0.3.1"`). Se enviado, o backend atualiza `dispositivos.firmware`. **Não** é gravado nas leituras. |
| `uptime_envio_ms` | inteiro ≥ 0 | ms | Condicional | Tempo desde o boot, **lido no instante do envio**. Obrigatório **se** algum item usar `uptime_ms` em vez de `medido_em` (§7). |
| `leituras` | array (1–50) | — | **Sim** | Lista de leituras. |

#### Cada item de `leituras[]`

| Campo | Tipo | Unidade | Obrig. | Valores aceitos | Descrição |
|---|---|---|---|---|---|
| `boot_count` | inteiro | — | **Sim** | ≥ 1 | Contador de inicializações guardado na NVS do ESP32, incrementado a cada boot. Identifica **em qual boot** a leitura foi feita. Primeiro boot = 1. |
| `sequencia` | inteiro | — | **Sim** | ≥ 0 | Número da leitura dentro do boot atual. Começa em 0 a cada boot e só cresce. |
| `distancia_mm` | inteiro | mm | **Sim** | 0 a 10000 | Distância **bruta** do HC-SR04 até a superfície do lixo. Sem tratamento. Se o sensor falhou, **não** envie a leitura (§10). |
| `rssi` | inteiro | dBm | **Sim** | −127 a 0 | Intensidade do sinal Wi-Fi no momento da leitura. Número negativo (ex.: −67). Quanto mais perto de 0, melhor. |
| `medido_em` | string ISO 8601 UTC | — | Um dos dois | `...Z` | Momento da medição, pelo relógio do dispositivo. Ver §7. |
| `uptime_ms` | inteiro ≥ 0 | ms | Um dos dois | — | Alternativa a `medido_em`: tempo desde o boot no instante da medição. Ver §7. |
| `distancia_desvio_mm` | inteiro | mm | Não | 0 a 32767 | Dispersão das amostras de distância no ciclo. Omitir se o firmware não calcula. |
| `leituras_rejeitadas` | inteiro | — | Não | 0 a 32767 | Quantas amostras de distância o firmware descartou no ciclo. **Omitido = 0** (default do banco). |
| `peso_raw` | inteiro | contagens | Não | −2³¹ a 2³¹−1 | Valor **bruto** do HX711. Omitir se não há módulo de peso (ou se falhou). |
| `temperatura_c` | número | °C | Não | −55,0 a 125,0 | Temperatura do DS18B20, 1 casa decimal (mais casas são arredondadas). Omitir se não há sensor, ou se falhou. **Nunca** enviar os valores de erro do DS18B20 (−127 e 85,0). |

**Esclarecimentos (Etapa 14):**

- **Limites superiores de `boot_count` e `sequencia`:** ambos vão até **2147483647**, o maior valor da coluna `INTEGER`. A tabela acima só dizia ≥ 1 e ≥ 0; o limite superior aperta a validação, mas um valor maior nunca poderia ser gravado. Como ainda não existe firmware em campo, não há incompatibilidade real. Pelo mesmo motivo, `peso_raw` vai de −2147483648 a 2147483647, e `distancia_desvio_mm` e `leituras_rejeitadas` até 32767 (`SMALLINT`).
- **Números:** precisam ser número JSON. `"412"` (texto), `true` e `41.5` num campo inteiro são rejeitados.
- **Opcional é omitir, não enviar `null`:** um campo opcional presente com `null` (ex.: `"peso_raw": null`) é rejeitado como valor inválido. No envelope, `"firmware": null` ou `""` dá 422.
- **`medido_em`:** aceita frações de segundo de 1 a 6 dígitos (`2026-10-10T14:30:00.123Z`), que são preservadas no banco. Qualquer sufixo diferente de `Z` é rejeitado com `validacao_falhou`, inclusive `+00:00` e `-03:00`, assim como data sem fuso ou data inexistente (`2026-02-30`). Afrouxar essa regra depois é compatível com `/v1` (§11); apertá-la não seria.

**Como a obrigatoriedade foi derivada (`06_leituras.sql`):**

| Coluna | Nullability / default no banco | No payload |
|---|---|---|
| `instalacao_id` | NOT NULL | Backend resolve (§3) |
| `medido_em` | NOT NULL | Obrigatório (direto ou via `uptime_ms`) |
| `recebido_em` | NOT NULL DEFAULT NOW() | Backend preenche. Dispositivo não envia |
| `boot_count` | NOT NULL | **Obrigatório** |
| `sequencia` | NOT NULL | **Obrigatório** |
| `distancia_mm` | NOT NULL | **Obrigatório** |
| `distancia_desvio_mm` | NULL | Opcional |
| `leituras_rejeitadas` | NOT NULL DEFAULT 0 | Opcional (omitido = 0) |
| `peso_raw` | NULL | Opcional |
| `temperatura_c` | NULL | Opcional |
| `rssi` | NOT NULL | **Obrigatório** |
| `ocupacao_pct` | NOT NULL | Backend calcula. Dispositivo **não** envia |
| `peso_kg` | NULL | Backend calcula. Dispositivo **não** envia |

#### Payload MÍNIMO do MVP (só HC-SR04)

Uma leitura, relógio sincronizado:

```json
{
  "leituras": [
    {
      "boot_count": 3,
      "sequencia": 0,
      "medido_em": "2026-10-10T14:30:00Z",
      "distancia_mm": 412,
      "rssi": -67
    }
  ]
}
```

Os **cinco** campos acima (`boot_count`, `sequencia`, `medido_em`, `distancia_mm`, `rssi`) são o mínimo absoluto. Sem relógio sincronizado, trocar `medido_em` por `uptime_ms` e acrescentar `uptime_envio_ms` no envelope (§7.3).

#### Payload COMPLETO (todos os sensores, com lote)

```json
{
  "firmware": "0.3.1",
  "leituras": [
    {
      "boot_count": 3,
      "sequencia": 41,
      "medido_em": "2026-10-10T14:15:00Z",
      "distancia_mm": 398,
      "distancia_desvio_mm": 4,
      "leituras_rejeitadas": 1,
      "peso_raw": 84213,
      "temperatura_c": 27.4,
      "rssi": -69
    },
    {
      "boot_count": 3,
      "sequencia": 42,
      "medido_em": "2026-10-10T14:30:00Z",
      "distancia_mm": 392,
      "distancia_desvio_mm": 3,
      "leituras_rejeitadas": 0,
      "peso_raw": 84977,
      "temperatura_c": 27.6,
      "rssi": -67
    }
  ]
}
```

Repare: **não há** `ocupacao_pct`, `peso_kg`, `lixeira_id`, `organizacao_id` nem `firmware` dentro dos itens.

### 5.4 Limite de itens e ordem

- Mínimo 1, **máximo 50** itens por requisição. O firmware deve enviar a fila em fatias de até 50.
- O backend processa os itens em ordem crescente de `medido_em` (relevante para o cálculo de alertas com histerese). A resposta devolve os resultados **na ordem original do envio** (`indice`).
- Cada item é processado de forma **independente**: um item rejeitado não impede os outros.
- **Mesma chave duas vezes no mesmo lote** (Etapa 14): a primeira ocorrência **válida**, na ordem de envio, é a que segue para o banco; as demais voltam como `duplicada`. Uma ocorrência rejeitada não conta.
- O instante de recebimento é um só por requisição: todos os itens do lote gravam o mesmo `recebido_em`, que também é o devolvido na resposta.
- **Leituras fora de ordem / retroativas:** um lote pode conter leituras **mais antigas que a última já gravada** (store-and-forward após uma queda longa de rede). Elas são **armazenadas normalmente** no histórico (desde que passem na plausibilidade, §7.2).
- **Efeito das retroativas sobre os alertas (decidido na Etapa 17, regra "c"):** a **fronteira** é o maior instante já conhecido **da lixeira** antes do lote: o maior `medido_em` de leitura (todas as instalações dela) **ou** a maior `ocorrida_em` de **coleta**, o que for mais recente (a coleta entra desde a Etapa 34). Só as leituras `aceita` com `medido_em` **posterior** à fronteira avaliam alertas; as demais são gravadas, mas não abrem nem fecham alerta, e nenhum alerta já gravado é reescrito.
  - Exemplo: a lixeira está em 40 % e chega um lote com leituras de 95 % de 3 horas atrás → as leituras ficam no histórico e nenhum alerta abre (a realidade já está em 40 %).
  - Exemplo: uma fila de 6 h descarregada depois de uma queda de rede, toda posterior à fronteira → é avaliada normalmente, em ordem, e pode gerar alertas abertos e fechados no passado.
  - Limite aceito: um episódio que aconteceu inteiro antes da fronteira não vira alerta. Continua visível na série histórica.
  - Detalhe das regras de alerta (UMA leitura abre e UMA fecha desde a Etapa 34, histerese, fronteira temporal): `CLAUDE.md` §12.1.

### 5.5 Resposta de sucesso — HTTP 200

**200 significa "a requisição foi entendida e processada"**, não "todos os itens foram gravados". O dispositivo **deve** ler `resultados[]`.

```json
{
  "resumo": { "recebidas": 3, "aceitas": 1, "duplicadas": 1, "rejeitadas": 1 },
  "resultados": [
    { "indice": 0, "boot_count": 3, "sequencia": 41, "status": "aceita" },
    { "indice": 1, "boot_count": 3, "sequencia": 42, "status": "duplicada" },
    {
      "indice": 2, "boot_count": 3, "sequencia": 43, "status": "rejeitada",
      "erro": {
        "codigo": "validacao_falhou",
        "mensagem": "Os dados desta leitura são inválidos.",
        "detalhes": { "distancia_mm": ["O campo distancia_mm deve ser um inteiro maior ou igual a 0."] }
      }
    }
  ],
  "configuracao": { "intervalo_envio_s": 900 },
  "recebido_em": "2026-10-10T14:31:02Z"
}
```

| `status` do item | Significado | Gravou? | O dispositivo deve… |
|---|---|---|---|
| `aceita` | Leitura nova, gravada. | Sim | Remover da fila. |
| `duplicada` | Já existia uma leitura com a mesma chave `(instalação, boot_count, sequencia)`. **Não é erro.** O registro original foi preservado (inclusive o `recebido_em` original). | Não (já existia) | **Remover da fila**, exatamente como `aceita`. |
| `rejeitada` | Item inválido; nunca será aceito como está. | Não | **Remover da fila** e registrar o erro em log (bug do firmware). **Não reenviar.** |

**Os três status são finais.** Nenhum deles justifica reenvio.

Campos da resposta:

| Campo | Descrição |
|---|---|
| `resumo` | Contagens. `recebidas = aceitas + duplicadas + rejeitadas`. |
| `resultados[]` | Um por item enviado, na mesma ordem. `indice` começa em 0. `boot_count` e `sequencia` repetem o que foi enviado; num item rejeitado em que o valor falta ou não é inteiro, vêm como `null` (Etapa 14). `erro` só aparece em item `rejeitada`; códigos possíveis no §4.2. |
| `configuracao.intervalo_envio_s` | Intervalo de envio configurado para a lixeira (§5.8). |
| `recebido_em` | Hora do servidor (UTC) em que a requisição foi recebida. Informação para diagnóstico; o contrato **não** define o que o firmware faz com ela (§7.5). |

### 5.6 Por que duplicata é 200 e não 409

A dúvida clássica: "se a leitura já existe, não seria 409 Conflict?". Não: o firmware segue a regra "4xx = problema nos dados, não reenvie" e "409 = tente depois" (§4.2). Se uma duplicata voltasse como 4xx, o ESP32 poderia (a) reenviar para sempre ou (b) descartar achando que falhou. A duplicata é **sucesso**: a leitura está no banco, que era o objetivo. O caso típico: o ESP32 enviou, o backend gravou, mas a **resposta se perdeu**; o ESP32 reenvia e precisa receber "tudo certo".

### 5.7 O que a requisição atualiza no dispositivo

Estes campos atualizam a tabela **`dispositivos`**, não `leituras`:

| Campo | De onde vem | Atualiza | Quando |
|---|---|---|---|
| `firmware` (envelope) | Payload | `dispositivos.firmware` | Se enviado e diferente do atual. |
| `rssi` | `rssi` da leitura **aceita** de maior `medido_em` do lote, **somente se** ela for mais recente que a mais recente já conhecida do dispositivo (regra abaixo) | `dispositivos.rssi` | Só quando essa condição se cumpre. Leitura `duplicada` ou `rejeitada` nunca atualiza. |
| `ultimo_contato_em` | **Relógio do servidor** (`now()`), **não** do dispositivo | `dispositivos.ultimo_contato_em` | Em toda requisição autenticada de dispositivo ativo (inclui 409, 422 e eventos): provar que o dispositivo está vivo é útil mesmo que os dados não sejam aceitos. |

**`rssi` existe em dois lugares com significados diferentes:**

- `leituras.rssi` = **histórico**: o sinal no momento de **cada** leitura (série temporal para analisar a qualidade do Wi-Fi ao longo do tempo).
- `dispositivos.rssi` = **snapshot da medição válida mais recente conhecida** daquele dispositivo. **Não é, necessariamente, o sinal neste exato instante**: é o `rssi` da leitura mais recente que o servidor conhece, que pode ter alguns minutos (ou mais, se o dispositivo está offline).

Não são redundantes. O dispositivo envia **um** `rssi` por leitura; o backend decide o que vai para cada lugar.

**Regra de atualização de `dispositivos.rssi`** (evita que leituras retroativas de um store-and-forward, após queda longa de rede, sobrescrevam um valor mais novo com um antigo):

1. `dispositivos.rssi` só é atualizado quando a leitura aceita é **mais recente** (`medido_em` maior) que a **mais recente já conhecida para aquele dispositivo**.
2. **"Já conhecida para o dispositivo" inclui o histórico de todas as instalações do dispositivo**, não só a atual. `dispositivos.rssi` pertence ao **dispositivo**; trocar o ESP32 de lixeira cria uma instalação nova, e comparar apenas dentro da instalação atual ignoraria as leituras anteriores desse mesmo aparelho. A referência é, portanto, o maior `medido_em` entre as leituras de **todas** as instalações com aquele `dispositivo_id` (via `instalacoes`).
3. Se `dispositivos.rssi` ainda é `NULL` (primeira comunicação), a primeira leitura aceita o preenche.
4. Dentro de um mesmo lote, vale a leitura de maior `medido_em`, sujeita à condição do item 1.
5. **Não são criadas colunas novas** para isso: a referência sai das próprias `leituras`.

**`dispositivos.ultimo_contato_em`** representa a **última comunicação recebida pelo servidor** (relógio do servidor, `now()`). Atualiza em **toda requisição autenticada de dispositivo ativo**, sem comparação de tempo com o conteúdo enviado. Por isso é independente do `rssi`: um lote só com leituras antigas atualiza o contato, mas não o `rssi`.

> **Nota para a implementação (concorrência):** duas requisições simultâneas do mesmo dispositivo podem **ambas concluir** que trazem a leitura mais recente e a última a gravar sobrescrever a mais nova. Evitar isso é responsabilidade da etapa de implementação da telemetria (por exemplo, atualização condicional atômica). Este contrato apenas fixa a regra de negócio.
>
> **Resolvido na Etapa 14:** `dispositivos` não guarda o instante do `rssi`, então não há UPDATE condicional atômico possível sem mudar o schema. A gravação trava a linha do dispositivo (`SELECT … FOR UPDATE`) numa transação curta: lock → maior `medido_em` conhecido → INSERT → `rssi`/`firmware` → commit. Requisições do mesmo dispositivo ficam serializadas; uma requisição concorrente com as mesmas leituras espera o commit e as recebe como `duplicada`. Toda a validação acontece **antes** de abrir a transação, para o lock durar o mínimo. Empate de `medido_em` entre as aceitas do lote: vale a última processada. `rssi` e `firmware` não alteram `updated_at` (são estado de comunicação, como `ultimo_contato_em`).

`ultimo_contato_em` é usado para derivar online/offline (CLAUDE.md §10.2): **não existe booleano de online/offline** no banco nem na resposta.

### 5.8 Configuração na resposta (`configuracao`)

A resposta devolve `configuracao.intervalo_envio_s`, vindo de `lixeiras.intervalo_envio_s` da lixeira da instalação ativa.

- **Benefício:** mudar a frequência de envio de uma lixeira (ex.: de 15 min para 5 min durante um teste) **sem regravar o firmware**.
- **Recomendação:** devolver **apenas** `intervalo_envio_s` agora. Os limiares (`limiar_atencao`, `limiar_critico`, `histerese_pct`) **não** devem ser devolvidos: o alerta é calculado no backend, o dispositivo não tem uso para eles, e expô-los só criaria acoplamento.
- É um campo **aditivo**: firmware que o ignore continua funcionando (compatível, §11). O firmware que o usar deve manter um valor padrão local caso o campo falte, e ignorar valores abaixo de 10 s (proteção contra configuração absurda).
- O que o firmware faz exatamente com o valor (quando aplica, se persiste na NVS) é decisão de firmware, fora deste contrato. Ver pergunta aberta 15.4.

### 5.9 Respostas de erro (requisição inteira)

Aplicam-se os códigos da tabela §4.2: `400, 401, 403, 409, 413, 415, 422, 429, 500, 503`. Exemplo de 409:

```json
{
  "erro": {
    "codigo": "sem_instalacao_ativa",
    "mensagem": "O dispositivo não tem instalação ativa em nenhuma lixeira. Peça ao administrador para vinculá-lo a uma lixeira.",
    "detalhes": {}
  }
}
```

Exemplo de 401:

```json
{
  "erro": {
    "codigo": "nao_autenticado",
    "mensagem": "Token ausente ou inválido.",
    "detalhes": {}
  }
}
```

### 5.10 Validações por item (referência para o backend)

Um item é `rejeitada` (com `codigo` `validacao_falhou` ou `tempo_invalido`) quando:

- falta `boot_count`, `sequencia`, `distancia_mm` ou `rssi`, ou há valor fora das faixas da tabela do §5.3;
- não vem **nem** `medido_em` **nem** `uptime_ms`, ou vêm **os dois** (ambiguidade);
- `uptime_ms` sem `uptime_envio_ms` no envelope;
- `uptime_ms > uptime_envio_ms` (a medição não pode ser depois do envio);
- a data resultante falha na checagem de plausibilidade (§7.2).

Os quatro primeiros casos usam `validacao_falhou`; só o último usa `tempo_invalido` (Etapa 14). Um item que não é objeto JSON (ex.: `"leituras": [42]`) também é `rejeitada` com `validacao_falhou`; o envelope continua válido.

---

## 6. POST /api/v1/eventos

Registra **um** evento pontual (algo que aconteceu), separado da telemetria periódica (algo que foi medido).

**Um evento por requisição** (sem lote). Eventos são raros e o formato simples compensa. O envio em lote pode ser adicionado depois como mudança compatível (§11).

### 6.1 Cabeçalhos e autenticação

Idênticos à telemetria (§5.1 e §2). Mesma resolução de instalação (§3), mesmos erros 401/403/409.

### 6.2 Corpo da requisição

| Campo | Tipo | Obrig. | Descrição |
|---|---|---|---|
| `tipo` | string | **Sim** | Um de: `boot`, `rfid_lido`, `aproximacao_pir`, `tampa_aberta`, `erro_sensor`, `wifi_reconectado` (CHECK `chk_eventos_tipo`). |
| `ocorrido_em` | string ISO 8601 UTC | Um dos dois | Momento do evento, pelo relógio do dispositivo. |
| `uptime_ms` | inteiro ≥ 0 | Um dos dois | Alternativa: tempo desde o boot no instante do evento. |
| `uptime_envio_ms` | inteiro ≥ 0 | Condicional | Tempo desde o boot no instante do envio. Obrigatório se usar `uptime_ms`. |
| `payload` | objeto JSON | Não | Dados específicos do tipo. **Omitido = `{}`** (default do banco). **Precisa ser objeto** (CHECK `chk_eventos_payload_objeto`): `[]`, `"texto"`, `42` e `null` são rejeitados com 422. Máx. 2 KB. |

As regras de `ocorrido_em` / `uptime_ms` são as mesmas de `medido_em` (§7). `firmware` **não** existe aqui: o firmware viaja no evento `boot` (dentro de `payload`) e na telemetria.

O backend **não valida o conteúdo** de `payload` além de ser objeto e caber em 2 KB. Os campos abaixo são **sugeridos** (convenção do projeto), para que dashboard e firmware falem a mesma língua.

### 6.3 Exemplos de `payload` por tipo

**`boot`** — o dispositivo (re)iniciou. Enviar logo após conectar.

```json
{
  "tipo": "boot",
  "ocorrido_em": "2026-10-10T14:00:05Z",
  "payload": {
    "boot_count": 3,
    "firmware": "0.3.1",
    "motivo_reset": "power_on",
    "relogio_sincronizado": true,
    "fonte_relogio": "ntp"
  }
}
```
`motivo_reset` sugerido: `power_on`, `watchdog`, `brownout`, `software`, `desconhecido`.

`relogio_sincronizado` (booleano) e `fonte_relogio` (`ntp`, `rtc` ou `nenhum`) informam **somente o estado do relógio no instante da inicialização**. Eles **não** descrevem o relógio ao longo do boot: o relógio pode ser sincronizado depois, sem reiniciar (ver §7.4). Exemplo de dispositivo que sobe sem hora confiável:

```json
{
  "tipo": "boot",
  "uptime_ms": 1800,
  "uptime_envio_ms": 1800,
  "payload": {
    "boot_count": 4,
    "firmware": "0.3.1",
    "motivo_reset": "power_on",
    "relogio_sincronizado": false,
    "fonte_relogio": "nenhum"
  }
}
```

**`rfid_lido`** — um cartão foi lido.

```json
{
  "tipo": "rfid_lido",
  "ocorrido_em": "2026-10-10T15:02:11Z",
  "payload": { "uid": "04A3B2C1" }
}
```
> O UID identifica uma pessoa/cartão. Ver pergunta aberta 15.8 (privacidade).

**`aproximacao_pir`** — o sensor de presença detectou alguém.

```json
{
  "tipo": "aproximacao_pir",
  "ocorrido_em": "2026-10-10T15:02:09Z",
  "payload": { "duracao_ms": 3200 }
}
```

**`tampa_aberta`** — a tampa foi aberta.

```json
{
  "tipo": "tampa_aberta",
  "ocorrido_em": "2026-10-10T15:02:14Z",
  "payload": { "duracao_s": 12 }
}
```

**`erro_sensor`** — um sensor falhou (ver §10).

```json
{
  "tipo": "erro_sensor",
  "ocorrido_em": "2026-10-10T14:45:00Z",
  "payload": {
    "sensor": "hc_sr04",
    "codigo": "timeout_eco",
    "tentativas": 3,
    "boot_count": 3,
    "sequencia": 44
  }
}
```
`sensor` sugerido: `hc_sr04`, `hx711`, `ds18b20`. `codigo` sugerido: `timeout_eco`, `fora_de_faixa`, `nao_responde`, `valor_invalido`. `boot_count`/`sequencia` indicam qual ciclo de medição falhou.

**`wifi_reconectado`** — o Wi-Fi caiu e voltou.

```json
{
  "tipo": "wifi_reconectado",
  "ocorrido_em": "2026-10-10T14:52:30Z",
  "payload": { "indisponivel_s": 420, "rssi": -72 }
}
```

### 6.4 Resposta de sucesso — HTTP 201

```json
{
  "evento": {
    "id": 9001,
    "tipo": "boot",
    "ocorrido_em": "2026-10-10T14:00:05Z",
    "recebido_em": "2026-10-10T14:00:06Z"
  }
}
```

### 6.5 Erros

Mesma tabela do §4.2. Os específicos: **422** para `tipo` inexistente, `payload` que não é objeto, `payload` grande demais, ou tempo inválido.

```json
{
  "erro": {
    "codigo": "validacao_falhou",
    "mensagem": "Os dados enviados são inválidos.",
    "detalhes": { "payload": ["O payload deve ser um objeto JSON."] }
  }
}
```

### 6.5.1 Implementação (Etapa 20)

O endpoint está implementado (`EventoController` → `EventoRequest` → `EventoService`). Pontos decididos na implementação:

- **Mesmo grupo e mesmo balde da telemetria:** autenticação, 401/403/409, `ultimo_contato_em` e 400/413/415 iguais aos do §5. O limite de **10 requisições por minuto por dispositivo vale para as duas rotas juntas**: um `boot` mais uma fila de telemetria descarregada no mesmo minuto podem dar 429. Trate pelo `Retry-After` (§12.3).
- **Tempo:** a mesma regra de `medido_em` (`RegraDeTempo`, compartilhada com a telemetria). Erro estrutural é `validacao_falhou`; fora da faixa (§7.2) é **422 `tempo_invalido`**, com o campo (`ocorrido_em` ou `uptime_ms`) em `detalhes`.
- **`payload`:** conferido no **corpo cru**, porque o PHP decodifica `{}` e `[]` para o mesmo array vazio. `{}` é aceito; `[]`, lista, texto, número, booleano e `null` dão 422. Os **2 KB** são medidos no JSON compacto gravado no banco. O caractere `\u0000` dá 422, porque o `jsonb` do PostgreSQL não o guarda. O `jsonb` não preserva a ordem das chaves.
- **`boot` não atualiza `dispositivos.firmware`:** a telemetria é a única fonte (§5.7).
- **`rfid_lido` só é registrado:** não cria coleta (RFID fora do MVP). Um backfill futuro pode criá-las a partir destes eventos; `coletas.evento_id` é UNIQUE.
- A resposta traz `ocorrido_em` e `recebido_em` sem fração (como o `recebido_em` da telemetria); o banco guarda microssegundos.

### 6.6 Eventos não têm idempotência: é um problema?

A tabela `eventos` **não tem** chave única de idempotência. Se o ESP32 enviar, o backend gravar e a resposta se perder, o reenvio cria **um segundo registro idêntico**.

**Avaliação:** para a maioria dos tipos o problema é **pequeno e aceitável**. Para `rfid_lido` **não é**:

- `boot`, `wifi_reconectado`, `aproximacao_pir`, `tampa_aberta` e `erro_sensor` são informativos e **não alimentam cálculos críticos** (o alerta de ocupação vem da telemetria, que é idempotente). Uma duplicata deixa um contador +1 em casos raros, sem quebrar regra de negócio.
- **`rfid_lido` gera uma `coleta`** (origem `rfid`). Como `coletas.evento_id` é UNIQUE, **dois eventos duplicados gerariam duas coletas** para o mesmo esvaziamento físico, corrompendo a contagem de coletas, o tempo médio entre coletas e a comparação entre coleta fixa e coleta por demanda. O UNIQUE não protege aqui: cada evento duplicado tem um `id` diferente.
- A duplicidade só ocorre na janela rara "resposta perdida", mas, no caso do RFID, o efeito dela é grave.

**Recomendação:**

1. **Eventos em geral:** aceitar duplicatas. O firmware deve tentar de novo **só** em timeout/5xx, nunca após um 201. **Não** deduplicar o *evento* heuristicamente (tipo+tempo+payload): com `uptime_ms` o `ocorrido_em` é recalculado a cada tentativa, então a comparação falharia justamente quando mais importa.
2. **`rfid_lido`: deduplicar no nível da COLETA, não do evento.**
   - O evento duplicado **continua sendo registrado normalmente** (a tabela `eventos` permanece como registro fiel do que chegou).
   - O backend **não cria uma segunda coleta** se já existir uma coleta para a **mesma lixeira** e a **mesma tag** (`tag_rfid_uid`) dentro de uma **janela curta**. Valor inicial sugerido: **60 segundos**.
   - A janela compara o `ocorrido_em` do evento novo com o `ocorrida_em` da coleta já gravada: tempo do mundo físico, não de chegada. Dois eventos do mesmo esvaziamento têm `ocorrido_em` próximos mesmo chegando com horas de diferença.
   - Se o payload de `rfid_lido` não trouxer `uid`, o evento é registrado normalmente, mas **nenhuma coleta é criada** (`coletas` exige `tag_rfid_uid` quando `origem = 'rfid'`).
3. **Essa janela é uma HEURÍSTICA CONFIGURÁVEL, não uma garantia de idempotência.** Duas leituras legítimas da mesma tag na mesma lixeira em menos de 60 s seriam tratadas como uma só; e uma duplicata que chegue depois da janela (ex.: reenvio após queda longa de rede) criaria uma segunda coleta.
4. **Atenção para a implementação futura (concorrência):** duas requisições simultâneas com o mesmo `rfid_lido` podem **ambas passar pela verificação** ("não existe coleta recente") antes de qualquer uma gravar, criando duas coletas. A verificação e a criação da coleta precisam ser feitas de forma **atômica** (transação com bloqueio, por exemplo), e isso deve ser tratado na etapa que implementar as coletas. Este contrato apenas fixa a regra de negócio.

Se a heurística se mostrar insuficiente, a correção limpa é uma **mudança de schema** (ex.: `boot_count` + `sequencia_evento` com UNIQUE em `eventos`, análogo a `leituras`), que começa no script SQL. Ver pergunta aberta 15.5.

---

## 7. Tempo: `medido_em` e relógio não sincronizado

### 7.1 O problema

`leituras.medido_em` e `eventos.ocorrido_em` são **NOT NULL**. Mas a estratégia de sincronização de relógio do ESP32 (NTP ou outra) **ainda não foi decidida** (CLAUDE.md §11.3). Sem sincronização, `time()` do ESP32 devolve algo próximo de **01/01/1970**.

**Este contrato não escolhe a estratégia do firmware.** Define o que a API aceita e o que faz em cada caso.

### 7.2 O que a API aceita

Cada leitura/evento deve trazer **exatamente um** de:

**Modo A — tempo absoluto** (`medido_em` / `ocorrido_em`): ISO 8601 UTC com `Z`.

**Modo B — tempo relativo ao boot** (`uptime_ms` no item **e** `uptime_envio_ms` no envelope/evento): o backend calcula

```
medido_em = recebido_em − (uptime_envio_ms − uptime_ms) ms
```

Onde `recebido_em` é o relógio do servidor no recebimento. Exemplo: o item tem `uptime_ms = 540000` (9 min após o boot), o envelope diz `uptime_envio_ms = 600000` (10 min após o boot), recebido às `14:31:00Z` → a medição foi 60 s antes → `medido_em = 14:30:00Z`.

**Não existe "omitir tudo e o backend usa `recebido_em`"** (ver comparação abaixo).

**Plausibilidade** (aplicada ao tempo **final** calculado, nos dois modos). O limite retroativo depende do **tipo do dispositivo**, lido de `dispositivos.tipo` (resolvido pelo token, §2). **Nunca** vem do payload: o dispositivo não declara se é real ou simulado.

| Tipo do dispositivo | Limite retroativo (mais antigo aceito) | Limite futuro |
|---|---|---|
| `real` | **30 dias** antes de `recebido_em` | **5 min** após `recebido_em` |
| `simulado` | **2025-01-01T00:00:00Z** | **5 min** após `recebido_em` |

O item/evento é `rejeitada` / 422 com `erro.codigo = "tempo_invalido"` se o tempo final ficar fora da faixa do seu tipo. Motivos:

| Regra | Motivo |
|---|---|
| Futuro: máx. 5 min após `recebido_em` (todos os tipos) | Relógio do dispositivo adiantado. |
| `real`: máx. 30 dias no passado | Barra buffer velho demais de dispositivo físico; provavelmente erro de relógio. |
| `simulado`: a partir de 2025-01-01 | Dados sintéticos sob controle da equipe; o simulador precisa gerar séries longas para analisar políticas de coleta. |
| Piso absoluto 2025-01-01 | Já está contido no limite de `real` (30 dias atrás é sempre posterior a 2025-01-01) e é o próprio limite de `simulado`. Barra o relógio "1970" de um ESP32 sem sincronizar usando o modo A. |

(Valores sujeitos à aprovação da equipe, pergunta 15.2.)

**Limites inclusivos (Etapa 14):** o próprio limite é aceito, como diz o cabeçalho da tabela ("mais antigo **aceito**", "a partir de", "máx."). Faixas: `real` = [`recebido_em` − 30 × 24 h, `recebido_em` + 5 min]; `simulado` = [2025-01-01T00:00:00Z, `recebido_em` + 5 min]. A comparação considera frações de segundo. No modo B, `medido_em` é calculado com precisão de milissegundo.

### 7.3 Comparação das alternativas

| Alternativa | Como funciona | Prós | Contras |
|---|---|---|---|
| **A. Só absoluto**, backend valida | Dispositivo sempre manda `medido_em` | Simples; hora exata se o relógio estiver certo | Obriga o firmware a ter hora confiável; sem NTP todo envio é rejeitado |
| **B. Omitir; backend usa `recebido_em`** | Dispositivo não manda tempo | Zero esforço no firmware | **Silenciosamente errado** para dados em buffer (leitura de 2 h atrás ganha hora de agora); corrompe a série histórica e a histerese dos alertas. **Rejeitada pelo contrato.** |
| **C. Offset relativo ao boot** | `uptime_ms` + `uptime_envio_ms` | Funciona **sem** relógio; preciso mesmo para dados em buffer; usa só `millis()` | Só vale dentro do **mesmo boot** (uptime zera ao reiniciar); precisa recalcular `uptime_envio_ms` a cada tentativa; erro de alguns ms/s pelo atraso de rede |
| **A + C (adotada)** | A API aceita os dois, um por item | Firmware escolhe (ou muda depois) sem alterar a API | Dois caminhos de validação no backend |

**Limitações importantes do modo C:**

- Leituras guardadas **antes de um reboot** (ex.: buffer persistido em flash) não podem usar `uptime_ms`: após o reboot o ponto de referência se perdeu. Se isso ocorrer, o firmware precisa ter hora absoluta; é consequência da decisão de firmware, não do contrato.
- Ao reenviar (retry), `uptime_envio_ms` **deve ser relido a cada tentativa**; reusar o valor antigo desloca todas as leituras do lote.

### 7.4 Limite imposto pelo schema

O banco **não registra a qualidade** do `medido_em` (absoluto confiável? calculado por offset?). Não existe coluna para isso, e o CLAUDE.md proíbe criar `leituras.status` sem decisão. Consequência: depois de gravado, não dá para distinguir uma hora exata de uma estimada. Ver pergunta 15.2.

**Mitigação parcial: o evento `boot`.** O payload sugerido do `boot` (§6.3) traz `relogio_sincronizado` e `fonte_relogio` (`ntp`, `rtc`, `nenhum`). Isso dá uma pista sobre o estado do relógio **na inicialização**.

**Limitação (importante):** o evento `boot` informa **apenas o estado inicial** do relógio, **não** o estado ao longo do boot. O relógio pode ser sincronizado depois, sem reinicializar (exemplo: o dispositivo sobe sem rede, conecta minutos depois e só então sincroniza via NTP). Nesse caso o `boot` registra `relogio_sincronizado: false`, mas as leituras posteriores do mesmo boot têm horário correto. Portanto:

- **Não** é correto concluir, a partir do evento `boot`, a qualidade do `medido_em` de **todas** as leituras daquele boot.
- `relogio_sincronizado: true` no `boot` tampouco garante que o relógio permaneceu correto até o fim do boot.
- O rastreamento preciso das mudanças de sincronização (por exemplo, um evento próprio quando o relógio é sincronizado) fica para a **etapa de firmware/telemetria**. O schema não é alterado agora.

Esta solução **reduz, mas não elimina**, a lacuna; a subquestão de 15.2 (coluna no schema) continua em aberto.

### 7.5 A resposta traz `recebido_em`

Por ser barato e informativo, a resposta de telemetria devolve `recebido_em` (hora do servidor). **O contrato não define se/como o firmware usa isso** (por exemplo, para acertar o relógio). Isso é estratégia de firmware e fica para a etapa de integração.

---

## 8. Idempotência e reenvio

**Chave:** `UNIQUE (instalacao_id, boot_count, sequencia)` (`uq_leituras_idempotencia`).

**Comportamento obrigatório do backend:** inserir com `ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING` e verificar quantas linhas foram realmente inseridas (0 = duplicada).

- **O primeiro `recebido_em` é preservado.** Proibido usar upsert que o atualize.
- Se a duplicata trouxer **valores diferentes** (ex.: `distancia_mm` outra), **o primeiro registro vence** e a resposta é `duplicada`. A leitura é imutável.
- A reavaliação de alertas só ocorre para itens `aceita` (nunca para `duplicada`).

**Regras para o firmware (para a idempotência funcionar):**

1. `boot_count` incrementa **uma vez por boot** e é persistido na NVS **antes** da primeira leitura do boot.
2. `sequencia` começa em 0 a cada boot e **nunca repete** dentro do mesmo boot.
3. Reenviar uma leitura = reenviar **o mesmo** `(boot_count, sequencia)`. Nunca renumerar.
4. Se o `boot_count` for perdido/zerado (NVS apagada), leituras novas podem colidir com antigas e ser tratadas como `duplicada`, descartadas **silenciosamente**. Por isso é crítico preservar a NVS.

**Como o dispositivo interpreta cada resposta:**

| Situação | Interpretação | Ação |
|---|---|---|
| 200 + item `aceita` | Gravou | Remover da fila |
| 200 + item `duplicada` | Já estava gravado (reenvio seguro) | Remover da fila |
| 200 + item `rejeitada` | Item inválido | Remover da fila + log do erro |
| Timeout / sem resposta / conexão caiu | **Desconhecido** (pode ter gravado ou não) | Reenviar o mesmo lote; a idempotência resolve |
| 5xx / 429 / 409 | Backend não processou | Manter na fila, tentar depois |

---

## 9. Dados brutos e derivados

Regra do projeto: **o dispositivo envia BRUTO; o backend calcula DERIVADO.** Isso permite recalcular o histórico se a calibração mudar.

| Dado | Quem fornece | Observação |
|---|---|---|
| `distancia_mm`, `peso_raw`, `temperatura_c`, `rssi` | **Dispositivo** | Brutos, **nunca sobrescritos** pelo backend. |
| `ocupacao_pct` | **Backend** | Derivado de `distancia_mm` + `altura_util_mm` + `zona_morta_mm` da lixeira. |
| `peso_kg` | **Backend** | Derivado de `peso_raw` + `peso_offset` + `peso_escala` da instalação. |

O dispositivo **NÃO envia** `ocupacao_pct` nem `peso_kg`. Se vierem, são **ignorados** (nunca confiados nem gravados).

### 9.1 `ocupacao_pct`

Fórmula proposta (confirmar, pergunta 15.9):

```
ocupacao = (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100
```

Depois, antes de gravar (`chk_leituras_ocupacao`: 0 a 100), nesta ordem:

1. **Arredondar** para o inteiro mais próximo; o meio-ponto sobe (32,5 → 33).
2. **Clampar** para [0, 100].

- `distancia_mm ≥ altura_util_mm` → 0 % (vazia, ou sensor lendo o fundo).
- `distancia_mm ≤ zona_morta_mm` → 100 % (cheia até a zona morta).
- O clamp afeta **somente** `ocupacao_pct`. **`distancia_mm` é gravada exatamente como veio**, sem alteração, para auditoria e recálculo.

Exemplo: `altura_util_mm = 600`, `zona_morta_mm = 20`, `distancia_mm = 412` → (600−412)/(600−20) = 188/580 = 32,4 % → **32**.

Isso é válido porque `chk_lixeiras_zona_morta` garante `zona_morta_mm < altura_util_mm` (sem divisão por zero).

### 9.2 `peso_kg`

```
peso_kg = (peso_raw − peso_offset) / peso_escala
```

- `peso_raw` ausente **ou** `peso_offset`/`peso_escala` nulos (módulo não instalado/calibrado) → `peso_kg = NULL`. O `peso_raw` bruto é gravado mesmo assim, para recalcular depois.
- Resultado negativo (deriva do zero) → clamp para 0 (`chk_leituras_peso`); `peso_raw` preservado.
- `peso_escala ≠ 0` é garantido por `chk_instalacoes_escala`. Esse CHECK proíbe apenas `peso_escala = 0`, mas valor negativo produziria peso negativo (clampado para 0). A aplicação deve validar que `peso_escala` é **positiva** ao gravar a calibração.
- Resultado acima de 999,999 (limite de `NUMERIC(6,3)`) → `peso_kg = NULL`.
- **Arredondamento (Etapa 14):** para 3 casas, meio-ponto se afastando do zero (0,0005 → 0,001), **antes** de aplicar os limites, na mesma ordem da ocupação: calcular → arredondar → limites. Assim os limites valem para o número que será gravado (999,9994 → 999,999; 999,9995 → 1000,000 → `NULL`). O arredondamento é feito pelo backend, não pelo PostgreSQL.

---

## 10. Falha de sensor

`leituras.distancia_mm` é **NOT NULL**. Logo: **se o HC-SR04 falhar, não existe leitura válida e o dispositivo NÃO pode enviar uma leitura sem distância.** Também **não** deve inventar valor (0, 9999, a última medida…): dado falso é pior que dado ausente ("dados reais > dados inventados").

O que o dispositivo faz:

| Falha | Ação |
|---|---|
| **HC-SR04** falhou (sem eco, fora de faixa em todas as amostras) | **Não** enviar leitura. Enviar um evento `erro_sensor` com `sensor: "hc_sr04"` (§6.3). |
| **HX711** falhou, HC-SR04 ok | Enviar a leitura **sem** `peso_raw` (é nullable) **e** um evento `erro_sensor` com `sensor: "hx711"`. |
| **DS18B20** falhou, HC-SR04 ok | Enviar a leitura **sem** `temperatura_c` **e** um evento `erro_sensor` com `sensor: "ds18b20"`. |

Regras:

- **`sequencia` é consumida pelo ciclo de medição**, mesmo quando o HC-SR04 falha. Assim, um buraco na numeração (`41, 42, 44`) significa "o ciclo 43 falhou", o que casa com o evento `erro_sensor` que cita `sequencia: 43`. Buracos são **normais**; o backend não exige sequência contígua.
- Se o sensor falha repetidamente, **não** enviar um evento por ciclo (inunda o banco). Sugestão: um evento na primeira falha e outro a cada N ciclos ou ao recuperar. Decisão do firmware.
- O backend vai notar a falha de forma indireta (ausência de leituras + `ultimo_contato_em` recente + eventos `erro_sensor`). Como isso vira alerta é de outra etapa.

---

## 11. Versionamento

O `/v1` no caminho indica a **versão do contrato**. Firmware já gravado em lixeiras físicas é difícil de atualizar; o contrato precisa ser estável.

### Mudanças compatíveis (continuam em `/v1`)

- Adicionar **campo opcional** na requisição.
- Adicionar **campo novo** na resposta (por isso o dispositivo deve ignorar campos desconhecidos).
- Adicionar um **novo endpoint**.
- Adicionar um novo `tipo` de evento (exige antes alterar o CHECK no script SQL).
- Adicionar um novo `status` de item ou `erro.codigo`, desde que o firmware trate "desconhecido" pela **classe HTTP** (§4.2).
- Afrouxar uma validação (aceitar faixa maior).
- Adicionar lote ao `/eventos` aceitando também o formato antigo.

### Mudanças incompatíveis (exigem `/v2`)

- Remover ou **renomear** campo.
- Mudar **tipo, unidade ou significado** de um campo (ex.: `distancia_mm` passar a ser em cm).
- Tornar **obrigatório** um campo antes opcional.
- Mudar o **significado de um código HTTP** (ex.: duplicata passar a ser 409).
- Mudar o formato de autenticação ou a **chave de idempotência**.
- Apertar uma validação de forma que payloads antes aceitos passem a ser rejeitados.

Política: ao lançar `/v2`, `/v1` continua funcionando por um período combinado entre as equipes, avisado com antecedência.

---

## 12. Guia para o firmware

Passo a passo do que o ESP32 precisa fazer, em ordem.

### 12.1 Ao ligar (boot)

1. Ler `boot_count` da NVS, somar 1, **gravar de volta na NVS** e guardar em RAM. (Primeiro boot do aparelho = 1.)
2. Zerar `sequencia` (`= 0`).
3. Conectar ao Wi-Fi (reconectar sempre que cair).
4. Enviar o evento `boot` (§6.3) com `boot_count`, `firmware`, `motivo_reset`, `relogio_sincronizado` (booleano) e `fonte_relogio` (`ntp`, `rtc` ou `nenhum`). Esses dois últimos descrevem o relógio **neste instante**; se ele for sincronizado depois, o evento `boot` não é reenviado (§7.4).

### 12.2 A cada ciclo de medição (a cada `intervalo_envio_s`, padrão 900 s)

1. Tirar as amostras do HC-SR04 e consolidar (ex.: mediana), contando `leituras_rejeitadas` e, se quiser, `distancia_desvio_mm`.
2. Se o HC-SR04 falhou → §10 (evento `erro_sensor`, sem leitura).
3. Ler `rssi` (`WiFi.RSSI()`), e peso/temperatura se existirem.
4. Montar o item com `boot_count`, `sequencia`, tempo (`medido_em` **ou** `uptime_ms`), `distancia_mm`, `rssi` e os opcionais disponíveis.
5. Colocar na **fila local** e incrementar `sequencia` (**incrementar a cada ciclo**, inclusive nos que falharam).

### 12.3 Enviar

1. Pegar até **50** itens da fila (os mais antigos primeiro).
2. Montar o envelope: `firmware` (opcional) e, se algum item usa `uptime_ms`, `uptime_envio_ms` lido **agora**.
3. `POST /api/v1/telemetria` com `Authorization: Bearer <id>.<segredo>` e `Content-Type: application/json`. Timeout de 10 s.
4. Interpretar a resposta:

| Resposta | Ação |
|---|---|
| **200** | Para cada item de `resultados[]`: `aceita`/`duplicada`/`rejeitada` → remover da fila (log se `rejeitada`). Se `configuracao.intervalo_envio_s` presente, aplicar (§5.8). Se ainda há fila, enviar o próximo lote. |
| **400 / 413 / 415 / 422** | Bug de firmware. Registrar o erro. Para 413, reduzir o tamanho do lote. **Não** reenviar o mesmo corpo em loop; descartar o lote após algumas tentativas para não travar a fila. |
| **401 / 403** | Credencial inválida/dispositivo desativado. **Manter a fila**, parar de tentar em intervalo curto; tentar de novo a cada ~1 h. |
| **409** | Sem instalação ativa. **Manter a fila**, tentar com *backoff* longo (ex.: a cada 15 min). |
| **429** | Esperar o número de segundos de `Retry-After`. |
| **500 / 503 / timeout / sem rede** | **Manter a fila**, *backoff* exponencial (ex.: 5 s → 10 s → 20 s … teto = `intervalo_envio_s`). |

### 12.4 Tratando falha de rede (store-and-forward)

- A fila é um **buffer circular de tamanho fixo** (definir conforme a RAM/flash disponível). Quando enche, descarta o **mais antigo**.
- Ao reconectar, esvaziar a fila em lotes de até 50 e **só depois** voltar ao ritmo normal.
- Enviar o evento `wifi_reconectado` ao voltar.
- Reenviar é sempre seguro (§8).

### 12.5 Checklist de erros comuns

- Enviar `ocupacao_pct` / `peso_kg` (não fazer; são ignorados).
- Enviar `distancia_mm` como texto (`"412"`), ou data sem `Z`/em horário local.
- Enviar `-127` ou `85.0` do DS18B20 como temperatura válida.
- Renumerar `sequencia` ao reenviar.
- Não persistir `boot_count` na NVS.
- Reusar `uptime_envio_ms` antigo em um reenvio.

---

## 13. Guia para clientes simulados

> **Nota (Etapa 32).** Este guia descreve como um cliente SIMULADO deve usar a API pública de telemetria (o mesmo contrato do ESP32). O simulador externo em Python, que seguia este guia, foi removido do projeto; as leituras que ele enviou continuam no banco. O simulador manual do dashboard **não** usa esta API (ele entra pela sessão do admin, ver `docs/api/contrato-simulacao.md`). As regras abaixo continuam valendo para qualquer cliente que use `POST /telemetria` com um dispositivo `simulado`.

O simulador usa **a mesma API**, **sem rota paralela** (CLAUDE.md §10.1). Para o backend ele é um dispositivo qualquer; só o cadastro difere.

### 13.1 Cadastro

Para cada lixeira simulada:

1. Uma `lixeira` normal.
2. Um `dispositivo` com **`tipo = 'simulado'`**, com **seu próprio** `codigo` (ex.: `SIM-001`) e **seu próprio token** (§2.5).
3. Uma `instalacao` **ativa** ligando os dois.

Nunca compartilhar token entre dispositivos simulados: o token identifica o dispositivo, que identifica a lixeira.

### 13.2 Autenticação e envio

Idêntica à do ESP32: `Authorization: Bearer <id>.<segredo>`. O backend **não distingue** simulado de real pelo payload; a distinção vem do `dispositivos.tipo`, e é por ele que o dashboard mostra a diferença visual.

### 13.3 O simulador deve imitar o firmware

- Manter, por lixeira simulada, um `boot_count` por **campanha** de envio, persistido em arquivo, e uma `sequencia` que começa em 0 no início de cada campanha. O cliente simulado **não** soma 1 a cada execução como o ESP32 faz a cada boot: o `boot_count` simulado é um *namespace* de idempotência, `max(último + 1, segundos desde 2026-01-01)`, e uma campanha interrompida é retomada com o mesmo valor (`CLAUDE.md` §11.2).
- Enviar **bruto**: gerar `distancia_mm` plausível (não `ocupacao_pct`) e `rssi` plausível.
- Tem relógio confiável, então pode usar `medido_em` absoluto, inclusive **retroativo** para popular histórico e gerar séries longas (análise de políticas de coleta). O limite retroativo de um dispositivo `simulado` é **2025-01-01T00:00:00Z**, e não os 30 dias dos dispositivos `real` (§7.2). A regra é escolhida por `dispositivos.tipo`, nunca pelo payload. O limite futuro continua 5 min. O lote de 50 ajuda a gerar histórico rápido.
- **Gerar histórico longo em paralelo, um fluxo por dispositivo.** O rate limit (§4.3) é aplicado **por `dispositivo_id`**, então dispositivos diferentes não competem entre si. Rodar os dispositivos simulados **em sequência** multiplicaria o tempo total pelo número de lixeiras sem necessidade; o recomendado é um fluxo concorrente por dispositivo, cada um respeitando seus próprios 10 req/min (e o `Retry-After` em caso de 429).
- Gerar também falhas de sensor ocasionais (eventos `erro_sensor` sem leitura) para exercitar o dashboard.
- Dados **sintéticos**, sem fingir serem reais; o `tipo = 'simulado'` já os marca.

---

## 14. Exemplos de teste com curl

Use **Git Bash** (no PowerShell o `curl` é um alias e as aspas se comportam diferente). Ajuste a URL e o token.

```bash
BASE=http://localhost:8000/api/v1
TOKEN='17.q3F8vK2mXb9LtR7yZc1WnH4dJp0AsEu6GoIeYkVxM5w'   # dispositivo COM instalação ativa
```

### 14.1 Sucesso (payload mínimo)

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[{"boot_count":1,"sequencia":0,"medido_em":"2026-10-10T14:30:00Z","distancia_mm":412,"rssi":-67}]}'
```

Esperado: `HTTP/1.1 200`, `resumo.aceitas = 1`, `resultados[0].status = "aceita"`.

### 14.2 Duplicata (rodar o comando 14.1 de novo, sem mudar nada)

Esperado: **`200`** e `resultados[0].status = "duplicada"`. No banco continua **uma** linha, com o `recebido_em` da primeira vez.

### 14.3 Lote com tempo relativo (sem relógio)

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"uptime_envio_ms":600000,"leituras":[
        {"boot_count":2,"sequencia":0,"uptime_ms":60000,"distancia_mm":420,"rssi":-70},
        {"boot_count":2,"sequencia":1,"uptime_ms":360000,"distancia_mm":418,"rssi":-70}]}'
```

Esperado: 200, duas `aceita`; `medido_em` = hora do servidor menos 540 s e menos 240 s.

### 14.4 Payload completo

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"firmware":"0.3.1","leituras":[{"boot_count":3,"sequencia":41,"medido_em":"2026-10-10T14:15:00Z","distancia_mm":398,"distancia_desvio_mm":4,"leituras_rejeitadas":1,"peso_raw":84213,"temperatura_c":27.4,"rssi":-69}]}'
```

### 14.5 Token inválido (segredo errado)

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer 17.segredo_errado" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[{"boot_count":1,"sequencia":1,"medido_em":"2026-10-10T14:30:00Z","distancia_mm":412,"rssi":-67}]}'
```

Esperado: **401** `nao_autenticado`. O mesmo para `id` inexistente (`Bearer 99999.x`) e para cabeçalho ausente.

### 14.6 Dispositivo sem instalação ativa

```bash
TOKEN_SEM_INSTALACAO='18.<token de um dispositivo sem instalação ativa>'
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN_SEM_INSTALACAO" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[{"boot_count":1,"sequencia":0,"medido_em":"2026-10-10T14:30:00Z","distancia_mm":412,"rssi":-67}]}'
```

Esperado: **409** `sem_instalacao_ativa`.

### 14.7 Payload inválido

Item sem `distancia_mm` (falha de sensor que não deveria ter sido enviada):

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[{"boot_count":1,"sequencia":5,"medido_em":"2026-10-10T14:30:00Z","rssi":-67}]}'
```

Esperado: **200**, `resumo.rejeitadas = 1`, `resultados[0].status = "rejeitada"`, `erro.detalhes.distancia_mm`.

Envelope inválido (lote vazio):

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[]}'
```

Esperado: **422** `validacao_falhou`.

JSON quebrado:

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[{'
```

Esperado: **400** `json_invalido`.

Relógio de 1970:

```bash
curl -i -X POST "$BASE/telemetria" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"leituras":[{"boot_count":1,"sequencia":6,"medido_em":"1970-01-01T00:00:10Z","distancia_mm":412,"rssi":-67}]}'
```

Esperado: 200 com o item `rejeitada` e `erro.codigo = "tempo_invalido"`.

### 14.8 Eventos

Sucesso:

```bash
curl -i -X POST "$BASE/eventos" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"tipo":"boot","ocorrido_em":"2026-10-10T14:00:05Z","payload":{"boot_count":3,"firmware":"0.3.1","motivo_reset":"power_on","relogio_sincronizado":true,"fonte_relogio":"ntp"}}'
```

Esperado: **201**.

Tipo inválido:

```bash
curl -i -X POST "$BASE/eventos" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"tipo":"alarme","ocorrido_em":"2026-10-10T14:00:05Z"}'
```

Esperado: **422**.

`payload` que não é objeto:

```bash
curl -i -X POST "$BASE/eventos" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d '{"tipo":"boot","ocorrido_em":"2026-10-10T14:00:05Z","payload":[1,2,3]}'
```

Esperado: **422**.

---

## 15. Perguntas abertas

Decisões que **não cabem a quem redigiu o contrato** e precisam de aprovação da equipe. Cada uma tem uma recomendação; o texto acima já assume as recomendações, então reprovar uma exige ajustar a seção indicada.

### 15.1 Autenticação: como localizar o dispositivo (seção 2)

- **Problema:** bcrypt não é pesquisável.
- **Alternativas:** (A) token `id.segredo`, busca por PK; (B) cabeçalho extra com `codigo`, que não é único globalmente; (C) coluna `token_prefix` (muda o schema); (D) trocar bcrypt por SHA-256 (muda decisão existente).
- **Recomendação:** **A.** Zero mudança de schema, mantém bcrypt, um cabeçalho só. Custo: bcrypt por requisição, irrelevante nesta escala.

### 15.2 `medido_em` sem relógio sincronizado (seção 7)

- **Problema:** `medido_em` é NOT NULL; a estratégia de relógio do ESP32 não foi decidida; e o schema não registra a qualidade do horário.
- **Alternativas:** (A) só absoluto; (B) omitir e usar `recebido_em`; (C) offset relativo ao boot; (A+C) aceitar A ou C.
- **Recomendação:** **A+C**, rejeitando B por corromper o histórico em silêncio. Plausibilidade: futuro máx. 5 min; passado máx. 30 dias para `real` e a partir de 2025-01-01 para `simulado` (§7.2). **Subquestão (continua aberta):** adicionar depois uma coluna (ex.: `medido_em_estimado BOOLEAN`) para marcar horário estimado? Mexe no schema; só se a equipe achar que a análise histórica exige. O evento `boot` com `relogio_sincronizado`/`fonte_relogio` **reduz, mas não elimina** a lacuna: informa só o estado inicial do relógio, não o estado ao longo do boot (§7.4).

### 15.3 Lote vs. uma leitura por requisição (seção 5.2)

- **Problema:** como o ESP32 recupera leituras acumuladas após queda de Wi-Fi.
- **Alternativas:** (A) uma leitura por requisição, simples, mas muitas requisições e TLS repetido ao recuperar; (B) array de leituras, uma requisição, resultado por item.
- **Recomendação:** **B** (até 50 itens, sempre array), com resultado por item e status HTTP 200 para "processada". Custo: o firmware precisa ler `resultados[]` em vez de só o código HTTP. Alternativa intermediária: o firmware pode, no MVP, enviar sempre lotes de 1.

### 15.4 Configuração remota na resposta (seção 5.8)

- **Problema:** devolver `configuracao` agora ou depois.
- **Alternativas:** (A) não devolver nada agora; (B) só `intervalo_envio_s`; (C) `intervalo_envio_s` + limiares.
- **Recomendação:** **B.** Custo baixo e permite ajustar a frequência sem regravar firmware. Limiares não: o alerta é no backend. É campo aditivo, então **também seria seguro adiar (A)** e incluir depois, sem `/v2`.

### 15.5 Eventos sem idempotência (seção 6.6)

- **Problema:** reenvio após resposta perdida duplica o evento.
- **Alternativas:** (A) aceitar duplicatas; (B) dedupe heurístico do evento no backend; (C) alterar o schema (`sequencia_evento` + UNIQUE); (D) dedupe no nível da **coleta** para `rfid_lido`.
- **Recomendação:** **A** para os eventos informativos, **D** para `rfid_lido` (janela inicial de 60 s, heurística configurável, não garantia; a implementação precisa tratar concorrência, §6.6). **Não** B (falha com `uptime_ms`). C se a heurística se mostrar insuficiente.

### 15.6 Limites numéricos (seção 4.3)

- **Problema:** valores propostos (10 req/min por dispositivo, 20/min por IP em falhas de auth, 16 KB, 50 itens, 2 KB de payload) são estimativas.
- **Recomendação:** adotar e ajustar após testes com o hardware real.

### 15.7 HTTPS no ambiente de demonstração (seção 2.6)

- **Problema:** produção exige HTTPS, mas validar certificado no ESP32 dá trabalho (CA embutida, mais RAM) e o projeto é acadêmico.
- **Alternativas:** (A) HTTP em rede local de demonstração, HTTPS só em produção real; (B) HTTPS sempre, inclusive na demonstração; (C) HTTPS sem validar certificado (não recomendado: perde a proteção).
- **Recomendação:** **A** para o MVP, documentando que o token trafega em claro nessa rede. Decidir se haverá deploy público.

### 15.8 UID do cartão RFID no payload (seção 6.3)

- **Problema:** o UID identifica uma pessoa e pode ser dado pessoal.
- **Alternativas:** (A) UID em claro; (B) hash do UID calculado no dispositivo.
- **Recomendação:** **B** (`uid_hash`) se o RFID for usado para identificar pessoas. Como o RFID está fora do MVP, pode ser adiado. **Ressalva:** `coletas.tag_rfid_uid` (VARCHAR(32)) guarda o UID, e a deduplicação de coletas (§6.6) compara por tag; se o hash for adotado, o valor gravado ali passa a ser o hash e o cadastro de tags precisa usar o mesmo critério.

### 15.9 Fórmula de `ocupacao_pct` (seção 9.1)

- **Problema:** a fórmula não está registrada em nenhum script nem no CLAUDE.md; a proposta é linear entre `zona_morta_mm` (100 %) e `altura_util_mm` (0 %), com arredondamento ao inteiro mais próximo.
- **Alternativas:** denominador `altura_util_mm` (ignora a zona morta no cálculo); arredondar para baixo/cima.
- **Recomendação:** a fórmula proposta, por tratar a zona morta como "totalmente cheia". Precisa ser confirmada antes de implementar e de calibrar o hardware.

### 15.10 Lixeira inativa recebendo telemetria (seção 3)

- **Problema:** `lixeiras.ativo = false`, mas o dispositivo continua enviando. O contrato só trata `dispositivos.ativo`.
- **Alternativas:** (A) aceitar e gravar (histórico preservado); (B) responder 409 como se não houvesse instalação.
- **Recomendação:** **A**. Não perder dado; o dashboard simplesmente não destaca lixeiras inativas.
