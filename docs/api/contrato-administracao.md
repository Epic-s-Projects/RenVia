# RenVia — Contrato das rotas administrativas (v1)

Rotas com que o **frontend React** administra o sistema (Etapa 20): reconhecimento de alertas, coletas manuais e o cadastro de lixeiras, dispositivos, instalações, usuários e organizações. Todas usam a sessão de usuário (`docs/api/contrato-usuarios.md`), o formato único de erro e o isolamento por organização (`CLAUDE.md` §7). As consultas do dashboard estão em `contrato-consultas.md`; o `POST /eventos`, de dispositivo, está em `contrato-telemetria.md` §6.

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

---

## 1. Convenções

| Assunto | Regra |
|---|---|
| Autenticação | Cookie de sessão + `X-XSRF-TOKEN` em todo POST/PATCH (contrato de usuários §1). Sem sessão: **401 `nao_autenticado`**. Senha temporária ainda não trocada: **403 `senha_pendente`** em todas estas rotas (contrato de usuários §2.6). |
| Ordem das checagens | **Sessão** (401) → **senha definida** (403 `senha_pendente`) → **superadmin em rota operacional/de usuários** (403 `acesso_negado`) → **papel** (403, antes de validar o corpo) → **validação** (422) → **organização** (404) → **Policy do registro** (403) → **regra de negócio** (409). |
| Outra organização | **404 `recurso_nao_encontrado`**, idêntico a um id inexistente. Um id de outra organização **no corpo** (`dispositivo_id`, `lixeira_id`) recebe a mesma mensagem 422 de um id inexistente. |
| `organizacao_id` | **Nunca** é enviado (422): a organização é sempre a do admin logado. (Até a Etapa 23 o superadmin a informava ao criar; desde a Etapa 24 ele não cria nada operacional.) Nenhuma atualização muda a organização de um registro. |
| Credenciais em claro | Token de dispositivo (criar, rotacionar) e **senha temporária de usuário** (criar usuário, redefinir senha, designar ou reemitir o administrador inicial): só na resposta que as gerou, com `Cache-Control: no-store`. Nenhuma outra rota as devolve. |
| Números | Número JSON (`500`, não `"500"`): texto e booleano no lugar de número dão 422. |
| Campos definidos pelo servidor | Enviados = **422** com o campo em `detalhes` (nunca ignorados em silêncio). Ex.: `ativo`, `token_hash`, `firmware`, `origem`, `iniciada_em`. |
| Exclusão | **Não existe DELETE.** Desativação lógica; o histórico é preservado (FKs `RESTRICT`). |
| Ativar/desativar | `POST .../ativar` e `POST .../desativar`, sem corpo, **idempotentes** (200 mesmo se já estava assim). |
| Paginação | `pagina` e `por_pagina` (1 a 100, padrão 20), como nas consultas. |

Quem pode o quê:

| Recurso | Superadmin | Admin | Operador |
|---|---|---|---|
| Reconhecer alerta, registrar coleta | **403** | a própria | a própria |
| Ler instalações, coletas | **403** | a própria | a própria |
| Ler dispositivos (`GET /dispositivos` e `/dispositivos/{id}`) | **403** | a própria | **403** (ajuste final: área administrativa só do admin) |
| Criar/editar lixeiras, dispositivos, instalações; emitir/rotacionar token | **403** | a própria | **403** |
| Usuários (listar, criar, editar, ativar/desativar, redefinir senha) | **403** | os da própria organização | **403** |
| Organizações (cadastro institucional) | sim | **403** | **403** |
| Administrador inicial (§8.1) | sim, só até a ativação | **403** | **403** |

**Etapa 24, regra central:** o superadmin cadastra a organização e designa o administrador inicial. A partir daí, a gestão interna (equipe e dados) pertence aos administradores da própria organização. Desativar o cadastro da organização não dá ao superadmin acesso aos dados dela. A restrição é de autorização (middleware `papel.organizacional` → scopes vazios → Policies): ela não torna absoluta a privacidade entre o superadmin e a organização, porque o provisionamento inicial pressupõe confiança em quem cadastra (contrato de usuários §2.6).

---

## 2. Alertas: reconhecer

### `POST /api/v1/alertas/{id}/reconhecer`

O usuário declara que **viu** o alerta. **Não resolve:** o alerta continua aberto e só fecha por histerese (leituras abaixo do limiar de fechamento) ou por coleta. Por isso não existe "resolver manualmente": com a lixeira ainda cheia, as próximas leituras o reabririam (`CLAUDE.md` §12.1).

