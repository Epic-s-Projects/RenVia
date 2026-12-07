# RenVia — Contrato da API de Telemetria (v1)

Este documento define **a conversa HTTP/JSON entre o dispositivo (ESP32) e a API Laravel**: autenticação, `POST /telemetria`, `POST /eventos`, formato de erro, limites, regras de tempo e de reenvio. É o documento que o firmware deve seguir. O estudo de como o backend funciona por dentro está em [`docs/arquitetura-backend.md`](../arquitetura-backend.md).

- **Estado:** tudo o que está descrito está **implementado**, exceto o que aparece marcado como **PENDENTE** (resumo no §15). Conferido contra o código em 24/11/2026; se houver conflito, o código vence e este texto deve ser corrigido.
- **Modelagem:** a fonte de verdade é `database/*.sql`.
- **Fora deste contrato:** consultas do dashboard, administração e simulação manual (`contrato-consultas.md`, `contrato-administracao.md`, `contrato-simulacao.md`, `contrato-usuarios.md`).

## Sumário

1. Convenções e endpoints de apoio · 2. Autenticação · 3. Instalação ativa · 4. Erros, limites e ordem das checagens · 5. `POST /telemetria` · 6. `POST /eventos` · 7. Tempo · 8. Idempotência e reenvio · 9. Derivados e alertas · 10. Falha de sensor · 11. Versionamento · 12. Guia para o firmware · 13. Dispositivos simulados · 14. Exemplos `curl` · 15. Pendências

---

## 1. Convenções e endpoints de apoio

```
ESP32 ──HTTP+JSON──▶ Laravel (/api/v1) ──▶ PostgreSQL
```

| Convenção | Regra |
|---|---|
| Formato | JSON UTF-8, `Content-Type: application/json` (aceita `; charset=utf-8`). |
| Nomes | `snake_case`, em português; o sufixo é a unidade: `_mm`, `_c` (°C), `_kg`, `_pct`, `_s`, `_ms`. |
| Datas | ISO 8601 **UTC com sufixo `Z`**: `2026-10-10T14:30:00Z` (frações de 1 a 6 dígitos opcionais). Nunca horário local, nunca `+00:00`. |
| Números | Número JSON (`123`), nunca string. Campo inteiro não aceita `41.5`, `"412"` nem `true`. |
| Opcional | **Omitir o campo**; enviar `null` num campo opcional é rejeitado. |
| Campos desconhecidos | A API os **ignora** (no corpo e nos itens). O dispositivo também deve ignorar campos desconhecidos nas respostas. |
| `Accept` | Recomendado `application/json`; erros da API saem em JSON mesmo sem ele. |

| Método | Caminho | Autenticação | Para quê |
|---|---|---|---|
| `GET` | `/api/v1/health` | nenhuma | A API está no ar? Não consulta o banco. |
| `GET` | `/api/v1/dispositivo` | dispositivo | Diagnóstico: o token funciona e a qual lixeira o dispositivo está vinculado? |
| `POST` | `/api/v1/telemetria` | dispositivo | Lote de 1 a 50 leituras (§5). |
| `POST` | `/api/v1/eventos` | dispositivo | Um evento pontual (§6). |

### 1.1 `GET /health` e `GET /dispositivo`

`GET /health` → `200 {"status": "ok"}`.

`GET /dispositivo` usa a autenticação do §2 (erros 401, 403, 409), conta no rate limit (§4.3) e atualiza `ultimo_contato_em` (inclusive no 409). Não grava leitura nem evento.

```json
{
  "dispositivo": {"id": 17, "codigo": "ESP32-001", "tipo": "real"},
  "instalacao": {"id": 4, "lixeira": {"codigo": "REN-001"}}
}
```

---

## 2. Autenticação do dispositivo

O ESP32 **não é um usuário**: o fluxo é separado do login do dashboard. O banco guarda só `dispositivos.token_hash` (bcrypt). Como bcrypt não é pesquisável, o token carrega o `id` do dispositivo e a API busca por chave primária.

### 2.1 Formato exato

```
Authorization: Bearer <dispositivo_id>.<segredo>
```

Exemplo: `Authorization: Bearer 17.q3F8vK2mXb9LtR7yZc1WnH4dJp0AsEu6GoIeYkVxM5w`

| Parte | Regra (validada por `AutenticarDispositivo`) |
|---|---|
| Esquema | `Bearer` (maiúsculas/minúsculas indiferentes), um espaço. |
| `dispositivo_id` | Inteiro positivo, sem zero à esquerda, 1 a 18 dígitos. |
| Separador | O **primeiro** ponto (o segredo nunca contém ponto). |
| `segredo` | **Exatamente 43 caracteres** `A-Z a-z 0-9 - _` (32 bytes aleatórios em base64url). Distingue maiúsculas de minúsculas. |

### 2.2 Algoritmo e respostas

1. Cabeçalho ausente, malformado, `id` inexistente ou segredo errado → **401 `nao_autenticado`** (**mesma resposta** nos quatro casos; `"Token ausente ou inválido."`).
2. Dispositivo com `ativo = false` → **403 `dispositivo_inativo`** (não atualiza `ultimo_contato_em`).
3. Dispositivo ativo: registra `ultimo_contato_em` (§5.5) e resolve a instalação ativa (§3). Sem ela → **409 `sem_instalacao_ativa`**.
4. Só então vêm rate limit, corpo e validação (§4.4).

**Limitação conhecida (não mitigada, decisão consciente):** `id` inexistente responde sem rodar bcrypt (rápido) e segredo errado responde depois do bcrypt (dezenas de ms); o tempo revela se um `id` existe. O `id` não é segredo.

### 2.3 Entrega do token e HTTPS

- O token completo (`id.segredo`) é mostrado **uma única vez**, na criação do dispositivo **real** pelo admin (dashboard) ou numa rotação (`POST /dispositivos/{id}/token`, contrato de administração). Depois disso só existe o hash; perdeu, rotaciona (o token antigo deixa de funcionar).
- No firmware o token fica em arquivo de configuração **fora do Git** (como o `secrets.h` do projeto). Nunca commitar.
- **Produção:** HTTPS obrigatório (o backend não força isso; é regra de implantação). **Desenvolvimento/demonstração:** HTTP puro em rede local é aceito (`http://192.168.0.10:8000`); o contrato não muda, só o esquema da URL. HTTPS no ESP32 exige embutir a CA raiz e usa mais RAM: **decisão de demonstração PENDENTE (§15, 15.5)**.

---

## 3. Instalação ativa (o dispositivo não envia lixeira nem organização)

```
token → dispositivo → instalação ativa (encerrada_em IS NULL) → lixeira → organização
```

O payload **nunca** traz `lixeira_id`, `organizacao_id` nem `instalacao_id`. A instalação ativa dá a lixeira (altura útil, zona morta, `intervalo_envio_s`) e a calibração de peso. Há no máximo uma instalação ativa por dispositivo.

Dispositivo autenticado e ativo **sem instalação ativa** → **409 `sem_instalacao_ativa`**, nada é gravado (só `ultimo_contato_em`). É temporário: o firmware **guarda os dados e tenta de novo mais tarde**.

