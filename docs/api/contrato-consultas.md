# RenVia — Contrato das consultas do dashboard (v1)

Contrato das rotas de **leitura** que o **frontend React** usa para montar o dashboard (Etapa 19): lixeiras, histórico de leituras e alertas. Todas usam a autenticação de usuário da Etapa 18 (sessão por cookie, `docs/api/contrato-usuarios.md`) e respeitam o isolamento por organização (`CLAUDE.md` §7). O contrato dos **dispositivos** está em `contrato-telemetria.md`.

O **formato único de erro** vale para toda a API, inclusive para o 422 de filtro e de paginação inválidos:

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

---

## 1. Convenções

| Assunto | Regra |
|---|---|
| Autenticação | Cookie de sessão. Sem sessão: **401 `nao_autenticado`**. Todas são `GET`: não exigem `X-XSRF-TOKEN`. |
| Quem vê o quê | **Superadmin:** nenhuma (Etapa 24): **403 `acesso_negado`** em todas estas rotas, nunca lista vazia. **Admin e operador:** só a própria organização (o operador lê o mesmo que o admin; o schema não tem permissão por lixeira). A organização **nunca** vem do frontend. |
| Outra organização | **404 `recurso_nao_encontrado`**, com corpo **idêntico** ao de um id que não existe. Nunca 403: um 403 revelaria que o recurso existe. |
| Nomes | `snake_case`, em português. Cada resposta traz o dado em uma chave nomeada (`lixeiras`, `lixeira`, `leituras`, `alertas`). |
| Números | Números JSON. `ocupacao_pct` é inteiro; `peso_kg`, `temperatura_c`, `latitude`, `longitude` e `valor_disparo` são decimais; ausência é `null`. |
| Instantes | ISO 8601 em **UTC**, sufixo `Z`, **milissegundos**: `2026-11-02T18:45:00.000Z`. Veja §1.1. |
| Estado da lixeira | `normal`, `atencao` ou `critico`. **Derivado** dos alertas abertos (`CLAUDE.md` §12.1): não existe como coluna. |
| Origem | `real`, `simulado` ou `sem_dispositivo`. Vem do tipo do dispositivo da **instalação ativa**. É sempre um texto, **nunca `null`** (veja §1.3). |
| Paginação | Parâmetros `pagina` (a partir de 1) e `por_pagina`. A resposta traz `paginacao: {pagina, por_pagina, total, ultima_pagina}`. |
| Valor fora do limite | **422 `validacao_falhou`**, com `detalhes` por campo. A API **nunca ajusta em silêncio**: um `por_pagina=1000` que virasse 500 faria o cliente achar que recebeu o que pediu. |
| Página além da última | 200 com lista vazia (não é erro). |
| Parâmetro desconhecido | Ignorado. |

### 1.1 Milissegundos: a saída trunca, o banco guarda microssegundos

O banco guarda os instantes das leituras com **microssegundos** (a ingestão preserva a fração que o dispositivo enviou, `CLAUDE.md` §6.6). A API devolve **milissegundos**, que é o que o `Date` do JavaScript lê com segurança em qualquer navegador. A saída **trunca** (não arredonda). É uma decisão consciente, não um descuido.

Consequência: duas leituras que só diferem nos microssegundos aparecem com o mesmo texto, mas a **ordem** da lista continua correta, porque quem ordena é o banco, com todos os microssegundos (depois o `id`).

Instantes **enviados** pelo cliente (`de`, `ate`): `2026-11-02T18:45:00Z` ou com exatamente 3 dígitos de fração (`...:00.500Z`). Sem o `Z`, com offset (`+00:00`) ou com microssegundos: 422.

### 1.2 Ordenação: sempre `medido_em`

As leituras são ordenadas **sempre por `medido_em`** (quando o dispositivo mediu), com `id` como desempate determinístico. **Nunca** por `recebido_em` nem só por `id`: a regra (c) da Etapa 17 permite gravar leituras retroativas (uma fila descarregada depois de uma queda de rede), e uma leitura medida há 3 horas pode chegar agora com `recebido_em` recente e `id` maior. Ordenar errado mostraria 95 % para uma lixeira que está em 40 %.

