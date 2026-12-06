# RenVia — Contrato das rotas administrativas (v1)

Rotas com que o **frontend React** administra o sistema: reconhecer alertas, coletas manuais e cadastro de lixeiras, dispositivos, instalações, usuários e organizações. Usam a sessão (`contrato-usuarios.md`) e o formato único de erro `{"erro": {"codigo", "mensagem", "detalhes"}}`. Consultas: `contrato-consultas.md`. `POST /eventos` (dispositivo): `contrato-telemetria.md`. Simulador: `contrato-simulacao.md`. Arquitetura: `docs/arquitetura-backend.md`.

---

## 1. Convenções e permissões

| Assunto | Regra |
|---|---|
| Autenticação | Cookie de sessão + `X-XSRF-TOKEN` em POST/PATCH/PUT. Sem sessão: 401. Senha temporária pendente: **403 `senha_pendente`**. |
| Ordem das checagens | sessão (401) → senha definida (403) → **superadmin em rota operacional/de usuários** (403 `acesso_negado`) → **papel** (403, antes de validar) → **validação** (422) → **escopo da organização** (404) → **Policy** (403) → **regra de negócio** (409). |
| Outra organização | **404 `recurso_nao_encontrado`**, idêntico a id inexistente. Id de outra organização **no corpo** (`dispositivo_id`, `lixeira_id`) dá o mesmo 422 de id inexistente. |
| `organizacao_id` | Nunca enviado (422): é sempre a do admin logado; nenhuma atualização a muda. |
| Campos do servidor | Enviados = **422** (nunca ignorados): `ativo`, `token`, `token_hash`, `firmware`, `rssi`, `ultimo_contato_em`, `iniciada_em`, `origem` etc. |
| Credenciais em claro | Token de dispositivo (criar `real`, rotacionar) e **senha temporária** (criar usuário, redefinir, administrador inicial): só na resposta que as gerou, com `Cache-Control: no-store, private`. |
| Números | Número JSON (`500`, não `"500"`); texto no lugar de número dá 422. |
| Exclusão / ativação | **Sem DELETE** (desativação lógica, histórico preservado). `POST .../ativar` e `.../desativar` sem corpo, **idempotentes** (200). |
| Paginação | `pagina`, `por_pagina` (1 a 100, padrão 20) → `paginacao: {pagina, por_pagina, total, ultima_pagina}`. |

| Recurso | Superadmin | Admin | Operador |
|---|---|---|---|
| Reconhecer alerta; registrar/listar coletas; ler instalações | 403 | própria organização | própria organização |
| `GET /dispositivos`, `GET /dispositivos/{id}` | 403 | sim | **403** (inclusive para id inexistente) |
| Criar/editar lixeiras, dispositivos, instalações; ativar/desativar; token | 403 | sim | 403 |
| Usuários (todas as rotas) | 403 | só da própria organização | 403 |
| Organizações e administrador inicial | sim | 403 | 403 |

O superadmin é **institucional**: cadastra organizações e designa o administrador inicial; não vê nem opera lixeiras, dispositivos, leituras, alertas, coletas nem usuários internos (middleware `papel.organizacional` → scopes vazios → Policies sem privilégio). Desativar a organização não lhe dá acesso aos dados dela.

---

## 2. Alertas: reconhecer

`POST /api/v1/alertas/{id}/reconhecer` (admin, operador). Sem corpo. O usuário declara que **viu** o alerta; **não resolve** (o alerta só fecha pela histerese ou por coleta; não há resolução manual por rota).

- **200** `{"alerta": {...}}` no formato de `GET /alertas` (`contrato-consultas.md` §6). Repetido: 200 e o `reconhecido_em` é o do **primeiro** (`max(agora, aberto_em)`).
- **409 `alerta_resolvido`**: já resolvido. 404 outra organização; 403 superadmin.

---

## 3. Coletas manuais

| Rota | Finalidade |
|---|---|
| `POST /api/v1/lixeiras/{id}/coletas` | Registra um esvaziamento (`origem = "manual"`). **201** nova, **200** já existente (deduplicação). |
| `GET /api/v1/lixeiras/{id}/coletas` | `{"coletas": [...], "paginacao": {...}}` por `ocorrida_em` decrescente. UID RFID e e-mail de quem registrou não saem. |

Corpo opcional: `{"ocorrida_em": "2026-11-03T13:50:00Z"}` (`Z`, fração opcional de 3 dígitos). Sem ele, agora; com ele, de **30 dias atrás a 5 min à frente** (senão 422). `origem`, `usuario_id`, `evento_id`, `tag_rfid_uid`, `ocupacao_antes`, `peso_antes_kg` no corpo: 422.