`lixeiras.ativo = false` **não** impede gravação (o histórico é preservado). **Limitação PENDENTE:** com a *organização* desativada o dispositivo continua enviando e as leituras continuam sendo aceitas (a API só confere `dispositivos.ativo`).

---

## 4. Erros, limites e ordem das checagens

### 4.1 Formato único de erro

**Toda** rota de `/api/*` devolve erro neste formato (inclusive 404, 405, 429 e 500):

```json
{"erro": {"codigo": "validacao_falhou", "mensagem": "Texto para humanos.", "detalhes": {}}}
```

| Campo | Descrição |
|---|---|
| `erro.codigo` | Identificador estável. **O firmware decide por ele e pelo status HTTP, nunca pelo texto.** |
| `erro.mensagem` | Texto em português; pode mudar sem aviso. |
| `erro.detalhes` | Objeto (sempre `{}`, nunca `[]`). Em validação: `{"campo": ["motivo", ...]}`. |

### 4.2 Códigos HTTP

| HTTP | `erro.codigo` | Quando | O dispositivo deve |
|---|---|---|---|
| 200 | — | Telemetria processada; **ler `resultados[]`** (§5.3). | Tratar cada item. |
| 201 | — | Evento registrado. | Considerar enviado. |
| 400 | `json_invalido` | Corpo vazio, só espaços ou JSON inválido. | Bug do firmware; não reenviar igual. |
| 401 | `nao_autenticado` | Token ausente/malformado/inexistente/errado. | **Manter dados**, parar, tentar a cada ~1 h (exige ação humana). |
| 403 | `dispositivo_inativo` | Dispositivo desativado. | Igual ao 401. |
| 404 | `rota_nao_encontrada` | URL errada. | Bug de configuração. |
| 405 | `metodo_nao_permitido` | Método errado (ex.: `GET /telemetria`). | Bug do firmware. |
| 409 | `sem_instalacao_ativa` | Sem instalação ativa (§3). | **Manter dados**, *backoff* longo (ex.: 15 min). |
| 413 | `corpo_grande_demais` | Corpo > 16384 bytes. | Enviar menos itens por lote. |
| 415 | `tipo_nao_suportado` | `Content-Type` diferente de `application/json`. | Bug do firmware. |
| 422 | `validacao_falhou` | JSON válido, mas **envelope** (ou evento) inválido. | Bug do firmware; não reenviar igual. |
| 422 | `tempo_invalido` | **Só em `/eventos`**: tempo fora da faixa (§7.2). Na telemetria vira item `rejeitada`. | Bug de relógio. |
| 429 | `limite_excedido` | Rate limit (§4.3); cabeçalho `Retry-After: <s>`. | Esperar `Retry-After`; manter dados. |
| 500 | `erro_interno` | Falha inesperada (inclui banco fora do ar). | *Backoff* exponencial. |
| 503 | `indisponivel` | Qualquer HTTP 503 lançado pelo Laravel vira este código (`ErroApi`). Nenhuma rota do RenVia o emite hoje (sem teste automatizado). | *Backoff* exponencial. |

**Como classificar a resposta.** A API só define o status HTTP; a coluna "O dispositivo deve" é a orientação deste contrato. Os 4xx **não** são todos "erro de dado":

| Grupo | Respostas | O que significa | Ação |
|---|---|---|---|
| Sucesso | 200, 201 | Processado (no 200, cada item tem o próprio `status`). | Não reenviar o que foi `aceita`, `duplicada` ou `rejeitada`. |
| **Dispositivo não autorizado ou sem vínculo** (os dados estão corretos) | 401, 403, 409 | Problema de token, dispositivo desativado ou sem instalação. Só se resolve com ação do administrador. | **Manter a fila** e tentar mais tarde (401/403: ~1 h; 409: ~15 min). Não descartar dados. |
| **Dados ou requisição inválidos** | 400, 404, 405, 413, 415, 422 e item `rejeitada` | Bug do firmware ou da configuração. Reenviar o mesmo corpo nunca resolve. | Registrar em log, corrigir; no 413, reduzir o lote. Sem reenvio em laço. |
| **Temporário** (reenviar o mesmo é seguro) | 429, 5xx, timeout, sem rede | Não processado, ou resultado desconhecido. | Guardar e reenviar o mesmo lote; no 429, esperar `Retry-After`. |

**Erros por item** (dentro de um 200, em `resultados[].erro.codigo`; o item fica `rejeitada`, que é final):

| `erro.codigo` | Quando | Culpa |
|---|---|---|
| `validacao_falhou` | Campo ausente/tipo errado/fora da faixa; item não é objeto; erro estrutural de tempo (§5.8). | Firmware. |
| `tempo_invalido` | Tempo final fora da faixa de plausibilidade do tipo do dispositivo (§7.2). | Relógio do dispositivo. |
| `erro_persistencia` | Passou na validação, mas o banco recusou o item (SQLSTATE classe 22/23). `detalhes` vazio. | **Backend**; o item vai para o log `error` do servidor. |

> `erro_persistencia` não é 500 de propósito: um 500 faria o ESP32 reenviar o mesmo lote para sempre. Quando o banco recusa o lote por causa dos dados, a API tenta item a item e só o problemático volta com esse código. Falhas de conexão/deadlock continuam sendo 500.

### 4.3 Limites e proteções

| Proteção | Valor | Estado |
|---|---|---|
| Rate limit por dispositivo | **10 requisições/minuto**, chave `dispositivo_id`. **Um único balde** para `GET /dispositivo`, `POST /telemetria` e `POST /eventos`. | Implementado |
| O que consome o balde | Toda requisição que **passou da autenticação e da instalação** (200, 201, 400, 413, 415, 422). **Não consomem:** 401, 403 e 409 (respondidos antes do limitador). | Implementado |
| Rate limit por IP em falhas de autenticação | 20/min por IP (NAT compartilhado impede decidir agora). | **PENDENTE** |
| Corpo máximo | **16384 bytes** (exatamente 16384 é aceito). Um item completo tem ~250 bytes; 50 itens ≈ 12 KB. | Implementado |
| Itens por lote | **1 a 50** | Implementado |
| `payload` de evento | **2048 bytes** (JSON compacto) | Implementado |
| Timeout sugerido no cliente | 10 s; estourou = falha de rede, reenviar (seguro, §8). | Recomendação |

### 4.4 Ordem das checagens

`autenticação (401/403)` → `instalação ativa (409)` → `rate limit (429)` → `Content-Type (415)` → `tamanho (413)` → `JSON (400)` → `envelope (422)` → `itens (200 com rejeitadas)`.

Consequência: corpo ruim com token inválido responde 401; toda requisição de dispositivo **ativo** atualiza `ultimo_contato_em`, mesmo com 409, 400, 413, 415, 422 ou 429.

