# RenVia — Contrato das rotas administrativas (v1)

Rotas com que o **frontend React** administra o sistema (Etapa 20): reconhecimento de alertas, coletas manuais e o cadastro de lixeiras, dispositivos, instalações, usuários e organizações. Todas usam a sessão de usuário (`docs/api/contrato-usuarios.md`), o formato único de erro e o isolamento por organização (`CLAUDE.md` §7). As consultas do dashboard estão em `contrato-consultas.md`; o `POST /eventos`, de dispositivo, está em `contrato-telemetria.md` §6.

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

---

## 1. Convenções

| Assunto | Regra |
|---|---|
| Autenticação | Cookie de sessão + `X-XSRF-TOKEN` em todo POST/PATCH (contrato de usuários §1). Sem sessão: **401 `nao_autenticado`**. |
| Ordem das checagens | **Papel** (403, antes de validar o corpo) → **validação** (422) → **organização** (404) → **Policy do registro** (403) → **regra de negócio** (409). |
| Outra organização | **404 `recurso_nao_encontrado`**, idêntico a um id inexistente. Um id de outra organização **no corpo** (`dispositivo_id`, `lixeira_id`) recebe a mesma mensagem 422 de um id inexistente. |
| `organizacao_id` | Admin e operador: **nunca** enviam (422). Superadmin: **obrigatório ao criar** lixeira, dispositivo e usuário. Nenhuma atualização muda a organização de um registro. |
| Números | Número JSON (`500`, não `"500"`): texto e booleano no lugar de número dão 422. |
| Campos definidos pelo servidor | Enviados = **422** com o campo em `detalhes` (nunca ignorados em silêncio). Ex.: `ativo`, `token_hash`, `firmware`, `origem`, `iniciada_em`. |
| Exclusão | **Não existe DELETE.** Desativação lógica; o histórico é preservado (FKs `RESTRICT`). |
| Ativar/desativar | `POST .../ativar` e `POST .../desativar`, sem corpo, **idempotentes** (200 mesmo se já estava assim). |
| Paginação | `pagina` e `por_pagina` (1 a 100, padrão 20), como nas consultas. |

Quem pode o quê:

| Recurso | Superadmin | Admin | Operador |
|---|---|---|---|
| Reconhecer alerta, registrar coleta | qualquer organização | a própria | a própria |
| Ler dispositivos, instalações, coletas | todos | a própria | a própria |
| Criar/editar lixeiras, dispositivos, instalações | qualquer organização | a própria | **403** |
| Usuários | admins e operadores de qualquer organização (e a si mesmo) | os da própria organização | **403** |
| Organizações | sim | **403** | **403** |

---

## 2. Alertas: reconhecer

### `POST /api/v1/alertas/{id}/reconhecer`

O usuário declara que **viu** o alerta. **Não resolve:** o alerta continua aberto e só fecha por histerese (leituras abaixo do limiar de fechamento) ou por coleta. Por isso não existe "resolver manualmente": com a lixeira ainda cheia, as próximas leituras o reabririam (`CLAUDE.md` §12.1).

- Sem corpo. **200** com `{"alerta": {...}}` no formato de `GET /alertas` (`contrato-consultas.md` §6).
- Operador, admin e superadmin podem.
- Reconhecimento repetido: **200**, e o `reconhecido_em` é o do **primeiro**.
- Alerta já resolvido: **409 `alerta_resolvido`**.
- `reconhecido_em = max(agora, aberto_em)`: o `aberto_em` pode estar até 5 min no futuro (relógio do dispositivo adiantado).

---

## 3. Coletas (manuais)

### `POST /api/v1/lixeiras/{id}/coletas`

Registra um esvaziamento feito por uma pessoa (`origem = "manual"`). `rfid` e `inferida` não existem nesta versão.

Corpo opcional:

```json
{"ocorrida_em": "2026-11-03T13:50:00Z"}
```