- Sem corpo. **200** com `{"alerta": {...}}` no formato de `GET /alertas` (`contrato-consultas.md` §6).
- Operador e admin da organização podem. Superadmin: 403 (Etapa 24).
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
- **`ocupacao_antes` é a ocupação OPERACIONAL imediatamente antes da coleta (Etapa 35).** Na primeira coleta depois de uma medição, é a medição (como sempre). Se já existe uma coleta **anterior a esta e posterior à última medição** (duas coletas sem leitura no meio), a ocupação antes desta **não é a medida** (95 %): numa lixeira **simulada** era 0 % (pela primeira coleta), então grava **`ocupacao_antes = 0` e `peso_antes_kg = null`**; numa lixeira **real** ela é desconhecida e a coleta é **recusada com 422 `sem_medicao_apos_coleta`** (a coluna é `NOT NULL` e não se inventa dado). **Limitação provisória do MVP** (decisão da equipe): é necessária uma nova medição do dispositivo após a coleta anterior para registrar outra coleta nessa lixeira real. Futuramente `ocupacao_antes` poderia ser nulo, para registrar coletas físicas com o sensor offline, mas isso exige migration (começando por `database/09_coletas.sql`) e não foi feito. Coletas já gravadas **não são reinterpretadas**.
- **Efeito na ocupação exibida:** a coleta **não cria leitura** e **não** toca `ultimo_contato_em`. Lixeira simulada → ocupação operacional 0 % (`coleta_simulada`); real → `anterior_a_coleta` (não confirmada). Ver `contrato-consultas.md` §3 (`ocupacao_operacional`).
- **Deduplicação:** se já existe coleta da **mesma lixeira** com `ocorrida_em` a até **60 s** (`ColetaService::JANELA_DEDUPLICACAO_S`), a existente é devolvida com **200** e nenhuma outra é gravada (duplo clique, reenvio). Coleta nova: **201**. É uma heurística (`CLAUDE.md` §11.5): duas coletas reais em menos de 60 s viram uma.
- **Alertas:** os alertas **abertos até `ocorrida_em`** da lixeira são resolvidos com `motivo_resolucao = "coleta"` e `resolvido_em = ocorrida_em` (ou o `reconhecido_em`, se for posterior). Um alerta aberto depois de `ocorrida_em` continua aberto. **Desde a Etapa 34** a coleta também entra na **fronteira temporal** da avaliação de alertas: uma leitura medida ANTES de `ocorrida_em` (por exemplo, uma fila do ESP32 que chega depois) é gravada no histórico, mas não recria o alerta que a coleta encerrou; uma leitura POSTERIOR avalia normalmente e pode abrir um alerta novo (CLAUDE.md §12.1).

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
| `GET /api/v1/dispositivos` | Lista. Filtros: `tipo` (`real`/`simulado`), `ativo`. **Só admin:** operador e superadmin recebem 403 `acesso_negado`. |
| `GET /api/v1/dispositivos/{id}` | Detalhe. **Só admin.** Operador: 403 mesmo para id inexistente ou de outra organização (sem revelar existência); admin com id de outra organização: 404. |
| `POST /api/v1/dispositivos` | Criar. Corpo: `codigo` (até 32, único na organização), `tipo` (`real` ou `simulado`). **Real:** emite a credencial (resposta com `token`). **Simulado:** NÃO devolve `token` (ver abaixo). |
| `PATCH /api/v1/dispositivos/{id}` | Só `codigo`. `tipo` e `organizacao_id` não mudam depois da criação: o tipo define a plausibilidade temporal (`CLAUDE.md` §11.6) e o significado de `boot_count` (§11.2). |
| `POST /api/v1/dispositivos/{id}/ativar` / `desativar` | Desativado: a API do dispositivo responde **403 `dispositivo_inativo`**. |
| `POST /api/v1/dispositivos/{id}/token` | **Rotacionar** o token (a mesma ação para qualquer tipo; o dashboard só a oferece para dispositivo real). O token anterior, se houver, para de valer **na hora**. |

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