| Situação | Resposta |
|---|---|
| Corpo vazio/espaços ou JSON quebrado | 400 `json_invalido` |
| `Content-Type` ausente ou diferente de `application/json` exato (`application/vnd.x+json` não vale) | 415 `tipo_nao_suportado` |
| Envelope inválido (`leituras` ausente, vazia, objeto, texto, > 50 itens; corpo que é uma lista) | 422 `validacao_falhou` |
| **Item** inválido dentro de lote válido | **200**, item `rejeitada`; os demais seguem |
| Evento com campo inválido | 422 `validacao_falhou` |

---

## 5. `POST /api/v1/telemetria`

Envia **1 a 50 leituras** (sempre num array `leituras`, mesmo com uma só; um formato único serve ao envio normal e à recuperação após queda de Wi-Fi). **Autenticação:** §2. **Cabeçalhos:** `Authorization`, `Content-Type: application/json`.

### 5.1 Corpo

**Envelope**

| Campo | Tipo | Obrig. | Limites | Observação |
|---|---|---|---|---|
| `leituras` | array de objetos | **Sim** | 1 a 50 itens | Lista JSON (objeto `{}` no lugar do array = 422). |
| `firmware` | string | Não | 1 a 32 caracteres | Atualiza `dispositivos.firmware` se diferente do atual. **Não** é gravado nas leituras. `null` = 422, e `""` também (o Laravel converte string vazia em `null` antes de validar; conferido executando o validador e o middleware, sem teste automatizado para esses dois casos). |
| `uptime_envio_ms` | inteiro | Condicional | ≥ 0 | Milissegundos desde o boot **lidos no instante do envio**. Obrigatório se algum item usar `uptime_ms` (§7). |

**Cada item de `leituras[]`**

| Campo | Tipo | Obrig. | Limites / unidade | Observação |
|---|---|---|---|---|
| `boot_count` | inteiro | **Sim** | 1 a 2147483647 | Contador de boots na NVS. Primeiro boot = 1. |
| `sequencia` | inteiro | **Sim** | 0 a 2147483647 | Nº da leitura no boot atual; começa em 0 a cada boot, nunca repete. |
| `distancia_mm` | inteiro | **Sim** | 0 a 10000 mm | Distância **bruta** do HC-SR04 até o lixo. Falhou o sensor: **não envie o item** (§10). |
| `rssi` | inteiro | **Sim** | −127 a 0 dBm | Sinal Wi-Fi no momento da leitura (negativo). |
| `medido_em` | string ISO UTC `Z` | Um dos dois | §1 | Modo A: horário da medição pelo relógio do dispositivo. |
| `uptime_ms` | inteiro | Um dos dois | ≥ 0 ms | Modo B: tempo desde o boot na medição (exige `uptime_envio_ms` no envelope). |
| `distancia_desvio_mm` | inteiro | Não | 0 a 32767 mm | Dispersão das amostras do ciclo. |
| `leituras_rejeitadas` | inteiro | Não | 0 a 32767 | Amostras descartadas no ciclo. Omitido = 0. |
| `peso_raw` | inteiro | Não | −2147483648 a 2147483647 | Valor bruto do HX711. Omitir se não há módulo ou se falhou. |
| `temperatura_c` | número | Não | −55 a 125 °C | DS18B20; arredondada para 1 casa. Omitir se falhou. **Nunca envie o valor de erro 85,0** (−127 já é rejeitado pela faixa). |

Exatamente **um** entre `medido_em` e `uptime_ms` por item. **Não enviar** `ocupacao_pct`, `peso_kg`, `lixeira_id`, `organizacao_id` nem `firmware` dentro do item (são ignorados).

**Mínimo do MVP (só HC-SR04):**

```json
{"leituras": [{"boot_count": 3, "sequencia": 0, "medido_em": "2026-10-10T14:30:00Z", "distancia_mm": 412, "rssi": -67}]}
```

**Completo, sem relógio (modo B), com lote:**

```json
{
  "firmware": "0.3.1",
  "uptime_envio_ms": 600000,
  "leituras": [
    {"boot_count": 3, "sequencia": 41, "uptime_ms": 60000,  "distancia_mm": 398, "distancia_desvio_mm": 4,
     "leituras_rejeitadas": 1, "peso_raw": 84213, "temperatura_c": 27.4, "rssi": -69},
    {"boot_count": 3, "sequencia": 42, "uptime_ms": 360000, "distancia_mm": 392, "rssi": -67}
  ]
}
```

### 5.2 Lote, ordem e leituras retroativas

- Cada item é independente: um rejeitado não impede os outros.
- A API processa os itens em ordem crescente de `medido_em` (empate: ordem de envio); a resposta volta **na ordem original do envio** (`indice`).
- **Mesma chave `(boot_count, sequencia)` duas vezes no lote:** a primeira ocorrência **válida** vence; as demais voltam `duplicada`.
- Todos os itens do lote gravam o mesmo `recebido_em` (relógio do servidor), devolvido na resposta.
- **Leituras retroativas** (fila descarregada após queda de rede) são **gravadas normalmente** se passarem na plausibilidade (§7.2).
- **Efeito nos alertas:** só leituras `aceita` com `medido_em` **posterior** ao maior instante já conhecido da lixeira (maior leitura fora do lote ou maior coleta) avaliam alertas; as demais ficam só no histórico (não abrem nem fecham alerta). Detalhe: `CLAUDE.md` §12.1 e `arquitetura-backend.md`.

### 5.3 Resposta — HTTP 200

**200 = "a requisição foi processada", não "tudo foi gravado".** Leia `resultados[]`.

```json
{
  "resumo": {"recebidas": 3, "aceitas": 1, "duplicadas": 1, "rejeitadas": 1},
  "resultados": [
    {"indice": 0, "boot_count": 3, "sequencia": 41, "status": "aceita"},
    {"indice": 1, "boot_count": 3, "sequencia": 42, "status": "duplicada"},
    {"indice": 2, "boot_count": 3, "sequencia": 43, "status": "rejeitada",
     "erro": {"codigo": "validacao_falhou", "mensagem": "Os dados desta leitura são inválidos.",
              "detalhes": {"distancia_mm": ["O campo distancia_mm deve ser um número inteiro."]}}}
  ],
  "configuracao": {"intervalo_envio_s": 900},
  "lixeira": {"estado": "atencao"},
  "recebido_em": "2026-10-10T14:31:02Z"
}
```

| Campo | Descrição |
|---|---|
| `resumo` | Contagens; `recebidas = aceitas + duplicadas + rejeitadas`. |
| `resultados[]` | Um por item enviado, na ordem do envio; `indice` parte de 0. `boot_count` e `sequencia` repetem o enviado (`null` se o item não os trouxe como inteiros). `erro` só em `rejeitada`. |
| `configuracao.intervalo_envio_s` | Intervalo de envio da lixeira (§5.6). |
| `lixeira.estado` | **Opcional (aditivo).** Estado de ocupação da lixeira onde o dispositivo está instalado: `"normal"`, `"atencao"` ou `"critico"` (§5.6.1). **Ausente quando o servidor não pode afirmá-lo**: ausência NUNCA significa `normal`. |
| `lixeira.ocupacao_pct` | **Opcional (aditivo).** Ocupação operacional atual da lixeira (a mesma do dashboard), inteiro 0 a 100, ou `null` quando desconhecida agora (§5.6.1). Para a OLED; o firmware nunca a calcula e nunca troca `null` por 0. |
| `recebido_em` | Hora do servidor (UTC, sem fração). Diagnóstico; o contrato não define uso para acertar relógio (§7.3). |