```json
{"coleta": {"id": 12, "lixeira_id": 1, "origem": "manual", "ocorrida_em": "2026-11-03T14:00:00.000Z",
            "ocupacao_antes": 92, "peso_antes_kg": 4.25, "usuario": {"id": 3, "name": "Operadora"},
            "evento_id": null, "registrada_em": "2026-11-03T14:00:00.000Z"}}
```

- **Deduplicação:** coleta da **mesma lixeira** a até **60 s** (`ColetaService::JANELA_DEDUPLICACAO_S`) devolve a existente (200). É heurística: duas coletas reais em menos de 60 s viram uma.
- **`ocupacao_antes`/`peso_antes_kg`** vêm da última leitura da lixeira (qualquer instalação) com `medido_em <= ocorrida_em`. **Sem leitura: 422 `sem_leitura`** (coluna `NOT NULL`; dado não se inventa).
- **Segunda coleta sem medição no meio:** `ocupacao_antes` seria a ocupação operacional, não a medida. Lixeira **simulada**: grava `0` e `peso_antes_kg = null`. Lixeira **real**: **422 `sem_medicao_apos_coleta`** (precisa de nova medição do dispositivo depois da coleta anterior; limitação provisória do MVP). Coletas já gravadas não são reinterpretadas.
- **Alertas:** os abertos **até `ocorrida_em`** são resolvidos com `motivo_resolucao = "coleta"`; alerta aberto depois continua aberto. A coleta entra na **fronteira temporal** dos alertas: leitura medida **antes** dela (fila que chega tarde) é gravada, mas não recria o alerta encerrado; leitura **posterior** avalia normalmente.
- **Ocupação exibida:** a coleta **não cria leitura** nem toca `ultimo_contato_em`. Lixeira simulada → `ocupacao_operacional` 0 % (`coleta_simulada`); real → `anterior_a_coleta` (não confirmada). Ver `contrato-consultas.md` §3.

### 3.1 Coletas por RFID (Etapa 41)

Não há rota nova: o dispositivo registra a coleta com `POST /api/v1/eventos` e o evento `rfid_lido` (contrato-telemetria §6.5.1), pelo **mesmo núcleo** da coleta manual (`ColetaService`): a mesma janela de 60 s por lixeira, o mesmo snapshot, as mesmas regras de duas coletas sem medição e a mesma resolução de alertas. No histórico (`GET /lixeiras/{id}/coletas`) a coleta aparece com `origem = "rfid"`, `usuario` (`id` e `name` de quem tem o cartão) e `evento_id`; o **UID não sai** (nem o e-mail).

**Vínculo do cartão (sem rota, sem tela):** comando de servidor `php artisan renvia:vincular-cartao {usuario} {uid}`.
- **Simulação por padrão:** sem `--gravar`, só valida e mostra o que faria; nada é alterado. Para gravar: `--gravar` e confirmação interativa (ou `--confirmar`, em modo não interativo).
- Recusa: usuário inexistente, **superadmin** (o banco também proíbe), papel diferente de admin/operador, usuário **inativo** ou organização inativa, UID fora do formato (hexadecimal sem separadores, 8, 14 ou 20 caracteres; minúsculas viram maiúsculas) e UID **já vinculado a outro usuário da mesma organização** (`uq_usuarios_org_rfid`). O mesmo UID em outra organização não conflita e não é consultado.
- Se o usuário já tem outro cartão, o comando avisa que ele será **substituído**. Não há comando de remoção nesta etapa.
- O log (`renvia.vinculo_cartao`) registra organização, usuário e instante, **sem o UID**. Nunca cria usuário nem escolhe quem recebe o cartão.
- Nenhuma API de usuário aceita ou devolve `tag_rfid_uid` (`prohibited` no corpo, ausente da resposta).

---

## 4. Lixeiras (só admin)

| Rota | Finalidade |
|---|---|
| `POST /api/v1/lixeiras` | Criar. **201** `{"lixeira": ...}` no formato de `GET /lixeiras/{id}`. |
| `PATCH /api/v1/lixeiras/{id}` | Atualização parcial. **200**, mesmo formato. |
| `POST /api/v1/lixeiras/{id}/ativar` / `desativar` | Muda `ativo` (desativada **continua recebendo telemetria**). |