- **O `token` em claro só existe na resposta de criar (dispositivo REAL) e de rotacionar**, com `Cache-Control: no-store`. Copie-o na hora para o firmware: não há rota que o devolva de novo. O banco guarda só o bcrypt do segredo (contrato de telemetria §2.3).
- **Dispositivo SIMULADO: a criação não devolve token.** O Simulador manual do dashboard usa a sessão do admin e não precisa dele. O simulador Python, que era o único cliente de `POST /telemetria` com token de dispositivo simulado, foi removido (Etapa 32). Como `token_hash` é `NOT NULL`, a criação grava o hash de um segredo gerado e **descartado** na hora (nunca devolvido, gravado em claro nem logado): ninguém o conhece, então nenhuma credencial utilizável existe (a rota de rotação continua aceitando um simulado, se um dia for preciso emitir um token). Dispositivos simulados criados antes, pelo comando removido, podem ter tokens ainda válidos até serem revogados. Sem migration. A autenticação do dispositivo (`AutenticarDispositivo`) não mudou.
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
| `POST /api/v1/usuarios` | Criar: `name`, `email` (único no sistema), `papel` (`admin` ou `operador`). **Sem senha** (Etapa 24): `password`/`password_confirmation` = 422. **201** com `{"usuario": {...}, "senha_temporaria": "..."}` e `Cache-Control: no-store`; a conta nasce no primeiro acesso (`precisa_trocar_senha: true`). |
| `PATCH /api/v1/usuarios/{id}` | `name`, `email`, `papel` (`admin` ↔ `operador`). |
| `POST /api/v1/usuarios/{id}/ativar` / `desativar` | O desativado perde a sessão na próxima requisição. |
| `PUT /api/v1/usuarios/{id}/senha` | Redefinição administrativa: corpo vazio, nova senha temporária gerada (contrato de usuários §2.5). |

Regras (`CLAUDE.md` §8):
- **Só o admin**, na própria organização. Superadmin: **403** em todas as rotas desta seção, inclusive sobre si mesmo (Etapa 24).
- **Superadmin nunca é criado nem promovido pela API** (`papel: "superadmin"` → 422). O primeiro vem do seeder.
- Ninguém muda o **próprio** papel nem se desativa (403).
- **Uma organização nunca fica sem admin ativo:** rebaixar ou desativar o último admin ativo dá **409 `ultimo_admin`**. Admins desativados não contam; um admin pendente de primeiro acesso conta. Sem o superadmin, em sequência o alvo nunca é o último (o ator é outro admin ativo); a regra segura a **corrida** entre dois admins (lock no `GestaoDeUsuarios`).
- `password` (rotas próprias), `organizacao_id` (o usuário nunca muda de organização), `ativo`, `tag_rfid_uid` e `senha_definida_em` no corpo do PATCH: 422.
- A resposta tem `id`, `name`, `email`, `papel`, `precisa_trocar_senha`, `organizacao`, `ativo` e `criado_em`. A senha e o UID RFID não saem.

---

## 8. Organizações (só superadmin)

| Rota | O que faz |
|---|---|
| `GET /api/v1/organizacoes` / `GET /api/v1/organizacoes/{id}` | Lista e detalhe. |
| `POST /api/v1/organizacoes` | Criar: `nome`, `cnpj`, `tipo`, `email`, `telefone`, `cidade`, `estado`. |
| `PATCH /api/v1/organizacoes/{id}` | Atualização parcial. |
| `POST /api/v1/organizacoes/{id}/ativar` / `desativar` | Desativada: os usuários dela não fazem login e perdem a sessão. Lixeiras, dispositivos e o histórico continuam. |

- `cnpj` **formatado** (`00.000.000/0000-00`, 14 dígitos) e único (`CLAUDE.md` §6.4). **Dígitos verificadores NÃO são conferidos** (nem os de dígitos iguais são recusados): para fins acadêmicos e de demonstração, o RenVia valida o formato e a unicidade do CNPJ, mas não exige dígitos verificadores matematicamente válidos. É decisão de escopo, não falha do validador; um CNPJ aceito não foi validado perante a Receita Federal. Sem máscara, com menos ou mais de 14 dígitos, ou fora do formato: 422 `validacao_falhou` no campo `cnpj`. A mesma regra vale no `POST` e no `PATCH`.
- `telefone`: texto, obrigatório na criação, até 30 caracteres. O servidor não impõe formato; o frontend envia o celular formatado, `(XX) XXXXX-XXXX`.
- `tipo` ∈ `universidade`, `empresa`, `escola`, `orgao_publico`, `outro`. `estado` é a sigla em maiúsculas.
- Admin e operador: **403 em todas**, antes de qualquer validação ou busca.
- **Resposta institucional (Etapa 24):** os campos do cadastro + `administracao`. Nenhuma lixeira, localização, dispositivo, leitura, alerta, coleta, contagem ou agregado operacional, nenhum operador nem outro admin (testado em `SuperadminInstitucionalTest`):

