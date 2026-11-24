# RenVia — Contrato do simulador manual (v1)

Rotas com que o **frontend React** deixa o **admin** enviar, manualmente, **UMA** leitura de um dispositivo **simulado** e ver o dashboard reagir. Sessão de usuário (`contrato-usuarios.md`), formato único de erro (`contrato-telemetria.md` §4) e isolamento por organização.

A leitura entra pelo **mesmo `TelemetriaService`** de qualquer dispositivo (validação, plausibilidade temporal, derivados, idempotência, lock, savepoint e alertas), autenticada por **sessão de admin** em vez de token de dispositivo. Nada é gravado direto em `leituras` ou `alertas`. É exclusivamente manual: sem processo em background, agendador, fila, modo contínuo nem programa externo. Uma leitura simulada é **acrescentada** ao histórico; nada existente é apagado, sobrescrito ou recalculado. Proteger um histórico que importa é backup do banco (`pg_dump -Fc`), não configuração do simulador.

## 1. Elegibilidade (regra única, por dado)

Uma lixeira é elegível quando, ao mesmo tempo: (1) é da organização do admin; (2) tem **instalação ativa**; (3) o dispositivo instalado tem **`tipo = 'simulado'`**; (4) o dispositivo está **ativo**.

Sem habilitação por `.env`, lista de exceções ou proteção por quantidade de leituras. Idade da lixeira, número de leituras, alertas ou coletas não entram. **Nunca** por prefixo de código, e **nunca** dispositivo `real`. Sem dispositivo instalado, a lixeira não aparece: instale um dispositivo simulado nela.

## 2. Rotas

Todas exigem sessão, `senha.definida`, `papel.organizacional` (superadmin: 403) e **só admin** (operador: 403, antes de validar o corpo). Ordem das recusas: papel (403) → validação (422) → lixeira da organização (404, igual a inexistente) → elegibilidade (409).

| Rota | Função | Saída |
|---|---|---|
| `GET /api/v1/simulacao/lixeiras` | Lixeiras elegíveis agora | 200 `{"lixeiras": [item]}` |
| `GET /api/v1/simulacao/lixeiras/{id}` | Uma elegível, com a situação dos alertas | 200 `{"lixeira": item + "alertas": {...}}`; mesmas recusas do envio |
| `POST /api/v1/simulacao/lixeiras/{id}/leituras` | Envia UMA leitura; **20 por minuto por usuário** (`throttle:simulacao`) | 201 |

### 2.1 Item da lixeira

```json
{ "id": 21, "codigo": "REN-021", "descricao": "...", "ativo": true,
  "geometria": {"altura_util_mm": 260, "zona_morta_mm": 20, "volume_util_l": 10.0},
  "resolucao_pct": 0.42,
  "limiares": {"atencao": 70, "critico": 90, "histerese_pct": 5}, "intervalo_envio_s": 900,
  "dispositivo": {"id": 22, "codigo": "SIM-022", "tipo": "simulado"},
  "ultima_leitura": {"ocupacao_pct": 40, "distancia_mm": 164, "medido_em": "2026-11-16T17:00:00.000Z"},
  "ocupacao_operacional": {"valor_pct": 40, "base": "medicao", "referencia_em": "2026-11-16T17:00:00.000Z"},
  "historico": {"total_leituras": 12, "primeira_leitura_em": "2026-11-16T10:00:00.000Z"} }
```

- `ocupacao_operacional` é o mesmo objeto de `contrato-consultas.md` §3 (aqui a origem é sempre simulada): depois de uma **coleta** posterior à última leitura vira `{"valor_pct": 0, "base": "coleta_simulada"}`; uma nova leitura volta a determinar a ocupação. `ultima_leitura` continua sendo a medição.
- `resolucao_pct` = 100 / (altura útil − zona morta), em pontos por milímetro; acima de 1,00 nem todo percentual existe (§4). Token e `token_hash` nunca aparecem.
- A coleta para demonstração é registrada pela tela da lixeira (`POST /lixeiras/{id}/coletas`); o simulador continua aceitando leituras depois dela.

### 2.2 `POST .../leituras`

Corpo, **só isto**: `{"ocupacao_pct": 95}` (inteiro 0 a 100, número JSON). Tudo o que identifica ou data a leitura é do **servidor**: `boot_count`, `sequencia`, `medido_em`, `recebido_em`, `uptime_ms`, `uptime_envio_ms`, `dispositivo_id`, `dispositivo`, `instalacao_id`, `lixeira_id`, `organizacao_id`, `origem`, `tipo`, `distancia_mm`, `ocupacao_gravada`, `rssi` e `token` são **proibidos** (422 explícito).

**201:**