- Sem `ocorrida_em`: agora. Com ela: de **30 dias atrás a 5 min à frente** do servidor, formato das consultas (Z, fração opcional de 3 dígitos).
- `ocupacao_antes` e `peso_antes_kg` vêm da **última leitura da lixeira com `medido_em <= ocorrida_em`**, de qualquer instalação dela. Sem leitura: **422 `sem_leitura`**. A coleta não é registrada, porque o banco exige a ocupação e o projeto não inventa dado.
- Quem registrou é o usuário da sessão. `origem`, `usuario_id`, `evento_id`, `tag_rfid_uid`, `ocupacao_antes` e `peso_antes_kg` no corpo: 422.
- **Deduplicação:** se já existe coleta da **mesma lixeira** com `ocorrida_em` a até **60 s** (`ColetaService::JANELA_DEDUPLICACAO_S`), a existente é devolvida com **200** e nenhuma outra é gravada (duplo clique, reenvio). Coleta nova: **201**. É uma heurística (`CLAUDE.md` §11.5): duas coletas reais em menos de 60 s viram uma.
- **Alertas:** os alertas **abertos até `ocorrida_em`** da lixeira são resolvidos com `motivo_resolucao = "coleta"` e `resolvido_em = ocorrida_em` (ou o `reconhecido_em`, se for posterior). Um alerta aberto depois de `ocorrida_em` continua aberto.

```json
{"coleta": {
  "id": 12, "lixeira_id": 1, "origem": "manual",
  "ocorrida_em": "2026-11-03T14:00:00.000Z",
  "ocupacao_antes": 92, "peso_antes_kg": 4.25,
  "usuario": {"id": 3, "name": "Operadora"},
  "evento_id": null,
  "registrada_em": "2026-11-03T14:00:00.000Z"
}}
```

### `GET /api/v1/lixeiras/{id}/coletas`

Histórico paginado, por `ocorrida_em` decrescente: `{"coletas": [...], "paginacao": {...}}`. O UID RFID e o e-mail de quem registrou não saem.

---

## 4. Lixeiras

| Rota | O que faz |
|---|---|
| `POST /api/v1/lixeiras` | Criar. **201** com `{"lixeira": ...}` no formato de `GET /lixeiras/{id}`. |
| `PATCH /api/v1/lixeiras/{id}` | Atualização parcial. **200**. |
| `POST /api/v1/lixeiras/{id}/ativar` / `desativar` | `ativo`. Uma lixeira desativada **continua recebendo telemetria** (`CLAUDE.md` §11.6). |

Campos: `codigo` (até 32, único na organização), `descricao` (até 120), `latitude` (−90 a 90) e `longitude` (−180 a 180) com até 6 casas, `altura_util_mm` (≥ 1), `zona_morta_mm` (≥ 0, padrão 20), `volume_util_l` (> 0, até 9999,99, 2 casas), `limiar_atencao` (padrão 70), `limiar_critico` (padrão 90), `histerese_pct` (0 a 20, padrão 5) e `intervalo_envio_s` (≥ 1, padrão 900). Na criação são obrigatórios `codigo`, `descricao`, `latitude`, `longitude`, `altura_util_mm` e `volume_util_l`.

Regras entre campos, as dos CHECKs, com 422 (e os valores atuais numa atualização):
- `zona_morta_mm < altura_util_mm`;
- `limiar_atencao < limiar_critico`;
- `limiar_atencao − histerese_pct >= 0`;
- `limiar_critico − histerese_pct > limiar_atencao`, que mantém os alertas aninhados.

**Geometria com leituras: 409 `geometria_com_leituras`.** `altura_util_mm` e `zona_morta_mm` **não mudam** numa lixeira que já tem leituras. A `ocupacao_pct` é gravada com a geometria da época, e mudá-la deixaria o histórico (gráficos, alertas) inconsistente sem aviso. Reenviar o mesmo valor não conta como mudança. Limiares, histerese e intervalo podem mudar, e valem para as próximas leituras.

---

## 5. Dispositivos