| Campo | Regra | Padrão |
|---|---|---|
| `codigo` | texto até 32; **obrigatório** na criação; único na organização (422) | |
| `descricao` | texto até 120; obrigatório na criação | |
| `latitude` / `longitude` | −90..90 / −180..180, até **6 casas** (sem arredondar); obrigatórios na criação (`(0, 0)` = "localização não cadastrada") | |
| `altura_util_mm` | inteiro ≥ 1; obrigatório na criação | |
| `zona_morta_mm` | inteiro ≥ 0 | 20 |
| `volume_util_l` | > 0, até 9999,99 (2 casas); obrigatório na criação | |
| `limiar_atencao` / `limiar_critico` | inteiros 0..100 | 70 / 90 |
| `histerese_pct` | inteiro 0..20 | 5 |
| `intervalo_envio_s` | inteiro ≥ 1 (base do online/offline) | 900 |

Regras entre campos (422; numa atualização valem sobre os valores finais): `zona_morta_mm < altura_util_mm`; `limiar_atencao < limiar_critico`; `limiar_atencao − histerese_pct >= 0`; `limiar_critico − histerese_pct > limiar_atencao` (mantém os alertas aninhados).

**409 `geometria_com_leituras`:** `altura_util_mm` e `zona_morta_mm` não mudam em lixeira que já tem leituras (a `ocupacao_pct` gravada usou a geometria antiga); reenviar o mesmo valor não conta. Limiares, histerese e intervalo podem mudar e valem para as leituras seguintes. Não há rota de recalibração.

---

## 5. Dispositivos (só admin, inclusive leitura)

| Rota | Finalidade |
|---|---|
| `GET /api/v1/dispositivos` | Lista; filtros `tipo` (`real`/`simulado`), `ativo`. |
| `GET /api/v1/dispositivos/{id}` | Detalhe. Admin de outra organização: 404. |
| `POST /api/v1/dispositivos` | Criar: `codigo` (até 32, único na organização) e `tipo` (`real`/`simulado`), ambos obrigatórios. |
| `PATCH /api/v1/dispositivos/{id}` | Só `codigo`. `tipo` e `organizacao_id` não mudam (422): o tipo define a plausibilidade temporal e o significado de `boot_count`. |
| `POST /api/v1/dispositivos/{id}/ativar` / `desativar` | Desativado: a API do dispositivo responde 403 `dispositivo_inativo`. |
| `POST /api/v1/dispositivos/{id}/token` | **Rotacionar** o token (qualquer tipo; o dashboard só oferece para `real`). O anterior deixa de valer **na hora**. |

Operador e superadmin: **403 `acesso_negado`** em todas (o operador vê o dispositivo instalado pelas consultas de lixeiras).

```json
{"dispositivo": {"id": 7, "codigo": "ESP32-002", "tipo": "real", "ativo": true,
                 "organizacao": {"id": 1, "nome": "..."}, "firmware": "nao-reportado", "rssi": null,
                 "ultimo_contato_em": null,
                 "instalacao_ativa": {"id": 3, "lixeira": {"id": 1, "codigo": "REN-001"}},
                 "criado_em": "2026-11-07T18:00:00.000Z"},
 "token": "7.Qm9hX2..."}
```

- O **`token` em claro** só existe na resposta de **criar dispositivo `real`** e de **rotacionar** (`no-store`); o banco guarda só o bcrypt do segredo (`contrato-telemetria.md` §2). `instalacao_ativa` é `null` sem instalação.
- **Dispositivo `simulado`: a criação não devolve `token`** (o simulador manual usa a sessão do admin). Como `token_hash` é `NOT NULL`, grava-se o hash de um segredo gerado e descartado na hora: nenhuma credencial utilizável existe.
- `firmware`, `rssi` e `ultimo_contato_em` são reportados pelo dispositivo, não editáveis.

---

## 6. Instalações

| Rota | Finalidade | Permissão |
|---|---|---|
| `POST /api/v1/instalacoes` | Instalar um dispositivo numa lixeira, **agora** (201) | admin |
| `POST /api/v1/instalacoes/{id}/encerrar` | Encerrar agora (200) | admin |
| `GET /api/v1/instalacoes/{id}` | Detalhe | admin, operador |
| `GET /api/v1/lixeiras/{id}/instalacoes` | Histórico paginado: ativa primeiro, depois as encerradas (recentes antes) | admin, operador |

Corpo de criação: `{"dispositivo_id": 7, "lixeira_id": 1, "observacao": "..."}` (`dispositivo_id` e `lixeira_id` obrigatórios). Resposta: `{"instalacao": {id, ativa, iniciada_em, encerrada_em, lixeira: {id, codigo}, dispositivo: {id, codigo, tipo}, peso_offset, peso_escala, observacao}}`.

