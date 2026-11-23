# Contrato do simulador manual (Etapa 30)

Rotas com que o **frontend React** deixa o **admin** enviar, manualmente, UMA leitura de um dispositivo **simulado** e ver o dashboard reagir. Sessão de usuário (`contrato-usuarios.md`), formato único de erro (`contrato-telemetria.md` §4.1) e isolamento por organização (`CLAUDE.md` §7).

> **O que é.** Um caminho de entrada de telemetria autenticado por **sessão de admin** em vez de token de dispositivo. A leitura entra pelo **mesmo `TelemetriaService`** de qualquer dispositivo (validação, plausibilidade temporal, derivados, idempotência, lock, savepoint e alertas). Nada é gravado direto em `leituras` ou `alertas`. **O Laravel não executa programas externos**: o simulador externo em Python, que enviava históricos por `POST /telemetria`, foi removido (Etapa 32); esta é a única forma de simulação do RenVia.
>
> **Primeira versão exclusivamente manual:** sem processo em background, agendador, fila nem modo contínuo.

## 1. Quem recebe leitura simulada (regra de DADO)

Uma lixeira é **elegível** quando, ao mesmo tempo:

1. pertence à organização do admin autenticado;
2. tem uma **instalação ativa** (`encerrada_em IS NULL`);
3. o dispositivo instalado tem **`tipo = 'simulado'`**;
4. o dispositivo está **ativo**.

Esta é a **regra única**. Não há habilitação por ambiente (`.env`), lista de exceções nem proteção por quantidade de leituras: o simulador é uma funcionalidade normal do dashboard para os administradores. A idade da lixeira, o número de leituras, alertas ou coletas **não entram** na regra, então as lixeiras de demonstração (REN-002 a REN-020, por exemplo) são simuláveis como qualquer outra. Vale para qualquer lixeira e dispositivo cadastrados depois, sem alteração de código ou de configuração: cadastrar `SIM-025` como simulado e instalá-lo na `REN-025` basta. **Nunca** por prefixo de código (um simulado `ZZZ-9` é elegível; um `SIM-031` **real** não é) e **nunca** dispositivo `tipo = 'real'` (inegociável, nem a REN-001). Sem dispositivo instalado, a lixeira não aparece: é preciso instalar um dispositivo simulado nela.

## 2. O histórico é preservado

Uma leitura simulada é **acrescentada** ao histórico, como qualquer leitura de dispositivo. Nenhuma leitura ou alerta existente é apagado, sobrescrito ou recalculado (provado em `SimulacaoHistoricoELimiteTest`). A proteção de um histórico que importa (a base de uma análise, por exemplo) é **backup do banco** (`pg_dump -Fc`) e a convenção de `boot_count` (§6), não código nem configuração do simulador.

## 3. Rotas

Todas: `auth:sanctum` + `usuario.ativo` + `senha.definida` + `papel.organizacional` (superadmin: 403) e **só o admin** (operador: 403, antes de validar o corpo). Ordem das recusas: papel (403) → validação (422) → lixeira da organização (404, igual a inexistente) → elegibilidade (409).

| Rota | Função |
|---|---|
| `GET /api/v1/simulacao/lixeiras` | Lixeiras elegíveis agora. `200 {"lixeiras": [...]}`. |
| `GET /api/v1/simulacao/lixeiras/{id}` | Uma elegível, com o progresso do debounce (`alertas`). Mesmas recusas do envio. |
| `POST /api/v1/simulacao/lixeiras/{id}/leituras` | Envia UMA leitura. Limitada a **20 por minuto por usuário** (`throttle:simulacao`). |

### 3.1 Item da lixeira

```json
{ "id": 21, "codigo": "REN-021", "descricao": "...", "ativo": true,
  "geometria": {"altura_util_mm": 260, "zona_morta_mm": 20, "volume_util_l": 10.0},
  "resolucao_pct": 0.42,
  "limiares": {"atencao": 70, "critico": 90, "histerese_pct": 5}, "intervalo_envio_s": 900,
  "dispositivo": {"id": 22, "codigo": "SIM-022", "tipo": "simulado"},
  "ultima_leitura": {"ocupacao_pct": 40, "distancia_mm": 164, "medido_em": "2026-11-16T17:00:00.000Z"},
  "historico": {"total_leituras": 12, "primeira_leitura_em": "2026-11-16T10:00:00.000Z"} }
```

`resolucao_pct` = 100 / (altura útil − zona morta), em pontos por milímetro. Acima de 1,00, nem todo percentual existe (§5). Nunca há token nem `token_hash`.

### 3.2 `POST .../leituras`

Corpo, **só isto**: `{"ocupacao_pct": 95}` (inteiro de 0 a 100, número JSON). Tudo o que identifica ou data a leitura é do **servidor**: `boot_count`, `sequencia`, `medido_em`, `recebido_em`, `uptime_*`, `dispositivo_id`, `instalacao_id`, `lixeira_id`, `organizacao_id`, `origem`, `tipo`, `distancia_mm`, `ocupacao_gravada`, `rssi` e `token` são **proibidos** (422 explícito, não ignorados).

**201:**

```json
{ "leitura": {"id": 900, "boot_count": 2000000000, "sequencia": 0, "medido_em": "2026-11-16T18:00:00.123Z",
              "distancia_mm": 32, "ocupacao_pedida": 95, "ocupacao_gravada": 95, "exata": true},
  "alertas": { "debounce_n": 3, "estado": "normal",
    "nivel_critico": {"aberto": false, "limiar_abre": 90, "limiar_fecha": 85, "seguidas_acima": 1, "seguidas_abaixo": 0,
                      "faltam_para_abrir": 2, "faltam_para_fechar": null},
    "nivel_atencao": {"...": "..."} } }
```