### 5.4 Status por item (todos finais)

| `status` | Significado | Ação do dispositivo |
|---|---|---|
| `aceita` | Leitura nova, gravada. | Remover da fila. |
| `duplicada` | A chave `(instalação, boot_count, sequencia)` já existia; **não é erro**, o original foi preservado (inclusive o `recebido_em`). | Remover da fila, como `aceita`. |
| `rejeitada` | Item inválido; nunca será aceito como está. | Remover da fila e registrar o erro em log. **Não reenviar.** |

Duplicata é 200 (não 409) porque o caso típico é "a API gravou, a resposta se perdeu": o reenvio precisa receber "tudo certo".

### 5.5 O que a requisição atualiza em `dispositivos`

| Campo | Origem | Regra |
|---|---|---|
| `ultimo_contato_em` | **Relógio do servidor** | Em **toda** requisição de dispositivo ativo (incluindo 409, 400, 422, 429, eventos e `GET /dispositivo`). É a base do online/offline: a API considera o dispositivo offline quando `agora − ultimo_contato_em > 3 × intervalo_envio_s` (45 min no padrão). Não existe booleano online/offline. |
| `firmware` | Envelope | Se enviado e diferente do atual, mesmo que nenhuma leitura seja aceita. |
| `rssi` (snapshot) | `rssi` da leitura **aceita** de maior `medido_em` do lote | Só se for estritamente mais recente que a mais recente já conhecida **do dispositivo** (todas as instalações dele), ou se `dispositivos.rssi` ainda for nulo. `duplicada`/`rejeitada` nunca atualizam. Assim, fila antiga não sobrescreve valor novo. |

`leituras.rssi` é o histórico (um por leitura); `dispositivos.rssi` é o snapshot da medição válida mais recente conhecida, não o sinal neste instante. `rssi` e `firmware` não alteram `updated_at`. Requisições do mesmo dispositivo são serializadas no servidor (lock da linha do dispositivo e da lixeira); duas requisições simultâneas com as mesmas leituras resultam em uma `aceita` e outra `duplicada`.

### 5.6 `configuracao.intervalo_envio_s`

Vem de `lixeiras.intervalo_envio_s` (inteiro > 0, padrão 900): permite mudar a frequência sem regravar o firmware. Só esse campo vem em `configuracao` (limiares de alerta não: o alerta é do backend; o resultado dele, o estado, vem em `lixeira.estado`, §5.6.1). O firmware deve manter um valor padrão local se o campo faltar e **ignorar valores abaixo de 10 s** (recomendação). Quando/como aplicar o valor (e se persistir na NVS) é decisão do firmware: **PENDENTE** (§15, 15.2).

### 5.6.1 `lixeira.estado` (estado de ocupação para os LEDs do firmware)

Campo **aditivo e opcional** da resposta 200 (compatível, §11): o firmware 0.2.0 usa para acender **um LED por estado** (verde `normal`, amarelo `atencao`, vermelho `critico`) sem conhecer ocupação, limiares nem histerese.

```json
"lixeira": {"estado": "critico"}
```

- **Valores:** exatamente `normal`, `atencao` ou `critico` (minúsculas, sem acento). Além de `estado` só vai `ocupacao_pct` (abaixo); nunca limiares nem o código da lixeira.
- **Origem:** o estado **derivado dos alertas abertos** da lixeira (CLAUDE.md §12.1: crítico aberto = `critico`; só atenção aberta = `atencao`; nenhum = `normal`), lido **depois** do commit do lote (`AlertaService::situacao()`). Respeita os limiares e a histerese da própria lixeira e nunca é recalculado a partir de uma leitura isolada: com a histerese, 69 % depois de `atencao` continua `atencao` (fecha abaixo de 65 %), e 89 % depois de `critico` continua `critico` (fecha abaixo de 85 %); partindo de `normal`, 69 % é `normal`, 70 % abre `atencao` e 90 % abre `critico` (limiares padrão 70/90/5).
- **De qual lixeira:** a da **instalação ativa do dispositivo autenticado** (o mesmo `instalacao` que o token resolve), nunca um valor vindo do corpo. Dois dispositivos em lixeiras diferentes recebem cada um o estado da sua.
- **Duplicidade e rejeição:** um lote com ao menos uma `aceita` ou `duplicada` traz o estado atual (reenvio após resposta perdida recebe o estado, sem reavaliar nada). Um lote só com `rejeitada` **não traz o campo**: nada foi confirmado, e uma lixeira que nunca recebeu leitura válida também resulta em `normal` por derivação, o que não pode acender o LED verde.
- **O campo também é omitido** se a avaliação dos alertas falhou neste lote (as leituras são gravadas mesmo assim, Etapa 17; o estado lido seria o anterior a elas) ou se a leitura do estado falhou (a resposta continua 200; a falha vai para o log).
- **Leituras retroativas** não mudam o estado (a fronteira temporal do §12.1 as deixa só no histórico).
- **O que o firmware faz** (`firmware/src/estado_ocupacao.h`): o estado vale **3 × `intervalo_envio_s`** a partir da resposta que o trouxe (90 s com 30 s); sem nova confirmação, os três LEDs apagam. Campo ausente, valor fora dos três, resposta inválida, falha de rede e qualquer resposta que não seja 200 **não acendem LED nenhum** e nunca viram `normal`. A cada boot o estado começa desconhecido (nada é guardado na NVS). Clientes que não conhecem o campo o ignoram (§1).

#### `lixeira.ocupacao_pct` (ocupação para a OLED do firmware)

Segundo campo **aditivo** dentro do mesmo objeto `lixeira` (compatível, §11): a OLED do ESP32 mostra `Ocup.: 59%`. O firmware **não calcula ocupação**; mostra o que o Laravel devolve, que é **exatamente a ocupação operacional do dashboard** (`ocupacao_operacional.valor_pct` de `GET /lixeiras`, CLAUDE.md §13 Etapa 35), calculada por `ConsultaLixeiras::ocupacaoOperacional()` depois do commit do lote (`TelemetriaService::ocupacaoParaDispositivo()`). A distância bruta do HC-SR04 continua sendo enviada e gravada como antes.

```json
"lixeira": {"estado": "atencao", "ocupacao_pct": 59}
```