```json
{ "leitura": {"id": 900, "boot_count": 2000000000, "sequencia": 0, "medido_em": "2026-11-16T18:00:00.123Z",
              "distancia_mm": 32, "ocupacao_pedida": 95, "ocupacao_gravada": 95, "exata": true},
  "alertas": { "estado": "critico",
    "nivel_critico": {"aberto": true, "limiar_abre": 90, "limiar_fecha": 85},
    "nivel_atencao": {"aberto": true, "limiar_abre": 70, "limiar_fecha": 65} } }
```

- **`alertas`** vem de `AlertaService::situacao()` (só leitura): `estado` é o **derivado dos alertas abertos** no banco (nunca a ocupação pedida) e, para cada nível, `aberto` e os limites `limiar_abre` (abre com UMA leitura `>=`) e `limiar_fecha` (fecha com UMA leitura `<`, a histerese). Entre os dois limites, a leitura não muda nada. **Não há debounce**: uma leitura válida abre ou fecha o alerta na hora, e a resposta já traz o estado resultante. O mesmo objeto vem em `GET .../lixeiras/{id}`.
- `exata = false` quando a geometria não permite o percentual pedido: grava-se o mais próximo e a interface diz "aproximada".

## 3. Erros

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 401 | `nao_autenticado` | Sem sessão |
| 403 | `acesso_negado` | Operador ou superadmin |
| 403 | `senha_pendente` | Primeiro acesso não concluído |
| 404 | `recurso_nao_encontrado` | Lixeira inexistente **ou de outra organização** |
| 409 | `lixeira_nao_simulada` | O dispositivo instalado é **real** |
| 409 | `sem_instalacao_ativa` | Sem instalação ativa (ou encerrada durante o envio) |
| 409 | `dispositivo_inativo` | Dispositivo simulado desativado |
| 409 | `leitura_anterior_a_mais_recente` | O relógio do servidor não passa da leitura **ou da coleta** mais recente da lixeira (`detalhes.leitura_mais_recente_em`). Evita uma leitura "retroativa" para a fronteira temporal dos alertas, que seria gravada sem abrir nem fechar alerta. A coleta manual aceita `ocorrida_em` até 5 min à frente: é esse o caso coberto. |
| 409 | `colisao_de_idempotencia` | O serviço respondeu "duplicada" (não deveria ocorrer; nunca finge sucesso; registra erro) |
| 422 | `validacao_falhou` | Corpo inválido, campo proibido, ou distância acima de 10.000 mm |
| 429 | `limite_excedido` | Mais de 20 envios por minuto pelo usuário (`Retry-After`) |
| 500 | `erro_persistencia` | O serviço não conseguiu gravar |

## 4. Conversão de ocupação em distância

`distancia = round(altura_util − (ocupacao / 100) × (altura_util − zona_morta))` (`Lixeira::distanciaPara`), a inversa de `Lixeira::ocupacaoPara`, que continua decidindo a ocupação gravada. Com curso útil (`altura_util − zona_morta`) **≥ 100 mm**, todo percentual inteiro de 0 a 100 volta exato (geometrias de referência 260/380/520 mm incluídas). Abaixo disso alguns percentuais não existem (ex.: 119/20 mm: 50 % é impossível, pois 69 mm dá 51 % e 70 mm dá 49 %): a resposta traz `exata: false`.

## 5. Idempotência e identificadores (convenção provisória)

Chave única: `(instalacao_id, boot_count, sequencia)`. A simulação manual usa o **namespace reservado `boot_count = 2.000.000.000`** (`SimulacaoManual::BOOT_COUNT`):

- `sequencia = MAX(sequencia) + 1` da instalação nesse namespace, calculada com a linha do **dispositivo travada** (`FOR UPDATE`): envios simultâneos nunca escolhem a mesma.
- `medido_em` = relógio do servidor, no modo B do contrato de telemetria com atraso zero (`medido_em = recebido_em`), tomado **depois** da trava: estritamente crescente por lixeira, com microssegundos.
- `boot_count ≥ 2.000.000.000` identifica leitura da simulação manual; `dispositivos.tipo = 'simulado'` a separa de real. Uma análise que precise **excluí-las** filtra `boot_count < 2000000000`. Se isso virar rotina, o caminho é uma coluna `origem`, começando pelo script SQL.
- **Limites:** não é garantia matemática (depende de nenhuma outra fonte usar valores a partir de 2 bilhões; se colidir, a API responde `duplicada`, aqui 409 `colisao_de_idempotencia`). Revisar se uma nova fonte de leituras usar valores altos. Histórico simulado já gravado antes do simulador manual usa `boot_count` de outra origem (na casa de dezenas de milhões) e não é tocado.

## 6. Efeitos no dispositivo

Como a autenticação do dispositivo, o envio registra `ultimo_contato_em` (`Dispositivo::registrarContato()`), e o `TelemetriaService` atualiza o `rssi` (o do dispositivo, ou −60 se ainda não tiver). O contato só é registrado **depois** de a elegibilidade passar: recusar um dispositivo real não toca nele.
