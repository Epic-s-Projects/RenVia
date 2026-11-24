# RenVia — Contrato das consultas do dashboard (v1)

Rotas de **leitura** com que o **frontend React** monta o dashboard: lixeiras, histórico de leituras e alertas. Usam a sessão de usuário (`contrato-usuarios.md`) e o isolamento por organização. Dispositivos: `contrato-telemetria.md`. Escrita (coletas, reconhecer alerta, cadastros): `contrato-administracao.md`. Arquitetura: `docs/arquitetura-backend.md`.

Formato único de erro, inclusive para filtro e paginação inválidos:

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

---

## 1. Convenções

| Assunto | Regra |
|---|---|
| Autenticação | Cookie de sessão; sem sessão: **401 `nao_autenticado`**. Todas são `GET` (sem `X-XSRF-TOKEN`). Senha temporária pendente: 403 `senha_pendente`. |
| Quem vê o quê | **Superadmin: 403 `acesso_negado`** em todas (nunca lista vazia). **Admin e operador:** só a própria organização, com o mesmo acesso (o schema não tem permissão por lixeira). A organização **nunca** vem do frontend. |
| Outra organização | **404 `recurso_nao_encontrado`**, corpo idêntico ao de id inexistente (nunca 403). Exceção: o filtro `lixeira_id` de `/alertas` (§6). |
| Nomes | `snake_case` em português; o dado vem numa chave nomeada (`lixeiras`, `lixeira`, `leituras`, `alertas`). |
| Números | `ocupacao_pct` inteiro; `peso_kg`, `temperatura_c`, `latitude`, `longitude`, `valor_disparo` decimais; ausência é `null`. |
| Paginação | `pagina` (≥ 1) e `por_pagina`; resposta traz `paginacao: {pagina, por_pagina, total, ultima_pagina}`. Página além da última: 200 com lista vazia. |
| Valor fora do limite | **422 `validacao_falhou`** com `detalhes` por campo. Nunca ajusta em silêncio. Parâmetro desconhecido: ignorado. |
| Respostas | Montadas por mappers de campos explícitos: `token_hash`, senha e UID RFID nunca saem. |

### 1.1 Instantes

- **Saída:** ISO 8601 em UTC, `Z`, **milissegundos**, **truncados** (não arredondados): `2026-11-02T18:45:00.000Z`. O banco guarda microssegundos; duas leituras que diferem só neles mostram o mesmo texto, mas a **ordem** é correta (o banco ordena com a precisão total).
- **Entrada** (`de`, `ate`): `2026-11-02T18:45:00Z` ou com exatamente 3 dígitos de fração. Sem `Z`, com offset ou com microssegundos: 422.
- **Nunca compare instantes pelo texto da saída:** decisões de tempo (ex.: ocupação operacional) são tomadas pelo servidor com a precisão total.

### 1.2 Ordenação

Leituras são ordenadas **sempre por `medido_em`** (desempate por `id`), nunca por `recebido_em` nem só por `id`: leituras retroativas (fila descarregada após queda de rede) chegam com `medido_em` antigo e `id` maior. Vale para o histórico e para `ultima_leitura`.

### 1.3 Origem real × simulado

`origem` ∈ `real`, `simulado`, `sem_dispositivo`: tipo do dispositivo da **instalação ativa** da lixeira. É sempre texto, **nunca `null`** (`null` é falso em JavaScript e sumiria da tela). Sem instalação ativa: `origem: "sem_dispositivo"` e `dispositivo: null`. Cada leitura traz o dispositivo que a mediu (pode diferir da origem de hoje, se a lixeira trocou de ESP32).

### 1.4 Conectividade

Derivada de `dispositivo.ultimo_contato_em` (relógio do **servidor**, atualizado em toda requisição autenticada do dispositivo); não há coluna.