`estado` é o **derivado dos alertas abertos** (a regra de sempre), nunca a ocupação pedida. `exata = false` quando a geometria não permite o percentual: o servidor grava o mais próximo (§5) e a interface diz "aproximada".

### 3.3 Progresso do debounce (`alertas`)

Calculado por `AlertaService::progresso()` (**só leitura**, com os mesmos limiares e predicados da abertura e do fechamento) sobre as **N = 3** leituras mais recentes da lixeira. `seguidas_acima`: seguidas `>= limiar_abre`; `seguidas_abaixo`: seguidas `< limiar_fecha`. `faltam_para_abrir` é `null` com o alerta aberto; `faltam_para_fechar` é `null` com ele fechado. É o que transforma "enviei 95 % e nada aconteceu" na regra de debounce funcionando.

## 4. Erros

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 401 | `nao_autenticado` | Sem sessão. |
| 403 | `acesso_negado` | Operador ou superadmin. |
| 403 | `senha_pendente` | Primeiro acesso ainda não concluído. |
| 404 | `recurso_nao_encontrado` | Lixeira inexistente **ou de outra organização** (mesma resposta). |
| 409 | `lixeira_nao_simulada` | O dispositivo instalado é **real**. |
| 409 | `sem_instalacao_ativa` | Sem instalação ativa (ou encerrada durante o envio). |
| 409 | `dispositivo_inativo` | Dispositivo simulado desativado. |
| 409 | `leitura_anterior_a_mais_recente` | O relógio do servidor não passa da leitura mais recente da lixeira (`detalhes.leitura_mais_recente_em`). Sem isso a leitura seria "retroativa" para o `AlertaService` e gravada sem poder abrir nem fechar alerta, em silêncio. |
| 409 | `colisao_de_idempotencia` | O serviço respondeu "duplicada" (não deveria acontecer). Nunca finge sucesso; registra erro. |
| 422 | `validacao_falhou` | Corpo inválido, campo proibido, ou distância acima de 10.000 mm. |
| 429 | `limite_excedido` | Mais de 20 envios por minuto pelo usuário (`Retry-After`). |
| 500 | `erro_persistencia` | O serviço não conseguiu gravar. |

## 5. Conversão de ocupação em distância

`distancia = round(altura_util − (ocupacao / 100) × (altura_util − zona_morta))` (`Lixeira::distanciaPara`), a inversa de `Lixeira::ocupacaoPara`, que continua decidindo a ocupação gravada. Com curso útil (`altura_util − zona_morta`) **≥ 100 mm**, todo percentual inteiro de 0 a 100 volta exato (verificado por força bruta de 1 a 1.000 mm, e nas geometrias de referência 260/380/520 mm). Abaixo disso alguns percentuais não existem (ex.: com 119/20 mm, 50 % é impossível: 69 mm dá 51 %, 70 mm dá 49 %): a resposta traz `exata: false`.

## 6. Idempotência e identificadores (CONVENÇÃO PROVISÓRIA)

A chave única é `(instalacao_id, boot_count, sequencia)`. A simulação manual usa o **namespace reservado `boot_count = 2.000.000.000`** (`SimulacaoManual::BOOT_COUNT`):

- **Não colide com o histórico do simulador Python removido**, que usou `max(último + 1, segundos desde 2026-01-01)` por campanha: ~27,2 milhões em 16/11/2026 (verificado no banco: máximo de 27.200.437, nenhuma leitura ≥ 2 bilhões). Esses valores continuam gravados nas leituras antigas. Nenhum ESP32 real chega perto.
- **`sequencia` = `MAX(sequencia) + 1` da instalação nesse namespace**, calculada com a linha do **dispositivo travada** (`FOR UPDATE`), então envios simultâneos nunca escolhem a mesma.
- **`medido_em`**: relógio do servidor, no **modo B** do contrato com atraso zero (`uptime_ms = uptime_envio_ms` ⇒ `medido_em = recebido_em`, um relógio só), tomado **depois** da trava ⇒ estritamente crescente por lixeira, com microssegundos.
- **Leituras da simulação manual em qualquer lixeira** (inclusive REN-002 a REN-020) entram nesse namespace, sem tocar o histórico existente, que usa `boot_count` de outra origem.
- **Origem sem mudar o schema:** `boot_count ≥ 2.000.000.000` = leitura da simulação manual; `dispositivos.tipo = 'simulado'` distingue de real. A análise que precisar **excluí-las** usa `boot_count < 2000000000`. Se a análise passar a depender disso, o caminho correto é uma coluna `origem`, começando pelo script SQL (`CLAUDE.md` §6.1).

Esta convenção é **provisória**, e tem limites declarados:

- **Não é garantia matemática.** Depende de nenhuma outra fonte usar valores a partir de 2 bilhões; se o fizer, a chave `(instalacao_id, boot_count, sequencia)` pode colidir, e a API responde `duplicada` (aqui, 409 `colisao_de_idempotencia`: nunca finge sucesso).
- **Misturar origens numa análise.** As leituras da simulação manual ficam no mesmo histórico das lixeiras simuladas; uma análise que não deva incluí-las precisa filtrar `boot_count < 2000000000`. Se isso se tornar rotina, o caminho é a coluna `origem`, começando pelo script SQL.
- **Revisar** se uma nova fonte de leituras passar a usar valores altos.

## 7. Efeitos no dispositivo

Como o `AutenticarDispositivo`, o envio registra `ultimo_contato_em` (`Dispositivo::registrarContato()`, mesmo método), e o `TelemetriaService` atualiza o `rssi` (o do dispositivo, ou −60 se ainda não tiver). O contato só é registrado **depois** de a elegibilidade passar: recusar um dispositivo real não toca nele.