- Dispositivo e lixeira da **mesma organização** (422; o schema não garante, e sem isso haveria vazamento entre organizações) e **ativos** (422).
- **409** `lixeira_com_instalacao_ativa` / `dispositivo_com_instalacao_ativa` (uma instalação ativa por lixeira e por dispositivo; `instalacao_ativa_existente` é a rede de segurança do índice único). Encerrar já encerrada: **409 `instalacao_encerrada`**; no mesmo instante do início: **409 `periodo_invalido`**.
- `iniciada_em`/`encerrada_em` no corpo: 422 (sempre agora, pelo servidor).
- `peso_offset` (inteiro) e `peso_escala` (> 0, até 4 casas) existem na API, **juntos ou nenhum**, mas o formulário do dashboard não os envia (sem calibração, `peso_kg = NULL`). Calibração não se edita: recalibrar é encerrar e criar outra instalação.
- Depois de encerrar, o dispositivo recebe 409 `sem_instalacao_ativa` e leituras ainda na fila dele não têm onde entrar: **encerre depois que ele descarregar a fila.**

---

## 7. Usuários (só admin, própria organização)

| Rota | Finalidade |
|---|---|
| `GET /api/v1/usuarios` | Lista (filtros `papel`, `ativo`); não inclui superadmins. |
| `GET /api/v1/usuarios/{id}` | Detalhe. |
| `POST /api/v1/usuarios` | Criar: `name` (até 120), `email` (até 160, **único no sistema**), `papel` (`admin`/`operador`). **Sem senha** (`password`/`password_confirmation` → 422). **201** `{"usuario": {...}, "senha_temporaria": "..."}` (`no-store`); a conta nasce no primeiro acesso. |
| `PATCH /api/v1/usuarios/{id}` | `name`, `email`, `papel` (`admin` ↔ `operador`). |
| `POST /api/v1/usuarios/{id}/ativar` / `desativar` | O desativado perde a sessão na próxima requisição. |
| `PUT /api/v1/usuarios/{id}/senha` | Redefinição administrativa, corpo vazio, senha temporária gerada (`contrato-usuarios.md` §2.4). |

Resposta do usuário: `id`, `name`, `email`, `papel`, `precisa_trocar_senha`, `organizacao`, `ativo`, `criado_em`. Senha, hash e UID RFID nunca saem.

- **Superadmin nunca é criado nem promovido pela API** (`papel: "superadmin"` → 422): nasce só do seeder ou direto no banco.
- `organizacao_id`, `password`, `ativo`, `tag_rfid_uid`, `senha_definida_em` no corpo: 422.
- Ninguém muda o **próprio** papel nem se desativa (403).
- **409 `ultimo_admin`:** rebaixar/desativar o último admin ativo da organização (lock `FOR UPDATE` no `GestaoDeUsuarios` segura a corrida entre dois admins). Admin pendente conta; desativado não.
- E-mail repetido (422) revela que ele existe, talvez em outra organização: consequência do `UNIQUE (email)`.

---

## 8. Organizações (só superadmin)

| Rota | Finalidade |
|---|---|
| `GET /api/v1/organizacoes` (paginada, por nome), `GET /api/v1/organizacoes/{id}` | Lista e detalhe. |
| `POST /api/v1/organizacoes` | Criar (**201**); todos os campos obrigatórios. |
| `PATCH /api/v1/organizacoes/{id}` | Atualização parcial. |
| `POST /api/v1/organizacoes/{id}/ativar` / `desativar` | Desativada: usuários dela não fazem login e perdem a sessão; lixeiras, dispositivos e histórico continuam. |

Campos (`ativo` → 422): `nome` (até 150); `cnpj`; `tipo` ∈ `universidade`, `empresa`, `escola`, `orgao_publico`, `outro`; `email` (até 160); `telefone` (texto até 30, sem formato imposto pelo servidor); `cidade` (até 100); `estado` (sigla em maiúsculas).

- **`cnpj`:** **formatado** `00.000.000/0000-00` e único. Valida **só formato e unicidade**; dígitos verificadores NÃO são conferidos (decisão acadêmica: CNPJ fictício como `11.111.111/1111-11` é aceito). Sem máscara ou fora do formato: 422 em `cnpj`. Mesma regra no POST e no PATCH.
- Admin e operador: **403 em todas**, antes de validar ou buscar.
- **Resposta institucional:** campos do cadastro + `administracao`; nenhuma lixeira, dispositivo, leitura, alerta, coleta, contagem, operador nem outro admin.

```json
{"organizacao": {"id": 2, "nome": "...", "cnpj": "...", "tipo": "escola", "email": "...", "telefone": "...",
                 "cidade": "...", "estado": "SP", "ativo": true, "criado_em": "...",
                 "administracao": {"situacao": "aguardando_primeiro_acesso",
                                   "administrador_inicial": {"name": "...", "email": "...", "ativo": true, "senha_pendente": true}}}}
```