| Valor | Quando |
|---|---|
| `online` | `agora − ultimo_contato_em` ≤ **3 × `intervalo_envio_s`** da lixeira (45 min no padrão de 900 s; no limite exato ainda é online) |
| `offline` | passou do limite |
| `nunca_comunicou` | `ultimo_contato_em` é `null` |

O fator é a constante `ConsultaLixeiras::FATOR_OFFLINE = 3`, a ajustar depois dos testes com o ESP32 real. **Comunicação** (`ultimo_contato_em`, relógio do servidor) e **medição** (`ultima_leitura.medido_em`, relógio do dispositivo) são coisas diferentes: "online" não garante medição recente.

### 1.5 Quatro conceitos que a tela nunca mistura

| Conceito | Campo | Origem |
|---|---|---|
| Última **medição** | `ultima_leitura` | o que o sensor mediu; imutável |
| **Ocupação operacional** | `ocupacao_operacional` | medição ou efeito de coleta posterior (§3) |
| **Estado** | `estado` | derivado dos alertas abertos: `normal`, `atencao`, `critico` (não existe coluna) |
| **Conectividade** | `dispositivo.conectividade` | derivada de `ultimo_contato_em` |

Estado `normal` significa **sem alertas abertos**, não "lixeira vazia".

---

## 2. Erros

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 401 | `nao_autenticado` | Sem sessão, sessão expirada, usuário ou organização desativados |
| 403 | `acesso_negado` | Superadmin (outra organização nunca dá 403: dá 404) |
| 404 | `recurso_nao_encontrado` | Lixeira inexistente **ou de outra organização** |
| 404 | `rota_nao_encontrada` | `id` não numérico ou com zero à esquerda |
| 422 | `validacao_falhou` | Filtro, período ou paginação inválidos (`detalhes`: `{campo: [mensagens]}`) |
| 500 | `erro_interno` | Erro inesperado |

---

## 3. `GET /api/v1/lixeiras`

Lista a organização do usuário, por `codigo` (depois `id`). Ordenar por ocupação ou estado não é oferecido pelo servidor (exigiria a última leitura de todas antes de paginar).

| Parâmetro | Valores | Padrão |
|---|---|---|
| `pagina` | inteiro 1 a 100000 | 1 |
| `por_pagina` | 1 a **100** | 20 |
| `estado` | `normal`, `atencao`, `critico` | todos |
| `origem` | `real`, `simulado`, `sem_dispositivo` | todas |
| `ativo` | `true`, `false`, `1`, `0` | todas (desativadas aparecem com `ativo: false`) |

```json
{
  "lixeiras": [{
    "id": 2, "codigo": "REN-002", "descricao": "…", "ativo": true,
    "organizacao": {"id": 1, "nome": "FHO — Fundação Hermínio Ometto"},
    "latitude": -22.376053, "longitude": -47.370109,
    "origem": "simulado",
    "dispositivo": {"id": 2, "codigo": "SIM-002", "tipo": "simulado",
                    "ultimo_contato_em": "2026-11-02T19:07:24.618Z", "conectividade": "offline"},
    "ultima_leitura": {"id": 51234, "medido_em": "2026-11-02T18:45:00.000Z",
                       "ocupacao_pct": 27, "peso_kg": null,
                       "dispositivo": {"id": 2, "codigo": "SIM-002", "tipo": "simulado"}},
    "ultima_coleta_em": null,
    "ocupacao_operacional": {"valor_pct": 27, "base": "medicao", "referencia_em": "2026-11-02T18:45:00.000Z"},
    "estado": "normal",
    "alertas_abertos": 0
  }],
  "paginacao": {"pagina": 1, "por_pagina": 20, "total": 20, "ultima_pagina": 1}
}
```