Isto vale para o histórico **e** para a `ultima_leitura` da listagem e do detalhe.

### 1.3 Origem real × simulado

`CLAUDE.md` §10.1: o dashboard **precisa** distinguir dispositivo real de simulado. A informação vem de `dispositivos.tipo`, resolvida pela instalação ativa (não existe campo na lixeira).

Lixeira **sem instalação ativa** não tem tipo: a origem é o texto **`sem_dispositivo`**, e `dispositivo` é `null`. Não é `null` de propósito: `null` é falso em JavaScript e viraria "—" na tela sem ninguém notar. Teste `origem === "real"` / `"simulado"` / `"sem_dispositivo"` explicitamente.

Cada leitura também diz **qual dispositivo a mediu** (`ultima_leitura.dispositivo`, `leituras[].dispositivo`). Numa lixeira que trocou de ESP32 isso pode diferir da origem de hoje.

### 1.4 Conectividade (online/offline)

Não existe coluna: é derivada na resposta (`CLAUDE.md` §10.2) de `dispositivo.ultimo_contato_em` (relógio do **servidor**, atualizado em toda requisição autenticada do dispositivo).

| Valor | Quando |
|---|---|
| `online` | `agora − ultimo_contato_em` ≤ **3 × `intervalo_envio_s`** da lixeira (45 min no padrão de 900 s). Exatamente no limite ainda é online. |
| `offline` | Passou do limite. |
| `nunca_comunicou` | `ultimo_contato_em` é `null`. |

O fator 3 (`ConsultaLixeiras::FATOR_OFFLINE`) tolera uma transmissão perdida, que o store-and-forward do contrato de telemetria prevê, e ainda detecta uma ausência real em menos de uma hora. É uma constante nomeada, a ajustar depois dos testes com o ESP32 real: o `CLAUDE.md` §10.2 nunca fixou o valor.

**A última comunicação e a última medição são coisas diferentes:** `dispositivo.ultimo_contato_em` (relógio do servidor, qualquer requisição do dispositivo) × `ultima_leitura.medido_em` (relógio do dispositivo, quando a medição ocorreu).

---

## 2. Códigos de erro

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 401 | `nao_autenticado` | Sem sessão, sessão expirada, ou usuário/organização desativados (contrato de usuários §3). |
| 404 | `recurso_nao_encontrado` | Lixeira inexistente **ou de outra organização** (idênticos). |
| 404 | `rota_nao_encontrada` | `id` não numérico ou com zero à esquerda (a rota não casa). |
| 422 | `validacao_falhou` | Filtro, período ou paginação inválidos. `detalhes` traz `{campo: [mensagens]}`. |
| 500 | `erro_interno` | Erro inesperado. |

`403 acesso_negado` **não deve ocorrer** nestas rotas: o isolamento devolve 404 antes. A `LixeiraPolicy` é só a segunda camada.

---

## 3. `GET /api/v1/lixeiras`

A primeira tela do dashboard. Ordenada por `codigo` (depois `id`).

| Parâmetro | Valores | Padrão |
|---|---|---|
| `pagina` | inteiro ≥ 1 | 1 |
| `por_pagina` | 1 a **100** | 20 |
| `estado` | `normal`, `atencao`, `critico` | todos |
| `origem` | `real`, `simulado`, `sem_dispositivo` | todas |
| `ativo` | `true`, `false` (ou `1`, `0`) | todas (lixeiras desativadas aparecem, com `ativo: false`) |

```json
{
  "lixeiras": [{
    "id": 2, "codigo": "REN-002", "descricao": "…", "ativo": true,
    "organizacao": {"id": 1, "nome": "FHO — Fundação Hermínio Ometto"},
    "latitude": -22.376053, "longitude": -47.370109,
    "origem": "simulado",
    "dispositivo": {
      "id": 2, "codigo": "SIM-002", "tipo": "simulado",
      "ultimo_contato_em": "2026-11-02T19:07:24.618Z",
      "conectividade": "offline"
    },
    "ultima_leitura": {
      "id": 51234, "medido_em": "2026-11-02T18:45:00.000Z",
      "ocupacao_pct": 27, "peso_kg": null,
      "dispositivo": {"id": 2, "codigo": "SIM-002", "tipo": "simulado"}
    },
    "ultima_coleta_em": null,
    "ocupacao_operacional": {"valor_pct": 27, "base": "medicao", "referencia_em": "2026-11-02T18:45:00.000Z"},
    "estado": "normal",
    "alertas_abertos": 0
  }],
  "paginacao": {"pagina": 1, "por_pagina": 20, "total": 20, "ultima_pagina": 1}
}
```