| Rota | O que faz |
|---|---|
| `GET /api/v1/dispositivos` | Lista. Filtros: `tipo` (`real`/`simulado`), `ativo`. |
| `GET /api/v1/dispositivos/{id}` | Detalhe. |
| `POST /api/v1/dispositivos` | Criar **e emitir a credencial**. Corpo: `codigo` (até 32, único na organização), `tipo` (`real` ou `simulado`). |
| `PATCH /api/v1/dispositivos/{id}` | Só `codigo`. `tipo` e `organizacao_id` não mudam depois da criação: o tipo define a plausibilidade temporal (`CLAUDE.md` §11.6) e o significado de `boot_count` (§11.2). |
| `POST /api/v1/dispositivos/{id}/ativar` / `desativar` | Desativado: a API do dispositivo responde **403 `dispositivo_inativo`**. |
| `POST /api/v1/dispositivos/{id}/token` | **Rotacionar.** O token anterior para de valer **na hora**. |

```json
{"dispositivo": {
  "id": 7, "codigo": "ESP32-002", "tipo": "real", "ativo": true,
  "organizacao": {"id": 1, "nome": "…"},
  "firmware": "nao-reportado", "rssi": null, "ultimo_contato_em": null,
  "instalacao_ativa": null,
  "criado_em": "2026-11-07T18:00:00.000Z"
},
 "token": "7.Qm9hX2RlbW9uc3RyYWNhb19maWN0aWNpYV8xMjM0NTY3OA"}
```

- **O `token` em claro só existe na resposta de criar e de rotacionar**, com `Cache-Control: no-store`. Copie-o na hora para o firmware ou o simulador: não há rota que o devolva de novo. O banco guarda só o bcrypt do segredo (contrato de telemetria §2.3).
- `firmware`, `rssi` e `ultimo_contato_em` são reportados pelo dispositivo e não são editáveis. A conectividade (online/offline) aparece nas consultas de lixeiras.

---

## 6. Instalações

| Rota | O que faz |
|---|---|
| `POST /api/v1/instalacoes` | Instalar um dispositivo numa lixeira, **agora**. |
| `GET /api/v1/instalacoes/{id}` | Detalhe. |
| `GET /api/v1/lixeiras/{id}/instalacoes` | Histórico da lixeira: a ativa primeiro, depois as encerradas (mais recentes antes). |
| `POST /api/v1/instalacoes/{id}/encerrar` | Encerrar agora. |

Corpo de criação:

```json
{"dispositivo_id": 7, "lixeira_id": 1, "peso_offset": 8123, "peso_escala": 21.5, "observacao": "…"}
```

- O dispositivo e a lixeira precisam ser da **mesma organização** (422). O schema não garante isso; é a regra que impede leituras de uma organização aparecerem em outra.
- Dispositivo ou lixeira desativados: 422.
- No máximo **uma instalação ativa por lixeira** (**409 `lixeira_com_instalacao_ativa`**) e **uma por dispositivo** (**409 `dispositivo_com_instalacao_ativa`**).
- Calibração de peso: `peso_offset` e `peso_escala` **juntos ou nenhum**, com `peso_escala` positiva e até 4 casas. **Não há edição de calibração:** recalibrar é encerrar e criar outra instalação, e o `peso_kg` já gravado continua coerente com a calibração em que foi medido.
- `iniciada_em` é sempre agora (não vem do corpo).
- Encerrar uma instalação já encerrada: **409 `instalacao_encerrada`**. Encerrar no mesmo instante do início: **409 `periodo_invalido`**.
- Depois de encerrar, o dispositivo recebe **409 `sem_instalacao_ativa`**, e leituras ainda na fila dele não têm mais onde entrar. **Encerre depois que ele descarregar a fila.**

```json
{"instalacao": {
  "id": 3, "ativa": true,
  "iniciada_em": "2026-11-03T14:00:00.000Z", "encerrada_em": null,
  "lixeira": {"id": 1, "codigo": "REN-001"},
  "dispositivo": {"id": 7, "codigo": "ESP32-002", "tipo": "real"},
  "peso_offset": 8123, "peso_escala": 21.5, "observacao": "…"
}}
```

---

## 7. Usuários