`situacao` ∈ `sem_administrador` (nenhuma linha `papel = admin`; `administrador_inicial: null`), `aguardando_primeiro_acesso` (há admin, nenhum com senha definida) ou `ativa` (algum admin já definiu a senha). `administrador_inicial` é o admin de menor id.

**Vários superadmins:** as organizações pertencem à plataforma, não a quem as cadastrou; todo superadmin ativo vê a mesma lista e tem as mesmas permissões (a Policy decide só pelo papel).

### 8.1 Administrador inicial (só superadmin)

| Rota | Finalidade |
|---|---|
| `POST /api/v1/organizacoes/{id}/administrador-inicial` | Designa o **primeiro** admin: `name`, `email`. **201** `{"organizacao": ..., "senha_temporaria": "..."}` (`no-store`). |
| `POST /api/v1/organizacoes/{id}/administrador-inicial/senha` | Reemite a senha temporária perdida antes do primeiro acesso (a anterior deixa de valer). **200** com `organizacao` e `senha_temporaria`. |
| `PATCH /api/v1/organizacoes/{id}/administrador-inicial` | Corrige só o `email`. **200** `{"organizacao": ...}`. |

- Designar só em organização **ativa** que **nunca recebeu admin** (uma conta pendente já conta; não é "nenhum admin ativo"): senão 409 `organizacao_inativa` ou `administrador_ja_designado`.
- Reemitir e corrigir só valem em `aguardando_primeiro_acesso`; depois da ativação: **409 `administracao_ativada`**, de vez. Sem admin designado: 409 `sem_administrador_inicial`; organização inativa: 409 `organizacao_inativa`.
- `password`, `papel`, `organizacao_id`, `ativo`, `tag_rfid_uid`, `senha_definida_em` no corpo: 422 (`name` também, no PATCH). E-mail repetido: 422. Organização inexistente: 404.
- Cada operação trava a linha da organização (`FOR UPDATE`): duas designações simultâneas criam um só admin. Não existe rota do superadmin para editar, desativar, reativar ou redefinir a senha de admin já ativo, nem para criar admins adicionais.

### 8.2 Recuperação excepcional (sem API)

Se nenhum administrador legítimo entra depois que a organização começou a operar, quem administra o **servidor** roda:

```
php artisan renvia:recuperar-acesso-admin {organizacao_id} {email} --motivo="..." [--reativar] [--confirmar]
```

Age só sobre um admin **existente** da organização (nunca cria conta; organização desativada é recusada). Exige `--motivo` (10+ caracteres) e confirmação (pergunta, ou `--confirmar`); conta desativada só é reativada com `--reativar`. Gera senha temporária (só o hash é gravado), devolve a conta ao primeiro acesso, encerra as sessões e mostra a senha **uma vez no terminal**, sem gravá-la em arquivo. Registra `Log::warning('renvia.recuperacao_admin')` com organização, conta, motivo e instante, **sem** a senha. Limites: verificar quem pede é procedimento fora do sistema; quem roda o comando conhece a temporária até a troca.

---

## 9. Erros específicos

Além de `acesso_negado`, `senha_pendente`, `recurso_nao_encontrado` e `validacao_falhou` (§1):

| HTTP | `erro.codigo` | Quando |
|---|---|---|
| 409 | `alerta_resolvido` | Reconhecer alerta já resolvido |
| 409 | `geometria_com_leituras` | Mudar `altura_util_mm`/`zona_morta_mm` com leituras |
| 409 | `lixeira_com_instalacao_ativa`, `dispositivo_com_instalacao_ativa`, `instalacao_ativa_existente` | Segunda instalação ativa |
| 409 | `instalacao_encerrada`, `periodo_invalido` | Encerramento inválido |
| 409 | `ultimo_admin` | A organização ficaria sem admin ativo |
| 409 | `administrador_ja_designado`, `administracao_ativada`, `sem_administrador_inicial`, `organizacao_inativa` | Administrador inicial (§8.1) |
| 422 | `sem_leitura` | Coleta sem leitura até `ocorrida_em` |
| 422 | `sem_medicao_apos_coleta` | Segunda coleta em lixeira **real** sem nova medição |

**Limitações:** não há teste automatizado de concorrência real (o PHPUnit usa uma conexão); com a organização desativada, os dispositivos dela continuam enviando telemetria (o middleware do dispositivo confere só `dispositivos.ativo`), embora login e sessões dos usuários sejam bloqueados.