- `latitude` e `longitude` (**acrescentados no ajuste final da Etapa 25, mudança aditiva**: nenhum campo, tipo, ordem de itens, paginação ou regra de isolamento mudou) são os mesmos números do detalhe (§4), em graus decimais, sempre números JSON (nunca texto nem `null`; a coluna é `NOT NULL`). **O par exato `(0, 0)` é a convenção "localização não cadastrada"**: o servidor o devolve como está e quem exibe decide não desenhar o ponto. Vêm da própria linha da lixeira: **não custam nenhuma consulta a mais** (continuam 6, abaixo). Existem para o mapa não precisar pedir `GET /lixeiras/{id}` de cada lixeira só para saber onde ela está (antes: 1 listagem + N detalhes; agora: 1 listagem).
- `dispositivo` é o da **instalação ativa** (`null` sem ela).
- `ultima_coleta_em` (**acrescentado na Etapa 33, mudança aditiva**: nenhum campo, tipo, ordem ou regra mudou) é o instante `ocorrida_em` (§1.1) da **última coleta** da lixeira (maior `ocorrida_em`, não a última gravada), ou `null` sem coleta. É **só informativo**: não altera `estado`, alertas, leituras nem coletas. Serve para o cliente saber se a última medição ficou **antes** de uma coleta: se `ultima_coleta_em` > `ultima_leitura.medido_em` (comparando os instantes, não os textos), a ocupação mostrada é a de antes da coleta e a atual é **desconhecida** até chegar uma nova leitura (a coleta encerra o episódio de alerta, mas não mede). Coleta no mesmo instante da medição não é posterior. **Desde a Etapa 35 quem decide é o servidor**, em `ocupacao_operacional` (abaixo); `ultima_coleta_em` continua informativo. O servidor não cria estado novo, não gera leitura e não altera alertas.
- `ocupacao_operacional` (**acrescentado na Etapa 35, mudança aditiva**: nenhum campo, tipo ou regra existente mudou; `ultima_leitura` e `ultima_coleta_em` seguem exatamente como eram) é a ocupação **válida agora**, **calculada pelo servidor** (`ConsultaLixeiras::ocupacaoOperacional()`), sem coluna, sem leitura nova e **sem consulta extra** (usa a última leitura e a última coleta já carregadas; a listagem continua com 7 consultas):

  ```json
  "ocupacao_operacional": { "valor_pct": 0, "base": "coleta_simulada", "referencia_em": "2026-11-16T22:30:25.903Z" }
  ```

  | `base` | Quando | `valor_pct` | `referencia_em` |
  |---|---|---|---|
  | `medicao` | não há coleta, ou a coleta **não é estritamente posterior** à última medição | a ocupação medida | `medido_em` da última leitura |
  | `coleta_simulada` | coleta **estritamente posterior** à última medição numa lixeira **simulada** | **0** (derivado da coleta, **não é medição do HC-SR04**) | `ocorrida_em` da coleta |
  | `anterior_a_coleta` | coleta estritamente posterior numa lixeira **real** (ou sem dispositivo instalado) | **`null`** (ocupação **não confirmada**: aguarda nova leitura; o percentual antigo não é apresentado como atual) | `ocorrida_em` da coleta |
  | `sem_leitura` | a lixeira não tem nenhuma leitura | `null` | `null` |

  **Regras.** (1) A comparação usa os **instantes completos (microssegundos) em UTC**, no banco, nunca os textos desta resposta (que truncam para milissegundos). (2) **Empate** (coleta e medição no mesmo instante): vale a **medição**. (3) Coleta **retroativa** (anterior à última medição) nunca zera uma medição mais recente. (4) Leitura que chega **atrasada** só vira "última" se tiver o maior `medido_em`; uma leitura anterior à coleta não desfaz o zeramento nem a "não confirmação". (5) Coleta com horário **até 5 min à frente** (o formulário aceita) conta como posterior: vale até existir medição depois dela. (6) **Simulada** significa que **os dois** dispositivos envolvidos são simulados: o que fez a última medição **e** o instalado agora (`origem`); se qualquer um é real, ou não há dispositivo, a ocupação fica **não confirmada** e **nunca** vira 0 %. (7) Uma nova leitura posterior à coleta volta a determinar a ocupação (`medicao`). (8) **Coletas já gravadas** que atendem à condição passam a ser apresentadas assim também (é derivado, nada foi alterado no banco).

  **Quatro coisas diferentes, que a tela nunca mistura:** a **última leitura** (`ultima_leitura`: o que o sensor mediu, imutável), a **ocupação operacional** (este campo), o **estado** (`estado`: derivado dos alertas abertos, §12.1) e a **conectividade** (`dispositivo.conectividade`: derivada de `ultimo_contato_em`). Uma lixeira pode estar `normal` (sem alertas abertos) e, ao mesmo tempo, `anterior_a_coleta`: Normal **não** significa esvaziamento confirmado. A coleta **não** atualiza `ultimo_contato_em` e **não** deixa o dispositivo online.