- **Valores:** inteiro de 0 a 100, com a base de sempre: a `ocupacao_pct` da leitura de maior `medido_em` da lixeira (todas as instalações); leitura retroativa não a substitui.
- **`null` explícito** = a ocupação é desconhecida **agora**: a lixeira não tem nenhuma leitura, ou uma coleta é posterior à última medição de uma lixeira **real** ("aguardando confirmação", sem leitura artificial de 0 %). O firmware mostra `Ocup.: --%`. Em lixeira simulada (dispositivo anterior e atual simulados), a coleta posterior vale 0, como no dashboard.
- **Chave omitida** só quando a leitura do banco falhou (a resposta continua 200; a falha vai para o log). O firmware, sem a chave, não muda o que já mostra.
- **Independente de `estado`:** `lixeira` pode trazer só `ocupacao_pct` (por exemplo num lote só com `rejeitada`, que omite o `estado`) ou só `estado`. Quem lê não pode supor um pelo outro. Autenticação falha (401/403/409) nunca traz `lixeira`.
- **De qual lixeira:** a da instalação ativa do dispositivo autenticado, nunca do corpo.
- **O que o firmware faz** (`firmware/src/ocupacao_regras.h`): só um inteiro JSON de 0 a 100 vale; `null`, texto, decimal (59.5) e fora da faixa viram `--%`, nunca 0 %. O valor vale o mesmo prazo do estado (**3 × `intervalo_envio_s`**) e depois volta a `--%`; a cada boot começa em `--%` (nada na NVS). Falha de rede e respostas que não sejam 200 não alteram nem inventam valor.

### 5.7 Erros da requisição inteira

Valem os códigos do §4.2 (`400, 401, 403, 409, 413, 415, 422, 429, 500, 503`). Exemplos:

```json
{"erro": {"codigo": "sem_instalacao_ativa", "mensagem": "O dispositivo não tem instalação ativa em nenhuma lixeira. Peça ao administrador para vinculá-lo a uma lixeira.", "detalhes": {}}}
{"erro": {"codigo": "nao_autenticado", "mensagem": "Token ausente ou inválido.", "detalhes": {}}}
{"erro": {"codigo": "validacao_falhou", "mensagem": "Os dados enviados são inválidos.", "detalhes": {"leituras": ["O campo leituras deve ter de 1 a 50 itens."]}}}
```

### 5.8 Quando um item vira `rejeitada`

| Causa | `erro.codigo` | Chave em `detalhes` |
|---|---|---|
| Falta `boot_count`, `sequencia`, `distancia_mm` ou `rssi`; valor de tipo errado, `null` ou fora da faixa do §5.1 | `validacao_falhou` | nome do campo |
| Item não é objeto JSON (ex.: `"leituras": [42]` ou lista não vazia) | `validacao_falhou` | `leitura` |
| `medido_em` fora do formato (§1), sufixo diferente de `Z` ou data inexistente (`2026-02-30`) | `validacao_falhou` | `medido_em` |
| Nenhum **ou** os dois entre `medido_em` e `uptime_ms` | `validacao_falhou` | `medido_em` |
| `uptime_ms` sem `uptime_envio_ms` no envelope | `validacao_falhou` | `uptime_ms` |
| `uptime_ms > uptime_envio_ms` | `validacao_falhou` | `uptime_ms` |
| Tempo final fora da faixa de plausibilidade (§7.2) | `tempo_invalido` | `medido_em` ou `uptime_ms` |
| Banco recusou o item | `erro_persistencia` | — |

---

## 6. `POST /api/v1/eventos`

Registra **um** evento pontual (algo que aconteceu), separado da telemetria (algo que foi medido). **Um evento por requisição**, sem lote.

**Autenticação, cabeçalhos, 401/403/409, `ultimo_contato_em`, 400/413/415 e rate limit: idênticos à telemetria. O balde de 10/min é o mesmo**: um `boot` mais uma fila de telemetria no mesmo minuto podem dar 429 (use `Retry-After`).

### 6.1 Corpo

| Campo | Tipo | Obrig. | Limites | Observação |
|---|---|---|---|---|
| `tipo` | string | **Sim** | `boot`, `rfid_lido`, `aproximacao_pir`, `tampa_aberta`, `erro_sensor`, `wifi_reconectado` | Outro valor = 422 (CHECK `chk_eventos_tipo`). |
| `ocorrido_em` | string ISO UTC `Z` | Um dos dois | §1 | Modo A. |
| `uptime_ms` | inteiro | Um dos dois | ≥ 0 ms | Modo B. |
| `uptime_envio_ms` | inteiro | Condicional | ≥ 0 ms | No **corpo** do evento; obrigatório com `uptime_ms`. |
| `payload` | objeto JSON | Não | ≤ 2048 bytes compactos | Omitido = `{}`. **Precisa ser objeto**: `[]`, lista, texto, número, booleano e `null` = 422. `{}` é aceito. O caractere `\u0000` = 422. Não há `firmware` no nível do evento. |

As regras de tempo são as do §7 (mesma implementação da telemetria).

### 6.2 `payload` sugerido por tipo

A API **não valida o conteúdo** além de ser objeto de até 2 KB; os campos abaixo são convenção do projeto.

| `tipo` | Quando enviar | `payload` sugerido |
|---|---|---|
| `boot` | Logo após (re)iniciar e conectar. | `{"boot_count": 3, "firmware": "0.3.1", "motivo_reset": "power_on", "relogio_sincronizado": true, "fonte_relogio": "ntp"}`. `motivo_reset`: `power_on`, `watchdog`, `brownout`, `software`, `desconhecido`. `fonte_relogio`: `ntp`, `rtc`, `nenhum`. Descrevem o relógio **só na inicialização** (ele pode ser sincronizado depois). |
| `rfid_lido` | Cartão lido. | `{"uid": "769F8C06"}`: hexadecimal **sem separadores**, 8, 14 ou 20 caracteres (4, 7 ou 10 bytes), maiúsculas ou minúsculas (a API normaliza para maiúsculas). O UID identifica pessoa: ver 15.6. **Com UID válido, tenta registrar uma coleta** (§6.5.1). |
| `aproximacao_pir` | Presença detectada. | `{"duracao_ms": 3200}` |
| `tampa_aberta` | Tampa aberta. | `{"duracao_s": 12}` |
| `erro_sensor` | Sensor falhou (§10). | `{"sensor": "hc_sr04", "codigo": "timeout_eco", "tentativas": 3, "boot_count": 3, "sequencia": 44}`. `sensor`: `hc_sr04`, `hx711`, `ds18b20`. `codigo`: `timeout_eco`, `fora_de_faixa`, `nao_responde`, `valor_invalido`. |
| `wifi_reconectado` | Wi-Fi caiu e voltou. | `{"indisponivel_s": 420, "rssi": -72}` |

### 6.3 Exemplo e resposta — HTTP 201

```json
{"tipo": "boot", "ocorrido_em": "2026-10-10T14:00:05Z",
 "payload": {"boot_count": 3, "firmware": "0.3.1", "motivo_reset": "power_on", "relogio_sincronizado": true, "fonte_relogio": "ntp"}}
```

Sem relógio: `{"tipo": "boot", "uptime_ms": 1800, "uptime_envio_ms": 1800, "payload": {"boot_count": 4, "relogio_sincronizado": false, "fonte_relogio": "nenhum"}}`.

```json
{"evento": {"id": 9001, "tipo": "boot", "ocorrido_em": "2026-10-10T14:00:05Z", "recebido_em": "2026-10-10T14:00:06Z"}}
```

Os instantes da resposta saem sem fração (o banco guarda microssegundos).