| Rota | O que faz |
|---|---|
| `GET /api/v1/usuarios` | Lista. Filtros: `papel`, `ativo`. O admin vê só a própria organização (não vê superadmins). |
| `GET /api/v1/usuarios/{id}` | Detalhe. |
| `POST /api/v1/usuarios` | Criar: `name`, `email` (único no sistema), `password` + `password_confirmation` (mín. 8), `papel` (`admin` ou `operador`). |
| `PATCH /api/v1/usuarios/{id}` | `name`, `email`, `papel` (`admin` ↔ `operador`). |
| `POST /api/v1/usuarios/{id}/ativar` / `desativar` | O desativado perde a sessão na próxima requisição. |
| `PUT /api/v1/usuarios/{id}/senha` | Redefinição administrativa (contrato de usuários §2.5). |

Regras (`CLAUDE.md` §8):
- **Superadmin nunca é criado nem promovido pela API** (`papel: "superadmin"` → 422). O primeiro vem do seeder.
- Ninguém muda o **próprio** papel nem se desativa (403). O superadmin edita o próprio nome e e-mail, mas não outro superadmin (403).
- **Uma organização nunca fica sem admin ativo:** rebaixar ou desativar o último admin ativo dá **409 `ultimo_admin`**. Admins desativados não contam.
- `password` (rotas próprias), `organizacao_id` (o usuário nunca muda de organização), `ativo` e `tag_rfid_uid` no corpo do PATCH: 422.
- A resposta tem `id`, `name`, `email`, `papel`, `organizacao`, `ativo` e `criado_em`. A senha e o UID RFID não saem.

---

## 8. Organizações (só superadmin)

| Rota | O que faz |
|---|---|
| `GET /api/v1/organizacoes` / `GET /api/v1/organizacoes/{id}` | Lista e detalhe. |
| `POST /api/v1/organizacoes` | Criar: `nome`, `cnpj`, `tipo`, `email`, `telefone`, `cidade`, `estado`. |
| `PATCH /api/v1/organizacoes/{id}` | Atualização parcial. |
| `POST /api/v1/organizacoes/{id}/ativar` / `desativar` | Desativada: os usuários dela não fazem login e perdem a sessão. Lixeiras, dispositivos e o histórico continuam. |

- `cnpj` **formatado** (`00.000.000/0000-00`), com **dígitos verificadores válidos** e único (`CLAUDE.md` §6.4).
- `tipo` ∈ `universidade`, `empresa`, `escola`, `orgao_publico`, `outro`. `estado` é a sigla em maiúsculas.
- Admin e operador: **403 em todas**, antes de qualquer validação ou busca.
- Uma organização recém-criada não tem admin. Crie um com `POST /usuarios` informando `organizacao_id`.

---

## 9. Códigos de erro desta API

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 403 | `acesso_negado` | O papel não permite a ação |
| 404 | `recurso_nao_encontrado` | Não existe **ou** é de outra organização |
| 409 | `alerta_resolvido` | Reconhecer alerta já resolvido |
| 409 | `geometria_com_leituras` | Mudar `altura_util_mm`/`zona_morta_mm` com leituras |
| 409 | `lixeira_com_instalacao_ativa` / `dispositivo_com_instalacao_ativa` / `instalacao_ativa_existente` | Segunda instalação ativa |
| 409 | `instalacao_encerrada` / `periodo_invalido` | Encerramento inválido |
| 409 | `ultimo_admin` | A organização ficaria sem admin ativo |
| 422 | `validacao_falhou` | Corpo inválido; `detalhes` por campo |
| 422 | `sem_leitura` | Coleta sem leitura anterior para o snapshot |

---

## 10. Limitações conhecidas

- **Concorrência:** coleta, instalação e "último admin" usam transação com `SELECT … FOR UPDATE`. O PHPUnit usa uma conexão só, então **não há teste automatizado de concorrência real** (como nas Etapas 14 e 17). Os testes cobrem a regra sequencial.
- **E-mail único no sistema inteiro:** ao criar um usuário, o 422 de e-mail repetido revela a um admin que aquele e-mail existe, possivelmente em outra organização. É consequência do `UNIQUE (email)` do schema.