- `latitude`/`longitude`: sempre números (colunas `NOT NULL`). **O par exato `(0, 0)` é a convenção "localização não cadastrada"**: o servidor o devolve como está e quem exibe decide não desenhar o ponto. Vêm da linha da lixeira (o mapa não precisa do detalhe de cada uma).
- `dispositivo`: o da **instalação ativa** (`null` sem ela).
- `ultima_leitura`: a de maior `medido_em` entre **todas as instalações** da lixeira (`null` sem nenhuma; o dispositivo dela pode ser de uma instalação encerrada).
- `ultima_coleta_em`: `ocorrida_em` da coleta mais recente (maior `ocorrida_em`) ou `null`. **Só informativo**; quem decide a apresentação é `ocupacao_operacional`.
- `estado`: o mais grave entre os alertas abertos. Crítico aberto implica atenção aberta (alertas aninhados), então `alertas_abertos` de uma lixeira crítica costuma ser 2. **Sem nenhuma leitura:** `ultima_leitura: null` e `estado: "normal"`: a ausência de dado é dita por `ultima_leitura: null`, não por um quarto estado.
- Organização sem lixeiras: `{"lixeiras": [], "paginacao": {"pagina": 1, "por_pagina": 20, "total": 0, "ultima_pagina": 1}}`.
- **7 consultas SQL por requisição**, independente do tamanho da página (mais 2 da autenticação), travado por teste.

### Ocupação operacional (`ocupacao_operacional`)

Ocupação **válida agora**, calculada pelo servidor (`ConsultaLixeiras::ocupacaoOperacional()`), sem coluna, sem leitura nova e sem consulta extra. Mesmo objeto na listagem, no detalhe e no item do simulador.

| `base` | Quando | `valor_pct` | `referencia_em` |
|---|---|---|---|
| `medicao` | sem coleta, ou coleta **não estritamente posterior** à última medição | a ocupação medida | `medido_em` da última leitura |
| `coleta_simulada` | coleta **estritamente posterior** à última medição, lixeira **simulada** | **0** (derivado da coleta, **não é medição do sensor**) | `ocorrida_em` da coleta |
| `anterior_a_coleta` | coleta estritamente posterior, lixeira **real** ou sem dispositivo | **`null`** (não confirmada; aguarda nova leitura; o percentual antigo não é apresentado como atual) | `ocorrida_em` da coleta |
| `sem_leitura` | nenhuma leitura | `null` | `null` |

Regras:

1. A comparação usa os instantes completos (microssegundos, UTC) no servidor, nunca os textos truncados desta resposta.
2. **Empate** (coleta e medição no mesmo instante): vale a **medição**.
3. Coleta **retroativa** (anterior à última medição) nunca zera uma medição mais recente; leitura atrasada só vira "última" se tiver o maior `medido_em`.
4. Coleta com horário até 5 min à frente conta como posterior até existir medição depois dela. Uma nova leitura posterior à coleta volta a determinar a ocupação (`medicao`).
5. **Simulada** = os **dois** dispositivos envolvidos são simulados (o da última medição **e** o instalado agora); se qualquer um é real, ou não há dispositivo, nunca vira 0 %.
6. Vale também para coletas simuladas já gravadas (é derivado; nada foi alterado no banco).
7. A coleta **não** cria leitura, **não** atualiza `ultimo_contato_em` nem deixa o dispositivo online. Os alertas encerrados por coleta continuam encerrados.

---

## 4. `GET /api/v1/lixeiras/{id}`

Detalhe, sem parâmetros. 404 para id inexistente **ou de outra organização**.