`rfid_lido` ganha, **além** de `evento`, o campo `coleta` (§6.5.1); os outros tipos continuam com o corpo acima, sem `coleta`.

### 6.4 Erros específicos

| HTTP | `erro.codigo` | Causa | `detalhes` |
|---|---|---|---|
| 422 | `validacao_falhou` | `tipo` ausente/inexistente; `payload` inválido (não objeto, > 2 KB, `\u0000`); erro estrutural de tempo (§5.8) | campo: `tipo`, `payload`, `ocorrido_em`, `uptime_ms`, `uptime_envio_ms` |
| 422 | `tempo_invalido` | Tempo final fora da faixa (§7.2) | `ocorrido_em` ou `uptime_ms` |

### 6.5 Regras e limitações

- **`boot` NÃO atualiza `dispositivos.firmware`**: só a telemetria atualiza.
- **Só `rfid_lido` com UID válido pode criar coleta** (§6.5.1). Nenhum outro tipo cria.
- **Eventos não têm idempotência** (a tabela não tem chave única): reenviar após resposta perdida cria um segundo registro. O firmware reenvia evento **só em timeout/5xx/429**, nunca depois de um 201. Para `rfid_lido`, o reenvio vira outro evento, mas **a coleta não duplica**: a janela de 60 s por lixeira responde `duplicada`.

### 6.5.1 Coleta por RFID (`rfid_lido`)

O dispositivo diz **apenas** "li este UID". A lixeira vem da instalação ativa do token; a pessoa, do cadastro do cartão. O firmware **nunca** envia lixeira, usuário, organização, ocupação ou horário de coleta.

**O UID não é autenticação.** É um número de série que qualquer leitor lê e copia. A confiança vem do token do dispositivo (instalação ativa) **somado** ao cartão cadastrado num usuário ativo da **mesma organização da lixeira**. O UID fica em texto claro (`usuarios.tag_rfid_uid`, `coletas.tag_rfid_uid`), com acesso restrito: nenhuma resposta da API o devolve (15.6).

A coleta (`origem = "rfid"`, com `usuario_id`, `evento_id` e `tag_rfid_uid`) só nasce se **todas** as condições valem:

1. `payload.uid` é uma string no formato acima (senão `uid_invalido`; ausente ou `null`, `sem_uid`);
2. dispositivo e lixeira da instalação são da mesma organização (senão `recusada`/`inconsistencia_organizacao`);
3. o UID está cadastrado num usuário **dessa** organização (o mesmo UID em outra organização é `cartao_desconhecido`, sem revelar que existe);
4. o usuário é `admin` ou `operador`, está **ativo**, a organização está **ativa** e a `LixeiraPolicy::registrarColeta` o autoriza (senão `recusada`/`cartao_nao_autorizado`);
5. passam as regras do registro de coleta, as **mesmas da coleta manual** (`ColetaService`): janela de deduplicação de 60 s **por lixeira**, `ocupacao_antes` da última leitura até o instante do toque (sem leitura: `recusada`/`sem_leitura`), e a regra das duas coletas sem medição (lixeira real: `recusada`/`sem_medicao_apos_coleta`; simulada: grava 0). Os alertas abertos até o toque são resolvidos com `motivo_resolucao = "coleta"`.

`ocorrida_em` da coleta = `ocorrido_em` do evento (mundo físico, modo A ou B). Evento e coleta são gravados **na mesma transação**, com a lixeira travada: uma falha inesperada (500) desfaz os dois. Uma recusa de regra **não** desfaz o evento, que é a trilha de que o cartão foi lido.

Resposta **201** sempre que o evento foi gravado, com `coleta`:

```json
{"evento": {"id": 9002, "tipo": "rfid_lido", "ocorrido_em": "2026-10-10T14:30:30Z", "recebido_em": "2026-10-10T14:31:00Z"},
 "coleta": {"resultado": "registrada"}}
```

| `coleta.resultado` | Significado | Coleta criada? |
|---|---|---|
| `registrada` | Coleta nova gravada. | Sim |
| `duplicada` | Já existe coleta da lixeira a até 60 s; nada novo (o evento foi gravado). | Não |
| `cartao_desconhecido` | UID válido sem usuário nessa organização. | Não |
| `recusada` | Cartão conhecido, mas a coleta não pode ser registrada; `coleta.motivo`: `cartao_nao_autorizado`, `sem_leitura`, `sem_medicao_apos_coleta`, `inconsistencia_organizacao`. | Não |
| `uid_invalido` | `uid` presente, mas fora do formato (o evento é gravado como chegou). | Não |
| `sem_uid` | `uid` ausente ou `null`: comportamento anterior, só o evento. | Não |

A resposta **nunca** traz nome, e-mail, id de usuário, id de coleta nem o UID. Um UID inválido **não** dá 422: o evento é aceito e a coleta, recusada (o firmware não precisa tratar erro de validação para esse caso).

**Quando aproximar o cartão.** A coleta encerra os alertas abertos **no instante do toque**. O cartão deve ser aproximado **imediatamente antes do esvaziamento**; depois, **uma nova medição** do dispositivo confirma o nível (numa lixeira real, a ocupação fica "aguardando confirmação" até lá). Tocar o cartão **com a lixeira ainda cheia** encerra o alerta, e a leitura seguinte pode abri-lo de novo; tocar **depois** de esvaziada e já medida registra `ocupacao_antes` baixa.

---

## 7. Tempo: `medido_em`, `uptime_ms` e plausibilidade

### 7.1 Dois modos (exatamente um por item/evento)

- **Modo A, absoluto:** `medido_em` / `ocorrido_em`, ISO UTC com `Z`. Exige relógio confiável.
- **Modo B, relativo ao boot:** `uptime_ms` no item **e** `uptime_envio_ms` no envelope (evento: no corpo). A API calcula, em milissegundos:

```
medido_em = recebido_em − (uptime_envio_ms − uptime_ms)
```

Exemplo: `uptime_ms = 540000`, `uptime_envio_ms = 600000`, recebido às `14:31:00Z` → `medido_em = 14:30:00Z`.

**Não existe "omitir tudo e a API usa `recebido_em`"** (corromperia o histórico de dados em buffer).

Limitações do modo B: só vale dentro do **mesmo boot** (o uptime zera ao reiniciar, então um buffer guardado em flash antes de um reboot não pode usar `uptime_ms`); `uptime_envio_ms` deve ser **relido a cada tentativa de envio** (reusar valor antigo desloca todo o lote); o atraso de rede adiciona erro de alguns ms/s.

### 7.2 Plausibilidade (tempo final, nos dois modos)

O limite depende de `dispositivos.tipo` (lido do banco; **nunca vem do payload**). Limites **inclusivos**, comparação com frações de segundo; `recebido_em` é o relógio do servidor, capturado uma vez por requisição.

| Tipo | Mais antigo aceito | Mais novo aceito |
|---|---|---|
| `real` | `recebido_em` − 30 dias (30 × 24 h) | `recebido_em` + 5 min |
| `simulado` | `2025-01-01T00:00:00Z` | `recebido_em` + 5 min |