```json
{"organizacao": {"id": 2, "nome": "...", "cnpj": "...", "tipo": "escola", "email": "...", "telefone": "...",
                 "cidade": "...", "estado": "SP", "ativo": true, "criado_em": "...",
                 "administracao": {"situacao": "aguardando_primeiro_acesso",
                                   "administrador_inicial": {"name": "...", "email": "...", "ativo": true, "senha_pendente": true}}}}
```

`situacao` ∈ `sem_administrador` (nenhuma linha `papel = admin` na organização), `aguardando_primeiro_acesso` (há admin, nenhum com a senha definida) ou `ativa` (algum admin já definiu a senha). `administrador_inicial` é o admin de menor id (`null` em `sem_administrador`).

### 8.1 Administrador inicial (Etapa 24, só superadmin)

| Rota | O que faz |
|---|---|
| `POST /api/v1/organizacoes/{id}/administrador-inicial` | Designa o **primeiro** admin: `name`, `email`. Só em organização **ativa** que **nunca recebeu admin** (uma conta pendente já conta). **201** com `organizacao` e `senha_temporaria`, `no-store`. |
| `POST /api/v1/organizacoes/{id}/administrador-inicial/senha` | **Caso A** da recuperação: a senha temporária se perdeu antes do primeiro acesso. Gera outra (a anterior deixa de valer). **200** com `organizacao` e `senha_temporaria`. |
| `PATCH /api/v1/organizacoes/{id}/administrador-inicial` | Corrige só o `email` do inicial (digitado errado). **200** com `organizacao`. |

- Reemitir e corrigir só valem em `aguardando_primeiro_acesso`. Depois da ativação, **409 `administracao_ativada`**, de vez: o ator de qualquer mudança de conta passa a ser um admin com senha definida, que não age sobre si mesmo, então sempre resta um admin ativado.
- `password`, `papel`, `organizacao_id`, `ativo`, `tag_rfid_uid` e `senha_definida_em` no corpo: 422. E-mail repetido: 422. Organização inexistente: 404.
- Concorrência: cada operação trava a linha da organização (`FOR UPDATE`) antes de conferir; duas designações simultâneas criam um só admin.
- Não existe rota do superadmin para editar, desativar, reativar ou redefinir a senha de um admin já ativo, nem para criar admins adicionais.

### 8.2 Recuperação excepcional (caso B): sem API

Se nenhum administrador legítimo consegue entrar depois que a organização começou a operar, quem administra o **servidor** roda:

```
php artisan renvia:recuperar-acesso-admin {organizacao_id} {email} --motivo="..." [--reativar] [--confirmar]
```

- Age só sobre um admin **existente** daquela organização (nunca cria conta); organização desativada é recusada.
- Exige `--motivo` (10 caracteres ou mais) e confirmação explícita (pergunta, ou `--confirmar` sem interação). Conta desativada só é reativada com `--reativar`.
- Gera senha temporária (só o hash é gravado), devolve a conta ao primeiro acesso, encerra as sessões e mostra a senha **uma vez no terminal**; não a grava em arquivo nenhum.
- Registra `Log::warning('renvia.recuperacao_admin')` com organização, conta, motivo e instante, **sem** a senha.
- Limitações: a verificação de quem pede é procedimento fora do sistema; o log em arquivo não é à prova de adulteração por quem administra o servidor; quem roda o comando conhece a temporária até a troca.

---

## 9. Códigos de erro desta API

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 403 | `acesso_negado` | O papel não permite a ação (inclui o superadmin em rota operacional ou de usuários) |
| 403 | `senha_pendente` | A senha ainda é a temporária (contrato de usuários §2.6) |
| 409 | `administrador_ja_designado` | A organização já recebeu um administrador (§8.1) |
| 409 | `administracao_ativada` | O administrador inicial já ativou a conta (§8.1) |
| 409 | `sem_administrador_inicial` | Reemitir/corrigir sem administrador designado (§8.1) |
| 409 | `organizacao_inativa` | Designar/reemitir/corrigir em organização desativada (§8.1) |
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