- `ultima_leitura` é a de maior `medido_em` entre **todas as instalações** da lixeira (`null` sem nenhuma leitura). O dispositivo dela pode ser o de uma instalação já encerrada.
- `estado`: o mais grave entre os alertas abertos. Crítico aberto implica atenção aberta (os alertas são aninhados), então `alertas_abertos` de uma lixeira crítica costuma ser 2.
- Lixeira **sem nenhuma leitura**: `ultima_leitura: null` e `estado: "normal"`. A ausência de dado é comunicada por `ultima_leitura: null` (e por `conectividade`), não por um quarto estado.
- Lista vazia (organização sem lixeiras): `{"lixeiras": [], "paginacao": {"pagina": 1, "por_pagina": 20, "total": 0, "ultima_pagina": 1}}`, 200.

**Consultas por requisição: 7, independente do tamanho da página** (count, página, organizações, instalações com dispositivo, últimas leituras, alertas abertos e últimas coletas, esta acrescentada na Etapa 33 sobre `idx_coletas_lixeira_ocorrida`), mais 2 da autenticação por sessão. Ordenar por ocupação ou estado não é oferecido: exigiria a última leitura de todas as lixeiras antes de paginar.

---

## 4. `GET /api/v1/lixeiras/{id}`

Detalhe. Sem parâmetros. 404 para id inexistente **ou de outra organização**.

```json
{
  "lixeira": {
    "id": 1, "codigo": "REN-001", "descricao": "…", "ativo": true,
    "organizacao": {"id": 1, "nome": "…"},
    "latitude": -22.123456, "longitude": -47.654321, "criado_em": "2026-10-05T12:00:00.000Z",

    "altura_util_mm": 260, "zona_morta_mm": 20, "volume_util_l": 10.0, "intervalo_envio_s": 900,
    "limiares": {
      "atencao": {"abre": 70, "fecha": 65},
      "critico": {"abre": 90, "fecha": 85},
      "histerese_pct": 5
    },

    "origem": "real",
    "instalacao_ativa": {
      "id": 1, "iniciada_em": "2026-10-05T12:00:00.000Z", "peso_calibrado": false,
      "dispositivo": {
        "id": 1, "codigo": "ESP32-001", "tipo": "real",
        "ultimo_contato_em": "2026-11-03T13:55:00.000Z", "conectividade": "online",
        "firmware": "nao-reportado", "rssi": -67, "ativo": true
      }
    },
    "instalacoes_anteriores": [
      {"id": 9, "iniciada_em": "…Z", "encerrada_em": "…Z", "dispositivo": {"id": 7, "codigo": "ESP32-000", "tipo": "real"}}
    ],

    "ultima_leitura": {
      "id": 51234, "medido_em": "…Z", "recebido_em": "…Z", "instalacao_id": 1,
      "dispositivo": {"id": 1, "codigo": "ESP32-001", "tipo": "real"},
      "bruto":    {"distancia_mm": 140, "distancia_desvio_mm": 2, "leituras_rejeitadas": 0,
                   "peso_raw": null, "temperatura_c": 24.5, "rssi": -67},
      "derivado": {"ocupacao_pct": 50, "peso_kg": null}
    },
    "ultima_coleta_em": "…Z",
    "estado": "atencao",
    "alertas_abertos": [
      {"id": 9, "tipo": "nivel_atencao", "severidade": "atencao", "aberto_em": "…Z", "valor_disparo": 72.0}
    ]
  }
}
```