```json
{"lixeira": {
  "id": 1, "codigo": "REN-001", "descricao": "…", "ativo": true,
  "organizacao": {"id": 1, "nome": "…"},
  "latitude": -22.123456, "longitude": -47.654321, "criado_em": "2026-10-05T12:00:00.000Z",
  "altura_util_mm": 260, "zona_morta_mm": 20, "volume_util_l": 10.0, "intervalo_envio_s": 900,
  "limiares": {"atencao": {"abre": 70, "fecha": 65}, "critico": {"abre": 90, "fecha": 85}, "histerese_pct": 5},
  "origem": "real",
  "instalacao_ativa": {
    "id": 1, "iniciada_em": "2026-10-05T12:00:00.000Z", "peso_calibrado": false,
    "dispositivo": {"id": 1, "codigo": "ESP32-001", "tipo": "real",
                    "ultimo_contato_em": "2026-11-03T13:55:00.000Z", "conectividade": "online",
                    "firmware": "nao-reportado", "rssi": -67, "ativo": true}},
  "instalacoes_anteriores": [
    {"id": 9, "iniciada_em": "…Z", "encerrada_em": "…Z", "dispositivo": {"id": 7, "codigo": "ESP32-000", "tipo": "real"}}],
  "ultima_leitura": {
    "id": 51234, "medido_em": "…Z", "recebido_em": "…Z", "instalacao_id": 1,
    "dispositivo": {"id": 1, "codigo": "ESP32-001", "tipo": "real"},
    "bruto":    {"distancia_mm": 140, "distancia_desvio_mm": 2, "leituras_rejeitadas": 0,
                 "peso_raw": null, "temperatura_c": 24.5, "rssi": -67},
    "derivado": {"ocupacao_pct": 50, "peso_kg": null}},
  "ultima_coleta_em": "…Z",
  "ocupacao_operacional": {"valor_pct": 50, "base": "medicao", "referencia_em": "…Z"},
  "estado": "atencao",
  "alertas_abertos": [
    {"id": 9, "tipo": "nivel_atencao", "severidade": "atencao", "aberto_em": "…Z", "valor_disparo": 72.0}]
}}
```

- `limiares` traz abertura **e** fechamento (com a histerese): úteis como linhas de referência no gráfico.
- `instalacao_ativa` é `null` sem instalação ativa; `instalacoes_anteriores` e `alertas_abertos` são `[]` quando vazios.
- `peso_calibrado` diz só se há calibração; `peso_offset` e `peso_escala` não são expostos.
- `ocupacao_operacional` e `ultima_coleta_em`: os mesmos da listagem (mesma função; nunca divergem). A `ultima_leitura` continua trazendo `bruto.distancia_mm` e `derivado.ocupacao_pct` da última medição mesmo depois de uma coleta: nenhuma distância é inventada para o 0 % operacional.

---

## 5. `GET /api/v1/lixeiras/{id}/leituras`

Histórico de medições de **todas as instalações** da lixeira; cada leitura traz o dispositivo da instalação em que foi medida.

| Parâmetro | Valores | Padrão |
|---|---|---|
| `pagina` | inteiro ≥ 1 | 1 |
| `por_pagina` | 1 a **500** | 50 |
| `de` | instante UTC (§1.1) | `ate` − 24 h |
| `ate` | instante UTC | agora |
| `ordem` | `asc`, `desc` | `desc` |

- Período **`[de, ate)`**: `de` inclusive, `ate` exclusivo. Máximo de **31 dias** (exatamente 31 é aceito) e `de` anterior a `ate`; fora disso, 422 (`de` ou `ate` em `detalhes`).
- Ordenação por `medido_em`, depois `id`, na direção de `ordem`.
- Sem leituras (ou lixeira sem instalação): `leituras: []`, `total: 0`, 200.

```json
{"leituras": [{
   "id": 51234, "medido_em": "2026-11-02T18:45:00.000Z", "recebido_em": "2026-11-02T18:45:07.000Z",
   "instalacao_id": 2,
   "dispositivo": {"id": 2, "codigo": "SIM-002", "tipo": "simulado"},
   "bruto":    {"distancia_mm": 183, "distancia_desvio_mm": 2, "leituras_rejeitadas": 0,
                "peso_raw": null, "temperatura_c": 24.5, "rssi": -61},
   "derivado": {"ocupacao_pct": 27, "peso_kg": null}}],
 "periodo": {"de": "2026-11-01T18:45:07.000Z", "ate": "2026-11-02T18:45:07.000Z"},
 "ordem": "desc",
 "paginacao": {"pagina": 1, "por_pagina": 50, "total": 96, "ultima_pagina": 2}}
```