Fora da faixa: item `rejeitada` / evento 422, `erro.codigo = "tempo_invalido"`. Isso barra o relógio "1970" de um ESP32 não sincronizado que use o modo A. Valores sujeitos a ajuste após testes com o hardware real (15.1).

### 7.3 Estado do relógio do ESP32 (PENDENTE)

A **estratégia de sincronização de relógio do ESP32 (NTP, RTC ou só `uptime_ms`) não está decidida**; o contrato aceita os dois modos para não impor uma. O banco **não registra a qualidade** do horário (exato × calculado por offset) e não existe coluna para isso. O evento `boot` (`relogio_sincronizado`, `fonte_relogio`) dá só uma pista do estado **na inicialização**, não ao longo do boot. O firmware pode usar `recebido_em` da resposta como referência, mas o contrato não define como (§15, 15.1).

---

## 8. Idempotência e reenvio

**Chave:** `UNIQUE (instalacao_id, boot_count, sequencia)`. A API grava com `ON CONFLICT ... DO NOTHING` e o que não foi inserido volta `duplicada`.

- **O primeiro registro vence**, mesmo que o reenvio traga valores diferentes; o `recebido_em` original é preservado. A leitura é imutável.
- Só itens `aceita` reavaliam alertas (nunca `duplicada`).

**Regras para o firmware:**

1. `boot_count` sobe **uma vez por boot** e é gravado na NVS **antes** da primeira leitura do boot.
2. `sequencia` começa em 0 a cada boot e **nunca repete** dentro do boot (buracos são normais).
3. Reenviar = reenviar **o mesmo** `(boot_count, sequencia)`. Nunca renumerar.
4. Se a NVS for apagada e `boot_count` reiniciar, leituras novas podem colidir com antigas e ser descartadas **em silêncio** como `duplicada`. Preserve a NVS.

| Resposta | Interpretação | Ação |
|---|---|---|
| 200 + `aceita` / `duplicada` | Gravada | Remover da fila |
| 200 + `rejeitada` | Item inválido | Remover da fila + log |
| Timeout / conexão caiu | **Desconhecido** | Reenviar o mesmo lote (a idempotência resolve) |
| 401, 403, 409, 429, 5xx | Não processado | Manter na fila, tentar depois |

---

## 9. Derivados e alertas

O dispositivo envia **só dado bruto** (`distancia_mm`, `peso_raw`, `temperatura_c`, `rssi`); o backend calcula e grava `ocupacao_pct` e `peso_kg`. Esses dois, se enviados, são **ignorados**. O bruto nunca é sobrescrito.

- `ocupacao_pct = (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100`, arredondado ao inteiro e limitado a 0–100 (`distancia_mm` é gravada como veio, mesmo fora da faixa). Ex.: altura 600, zona morta 20, distância 412 → 32 %.
- `peso_kg = (peso_raw − peso_offset) / peso_escala` (3 casas); `NULL` sem `peso_raw` ou sem calibração da instalação (o MVP ainda não calibra peso); negativo → 0.
- Fórmulas completas, clamps e arredondamentos: ver `arquitetura-backend.md`.

**Alertas (o dispositivo não os vê):** a API avalia `nivel_atencao`/`nivel_critico` ao gravar cada leitura `aceita` (limiares da lixeira, com histerese). **Uma leitura abre e uma leitura fecha o alerta** (sem debounce de 3 leituras desde a Etapa 34). A resposta de telemetria não informa alertas nem limiares. Alerta por silêncio do dispositivo e por temperatura **não** estão implementados.

---

## 10. Falha de sensor

`distancia_mm` é obrigatório: **se o HC-SR04 falhar, não envie leitura** e não invente valor (0, 9999, a última medida).

| Falha | Ação |
|---|---|
| HC-SR04 sem eco / fora de faixa em todas as amostras | Não enviar leitura; enviar evento `erro_sensor` (`sensor: "hc_sr04"`). |
| HX711 falhou, HC-SR04 ok | Enviar a leitura **sem** `peso_raw` + evento `erro_sensor` (`hx711`). |
| DS18B20 falhou, HC-SR04 ok | Enviar a leitura **sem** `temperatura_c` + evento `erro_sensor` (`ds18b20`). |

`sequencia` é consumida por **todo ciclo de medição**, inclusive o que falhou (buraco `41, 42, 44` = ciclo 43 falhou); a API não exige sequência contígua. Se o sensor falha repetidamente, não envie um evento por ciclo (sugestão: um na primeira falha e outro a cada N ciclos ou ao recuperar).

---

## 11. Versionamento

`/v1` é a versão do contrato. **Compatível (continua em `/v1`):** campo opcional novo na requisição ou na resposta; endpoint novo; tipo de evento novo (antes altera-se o CHECK no SQL); `status`/`erro.codigo` novo (o firmware trata desconhecido pela classe HTTP); afrouxar validação. **Incompatível (exige `/v2`):** remover/renomear campo; mudar tipo, unidade ou significado; tornar obrigatório um campo opcional; mudar o significado de um código HTTP; mudar autenticação ou chave de idempotência; apertar validação.

---

## 12. Guia para o firmware

**Estado do firmware (0.2.0, conferido no código em 07/12/2026):** o ESP32 **envia a telemetria por HTTP/JSON** (`POST /telemetria`, lotes de até 50, modo B de tempo), com fila em RAM de 200 leituras, `boot_count` na NVS, `sequencia` por boot e o intervalo vindo de `configuracao.intervalo_envio_s`. Também envia o evento `rfid_lido` (`RFID_COLETA_HABILITADA = true`). **Não implementados no firmware:** os eventos `boot`, `erro_sensor` e `wifi_reconectado` (a falha do sensor só deixa de gerar leitura) e a fila que sobreviva a reinício. Detalhes: `firmware/README.md` e `docs/arquitetura-firmware.md`.

**Boot**
1. Ler `boot_count` da NVS, somar 1, **gravar de volta** e guardar em RAM (primeiro boot = 1). `sequencia = 0`.
2. Conectar ao Wi-Fi (reconectar sempre que cair).
3. Enviar o evento `boot` (§6.2).

**A cada ciclo (`intervalo_envio_s`, padrão 900 s)**
1. Amostrar o HC-SR04 e consolidar (ex.: mediana), contando `leituras_rejeitadas`. Se falhou: §10.
2. Ler `rssi` (`WiFi.RSSI()`) e, se existirem, peso e temperatura.
3. Montar o item (`boot_count`, `sequencia`, `medido_em` **ou** `uptime_ms`, `distancia_mm`, `rssi` + opcionais) e pôr na **fila local**.
4. Incrementar `sequencia` (inclusive em ciclo que falhou).

**Enviar:** pegar até **50** itens (os mais antigos primeiro); montar o envelope (`firmware` opcional; `uptime_envio_ms` **lido agora** se algum item usa `uptime_ms`); `POST /api/v1/telemetria` com timeout de 10 s.