- `limiares` traz a abertura **e** o fechamento (com a histerese), úteis como linhas de referência no gráfico.
- `instalacao_ativa` é `null` sem instalação ativa; `instalacoes_anteriores` é `[]` sem histórico.
- `peso_calibrado` diz só **se** há calibração de peso; `peso_offset` e `peso_escala` não são expostos.
- `alertas_abertos` é `[]` quando nada está aberto.
- `ultima_coleta_em`: instante da última coleta ou `null` (mesma regra da listagem, §3; Etapa 33).
- `ocupacao_operacional`: o mesmo objeto da listagem (§3, Etapa 35), calculado pela mesma função, então **listagem e detalhe nunca divergem**. A `ultima_leitura` do detalhe continua trazendo `bruto.distancia_mm` e `derivado.ocupacao_pct` da última medição, mesmo depois de uma coleta: nenhuma distância é inventada para o 0 % operacional.

---

## 5. `GET /api/v1/lixeiras/{id}/leituras`

Histórico de medições da lixeira, **de todas as suas instalações**. As leituras referenciam a instalação, não a lixeira: uma lixeira que trocou de ESP32 tem leituras em mais de uma instalação, e **cada leitura traz o dispositivo da instalação em que foi medida**.

| Parâmetro | Valores | Padrão |
|---|---|---|
| `pagina` | inteiro ≥ 1 | 1 |
| `por_pagina` | 1 a **500** | 50 |
| `de` | instante UTC (§1.1) | `ate` − 24 h |
| `ate` | instante UTC | agora |
| `ordem` | `desc`, `asc` | `desc` |

- **Período `[de, ate)`**: `de` inclusive, `ate` **exclusivo**, para duas janelas seguidas não repetirem a leitura da fronteira. Sem parâmetros: as últimas 24 h.
- **Máximo de 31 dias** (`ate − de`; exatamente 31 dias é aceito) e `de` anterior a `ate`. Fora disso: 422 (`de` ou `ate` em `detalhes`).
- Ordenação: `medido_em`, depois `id`, na direção de `ordem` (§1.2).

```json
{
  "leituras": [{
    "id": 51234, "medido_em": "2026-11-02T18:45:00.000Z", "recebido_em": "2026-11-02T18:45:07.000Z",
    "instalacao_id": 2,
    "dispositivo": {"id": 2, "codigo": "SIM-002", "tipo": "simulado"},
    "bruto":    {"distancia_mm": 183, "distancia_desvio_mm": 2, "leituras_rejeitadas": 0,
                 "peso_raw": null, "temperatura_c": 24.5, "rssi": -61},
    "derivado": {"ocupacao_pct": 27, "peso_kg": null}
  }],
  "periodo": {"de": "2026-11-01T18:45:07.000Z", "ate": "2026-11-02T18:45:07.000Z"},
  "ordem": "desc",
  "paginacao": {"pagina": 1, "por_pagina": 50, "total": 96, "ultima_pagina": 2}
}
```

- **`bruto`** é o que o dispositivo mediu (`CLAUDE.md` §11.1: nunca sobrescrito). **`derivado`** é o que o backend calculou (`ocupacao_pct`, `peso_kg`, `CLAUDE.md` §11.4). Os dois blocos separados existem para o dashboard não confundir um com o outro.
- **`periodo`** traz os valores **efetivos**. Use-os (`de` e `ate`) nas páginas seguintes: com `ate` fixo a lista não "anda" enquanto chegam leituras novas.
- Lixeira sem leituras (ou que nunca teve instalação): `leituras: []`, `total: 0`, 200.