- **`bruto`** é o que o dispositivo mediu (nunca sobrescrito); **`derivado`** é o que o backend calculou (`ocupacao_pct`, `peso_kg`).
- **`periodo`** traz os valores **efetivos**: use `de` e `ate` nas páginas seguintes (com `ate` fixo, a lista não "anda" enquanto chegam leituras).
- **Gráficos:** `ordem=asc`, período curto e `por_pagina=500`. Em 15 min por leitura, 24 h (96 pontos) cabem em 1 chamada, 7 dias em 2 e 31 dias em ~6. Esta lista contém só **medições**: coletas não aparecem nela.

---

## 6. `GET /api/v1/alertas`

Episódios de alerta, **abertos e resolvidos**, por `aberto_em` decrescente (depois `id`). Só leitura; o reconhecimento é `POST /alertas/{id}/reconhecer` (`contrato-administracao.md` §2).

| Parâmetro | Valores | Padrão |
|---|---|---|
| `pagina` / `por_pagina` | ≥ 1 / 1 a **100** | 1 / 20 |
| `lixeira_id` | inteiro ≥ 1 | todas |
| `tipo` | `nivel_atencao`, `nivel_critico`, `temperatura_anomala`, `dispositivo_silencioso` | todos |
| `severidade` | `atencao`, `critico` | todas |
| `situacao` | `aberto`, `resolvido` | **ambas** |
| `de`, `ate` | instante UTC; filtram `aberto_em` em `[de, ate)` (se ambos, `de` < `ate`) | sem período |

Hoje só `nivel_atencao` e `nivel_critico` são gerados; os outros dois tipos já são aceitos no filtro.

```json
{"alertas": [{
   "id": 244, "tipo": "nivel_critico", "severidade": "critico", "estado": "resolvido",
   "aberto_em": "2026-11-02T17:00:02.000Z", "reconhecido_em": null,
   "resolvido_em": "2026-11-02T18:15:00.000Z", "motivo_resolucao": "histerese",
   "valor_disparo": 91.0, "duracao_s": 4497,
   "lixeira": {"id": 16, "codigo": "REN-016", "descricao": "…", "origem": "simulado"}}],
 "paginacao": {"pagina": 1, "por_pagina": 20, "total": 244, "ultima_pagina": 13}}
```

- `estado`: `aberto` (`resolvido_em` nulo) ou `resolvido`; `duracao_s` é `null` enquanto aberto.
- **Regra de abertura e fechamento (uma leitura, com histerese):** um alerta abre com **uma** leitura válida `>= limiar` e fecha com **uma** leitura `< limiar − histerese` (limiares da lixeira), para dispositivos reais e simulados. Não há debounce. Só leituras **posteriores** a tudo o que a lixeira já conhecia (maior `medido_em` e maior coleta) avaliam alertas (**fronteira temporal**): leitura antiga que chega tarde fica no histórico, mas não abre nem fecha alerta. Detalhes em `docs/arquitetura-backend.md`.
- `motivo_resolucao` ∈ `histerese`, `coleta`, `manual`. **`manual` = regularização administrativa** (alerta encerrado por manutenção sem nova medição nem coleta); a API não tem rota para resolver alerta manualmente.
- **Nenhum alerta aberto é estado normal, não erro:** `?situacao=aberto` responde 200 com `alertas: []` e `total: 0`; o `total` serve de contador do ícone de alertas.
- **`lixeira_id` é uma interseção com o isolamento, não um atalho:** id de lixeira de outra organização devolve a **mesma lista vazia** (200) de um id inexistente, nunca 404 (revelaria que ela existe).

---

## 7. Fora deste contrato

Resolução manual de alertas, novos tipos de alerta e exportação de relatórios.