| Resposta | Ação |
|---|---|
| 200 | Remover da fila todo item `aceita`, `duplicada` ou `rejeitada` (log nas rejeitadas). Aplicar `configuracao.intervalo_envio_s` (§5.6) e, se vierem, `lixeira.estado` e `lixeira.ocupacao_pct` (§5.6.1; sem o campo, nada muda). Havendo fila, enviar o próximo lote. |
| 400 / 413 / 415 / 422 | Bug do firmware: registrar. 413: reduzir o lote. Não reenviar o mesmo corpo em loop; descartar o lote após algumas tentativas. |
| 401 / 403 | Manter a fila; tentar de novo a cada ~1 h. |
| 409 | Manter a fila; *backoff* longo (ex.: 15 min). |
| 429 | Esperar `Retry-After` segundos. |
| 500 / 503 / timeout / sem rede | Manter a fila; *backoff* exponencial (5 s, 10 s, 20 s... até `intervalo_envio_s`). |

**Store-and-forward:** a fila é um buffer circular de tamanho fixo (descarta o **mais antigo** quando enche). Ao reconectar, esvazie a fila em lotes de até 50 e só depois volte ao ritmo normal; envie o evento `wifi_reconectado`. Reenviar é sempre seguro (§8). Respeite o limite de 10 requisições/min (§4.3).

**Erros comuns:** enviar `ocupacao_pct`/`peso_kg`; número como texto (`"412"`); data sem `Z` ou em horário local; `85.0` do DS18B20 como temperatura válida; renumerar `sequencia` no reenvio; não persistir `boot_count`; reusar `uptime_envio_ms` antigo; enviar `null` em campo opcional.

---

## 13. Dispositivos simulados (nota de compatibilidade)

Para a API, um dispositivo `tipo = 'simulado'` é igual a um real: mesmo token, mesmos endpoints; a diferença é só a faixa retroativa do §7.2 (a partir de 2025-01-01) e a identificação visual no dashboard. O simulador externo em Python foi **removido**; as leituras que ele gravou continuam no banco como dados simulados. O simulador manual do dashboard **não** usa esta API (entra pela sessão do admin: `contrato-simulacao.md`). Para dispositivos simulados `boot_count` é um *namespace* de idempotência, não uma contagem de boots físicos (`CLAUDE.md` §11.2).

---

## 14. Exemplos `curl` (Git Bash)

```bash
BASE=http://localhost:8000/api/v1
TOKEN='17.q3F8vK2mXb9LtR7yZc1WnH4dJp0AsEu6GoIeYkVxM5w'   # dispositivo COM instalação ativa
post() { curl -i -X POST "$BASE/$1" -H "Authorization: Bearer ${TOKEN_USADO:-$TOKEN}" \
         -H "Content-Type: application/json" -H "Accept: application/json" -d "$2"; }
```

| Caso | Comando | Esperado |
|---|---|---|
| Lote com 1 leitura | `post telemetria '{"leituras":[{"boot_count":1,"sequencia":0,"medido_em":"2026-10-10T14:30:00Z","distancia_mm":412,"rssi":-67}]}'` | 200, `resultados[0].status = "aceita"` |
| Duplicata | repetir o comando acima | 200, `"duplicada"` (uma só linha no banco) |
| Sem relógio (modo B) | `post telemetria '{"uptime_envio_ms":600000,"leituras":[{"boot_count":2,"sequencia":0,"uptime_ms":60000,"distancia_mm":420,"rssi":-70},{"boot_count":2,"sequencia":1,"uptime_ms":360000,"distancia_mm":418,"rssi":-70}]}'` | 200, 2 `aceita`; `medido_em` = hora do servidor − 540 s e − 240 s |
| Item sem `distancia_mm` | `post telemetria '{"leituras":[{"boot_count":1,"sequencia":5,"medido_em":"2026-10-10T14:30:00Z","rssi":-67}]}'` | 200, `rejeitada`, `detalhes.distancia_mm` |
| Relógio de 1970 | mesmo item com `"medido_em":"1970-01-01T00:00:10Z"` | 200, `rejeitada`, `tempo_invalido` |
| Lote vazio | `post telemetria '{"leituras":[]}'` | 422 `validacao_falhou` |
| JSON quebrado | `post telemetria '{"leituras":[{'` | 400 `json_invalido` |
| Token errado | `TOKEN_USADO='17.segredo_errado' post telemetria '{...}'` | 401 `nao_autenticado` (igual para `id` inexistente ou sem cabeçalho) |
| Sem instalação ativa | `TOKEN_USADO='18.<token sem instalação>' post telemetria '{...}'` | 409 `sem_instalacao_ativa` |
| Evento `boot` | `post eventos '{"tipo":"boot","ocorrido_em":"2026-10-10T14:00:05Z","payload":{"boot_count":3,"firmware":"0.3.1"}}'` | 201 |
| Evento inválido | `post eventos '{"tipo":"alarme","ocorrido_em":"2026-10-10T14:00:05Z"}'` ou `..."payload":[1,2,3]}` | 422 |

---

## 15. Pendências

| Id | Assunto | Estado |
|---|---|---|
| 15.1 | Estratégia de relógio do ESP32 (NTP/RTC/`uptime_ms`), uso de `recebido_em`, marcar horário estimado no schema (exigiria coluna nova) e ajuste dos limites de §7.2 após testes com hardware real. | **Em aberto** |
| 15.2 | Quando e como o firmware aplica `configuracao.intervalo_envio_s` e se o persiste na NVS. | **Em aberto (firmware)** |
| 15.3 | Eventos sem idempotência: a coleta por `rfid_lido` é deduplicada no nível da coleta (janela de 60 s por lixeira, §6.5.1). **Backend implementado (Etapa 41); firmware com o envio implementado e LIGADO (`RFID_COLETA_HABILITADA = true` desde o commit `b8be1c6`; Etapa 42, `firmware/README.md` §8.8), validado em placa em 06/12/2026.** Heurística: duas coletas legítimas em menos de 60 s viram uma. | **Backend e firmware prontos; heurística de 60 s continua (sem idempotência por evento)** |
| 15.4 | Rate limit de 20/min por IP em falhas de autenticação e mitigação de tempo do bcrypt (§2.2). | **Não implementado** |
| 15.5 | HTTPS na demonstração (hoje HTTP em rede local) e certificado no ESP32. | **Em aberto** |
| 15.6 | UID de cartão RFID em claro × hash (dado pessoal). **Decidido (Etapa 41): em claro**, como o schema já prevê (`usuarios.tag_rfid_uid`, `coletas.tag_rfid_uid`), com validação e normalização (`CartaoRfid`) e acesso restrito: nenhuma resposta da API o devolve, e o vínculo é feito por comando de servidor. Não é autenticação segura. Hash exigiria mudar o schema e perderia o UID que o monitor serial mostra. | Decidido (revisitar antes de uso real) |
| 15.7 | Fórmula de `ocupacao_pct` aprovada, sujeita a ajuste após calibração com o hardware real. | Calibração pendente |
| 15.8 | Lixeira inativa recebendo telemetria: **decidido**, a API grava normalmente (§3). Organização inativa continua aceitando telemetria (§3, pendência de segurança). | Decidido / pendência de organização |
| 15.9 | Integração do envio HTTP/JSON, fila e NVS no firmware (§12). | **Não iniciado** |