**Para gráficos:** use este mesmo endpoint com `ordem=asc`, um período curto e `por_pagina=500`. 24 h (96 pontos a cada 15 min) cabem em 1 chamada; 7 dias (672) em 2; 31 dias (~2,9 mil) em 6. Se um dia for preciso um gráfico de 30 dias em uma chamada só, a alternativa é agregar no PostgreSQL sob demanda (`date_bin`), sem nova tabela: ver `docs/arquitetura-backend.md`.

**Paginação com total (offset):** `paginate()` do Laravel, não cursor. O período é limitado, então o `COUNT` e o `OFFSET` ficam baratos (medido: 1,2 ms e 0,5 ms com 54 mil leituras). Uma página muito funda de um período longo é o caso mais lento; o teto de 31 dias o limita.

---

## 6. `GET /api/v1/alertas`

Episódios de alerta, **abertos e resolvidos** (o histórico inclui os encerrados). Esta rota é só leitura. Desde a Etapa 20, `reconhecido_em` é preenchido por `POST /alertas/{id}/reconhecer` (`contrato-administracao.md` §2), e `motivo_resolucao` pode ser `"histerese"`, `"coleta"` ou `"manual"`. **`manual` = regularização administrativa** (Etapa 34.1: só o alerta 264 da REN-030, encerrado por manutenção sem nova medição nem coleta, com `resolvido_em` no instante da manutenção); a API continua sem rota para resolver um alerta manualmente. Ordenada por `aberto_em` decrescente, depois `id`.

| Parâmetro | Valores | Padrão |
|---|---|---|
| `pagina` | inteiro ≥ 1 | 1 |
| `por_pagina` | 1 a **100** | 20 |
| `lixeira_id` | inteiro ≥ 1 | todas |
| `tipo` | `nivel_atencao`, `nivel_critico`, `temperatura_anomala`, `dispositivo_silencioso` | todos |
| `severidade` | `atencao`, `critico` | todas |
| `situacao` | `aberto`, `resolvido` | **ambas** (histórico) |
| `de`, `ate` | instante UTC; filtram `aberto_em`, `[de, ate)` | sem período |

Hoje só `nivel_atencao` e `nivel_critico` são gerados (`CLAUDE.md` §12.1); os outros dois tipos já são aceitos no filtro.

```json
{
  "alertas": [{
    "id": 244, "tipo": "nivel_critico", "severidade": "critico", "estado": "resolvido",
    "aberto_em": "2026-11-02T17:00:02.000Z", "reconhecido_em": null,
    "resolvido_em": "2026-11-02T18:15:00.000Z", "motivo_resolucao": "histerese",
    "valor_disparo": 91.0, "duracao_s": 4497,
    "lixeira": {"id": 16, "codigo": "REN-016", "descricao": "…", "origem": "simulado"}
  }],
  "paginacao": {"pagina": 1, "por_pagina": 20, "total": 244, "ultima_pagina": 13}
}
```

- `estado` é `aberto` (`resolvido_em` é `null`) ou `resolvido`. `duracao_s` é a duração do episódio em segundos, `null` enquanto aberto.
- **Nenhum alerta aberto é um estado normal, não um erro:** `GET /alertas?situacao=aberto` responde **200** com `{"alertas": [], "paginacao": {"total": 0, …}}`. É o estado em que o dashboard abre. O `total` de `situacao=aberto` serve de contador do ícone de alertas.
- **`lixeira_id` é uma interseção com o isolamento, não um atalho:** o id de uma lixeira de outra organização devolve a **mesma lista vazia** de um id inexistente (200). É um filtro, não um recurso; um 404 aqui revelaria que a lixeira existe.

---

## 7. O que este contrato não cobre

Resolução manual de alertas, novos tipos de alerta e exportação de relatórios. A gestão de usuários, organizações, lixeiras, dispositivos e instalações, o reconhecimento de alertas e as coletas manuais estão em `contrato-administracao.md` (Etapa 20). Todo endpoint novo de usuário segue as regras do contrato de usuários (sessão + `usuario.ativo`, isolamento por organização com 404, formato único de erro).
