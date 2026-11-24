# RenVia — Contrato da API de usuários (v1)

Rotas usadas pelo **frontend React**: sessão, login, troca de senha, primeiro acesso e redefinição administrativa. O contrato dos **dispositivos** (ESP32) está em `contrato-telemetria.md`; os dois fluxos de autenticação são separados e a credencial de um não vale no outro. Contexto de arquitetura: `docs/arquitetura-backend.md`.

Formato único de erro em toda a API (o frontend decide por status HTTP + `erro.codigo`; a `mensagem` é para humanos e pode mudar):

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

---

## 1. Autenticação (Sanctum em modo SPA)

Sessão por **cookie**; não existe token de usuário e nada é guardado em `localStorage`.

1. `GET /sanctum/csrf-cookie`: grava o cookie `XSRF-TOKEN`. Fazer antes do login e de novo após logout ou 419.
2. `POST /api/v1/auth/login`: grava o cookie de sessão `renvia-session` (`HttpOnly`, `SameSite=Lax`).
3. Toda requisição que **altera** algo (POST, PUT, PATCH) envia `X-XSRF-TOKEN` com o valor (decodificado) do cookie `XSRF-TOKEN`. Toda requisição envia `Accept: application/json`.

O frontend usa `fetch` com `credentials: 'same-origin'` (`frontend/src/api/cliente.ts`) e o **proxy do Vite** (`/api` e `/sanctum` → `127.0.0.1:8000`): navegador e API na mesma origem, sem CORS.

**Armadilha localhost × 127.0.0.1.** Para o cookie, `localhost` e `127.0.0.1` são sites diferentes: a página e a API devem usar o **mesmo nome de host**. Abrir o React sempre em `http://localhost:5173` (`.env`: `FRONTEND_URL=http://localhost:5173`, `SANCTUM_STATEFUL_DOMAINS=localhost:5173`).

| Sintoma | Causa provável |
|---|---|
| Login → **403 `acesso_negado`** citando localhost × 127.0.0.1 | Origem fora de `SANCTUM_STATEFUL_DOMAINS` (ex.: `127.0.0.1:5173`) |
| Login → **419 `csrf_invalido`** após o `csrf-cookie` | Página e API em hosts diferentes: o `XSRF-TOKEN` não foi gravado |
| Login 200 e `/auth/me` seguinte → **401** | Mesma causa, ou cookies não enviados |

O PHPUnit desliga o CSRF; o fluxo real de cookie e CSRF (24 verificações) é provado por `bash backend/scripts/fumaca/fumaca_sanctum.sh` (servidor real + `curl`, só em `renvia_test`).

---

## 2. Endpoints

| Rota | Quem | Resultado |
|---|---|---|
| `POST /api/v1/auth/login` | público (5/min por e-mail + IP) | 200 `{usuario}` |
| `POST /api/v1/auth/logout` | autenticado | 204 (encerra a sessão e troca o CSRF) |
| `GET /api/v1/auth/me` | autenticado, **inclusive com senha pendente** | 200 `{usuario}` |
| `PUT /api/v1/auth/senha` | autenticado, inclusive com senha pendente | 204 |
| `PUT /api/v1/auth/primeiro-acesso` | autenticado, **só conta pendente** | 204 |
| `PUT /api/v1/usuarios/{id}/senha` | só admin (própria organização) | 200 `{usuario, senha_temporaria}` |

Objeto `usuario` (login e `/auth/me`; a redefinição administrativa acrescenta `ativo` e `criado_em`):

```json
{"usuario": {"id": 2, "name": "Admin", "email": "admin@renvia.invalid", "papel": "admin",
             "precisa_trocar_senha": false,
             "organizacao": {"id": 1, "nome": "FHO — Fundação Hermínio Ometto"}}}
```

`papel` ∈ `superadmin`, `admin`, `operador`. `organizacao` é `null` para o superadmin, mas isso **não** significa "vê tudo": o frontend escolhe o shell pelo **papel**, nunca por `organizacao` nula (§2.5).

### 2.1 Login

Corpo: `{"email": "...", "password": "..."}`.

- Falha: **401 `credenciais_invalidas`**, resposta **idêntica** para e-mail inexistente, senha errada, usuário desativado e organização desativada (não revela a causa).
- Mais de 5 tentativas por minuto (e-mail + IP): **429 `limite_excedido`** com `Retry-After`.
- Origem fora de `SANCTUM_STATEFUL_DOMAINS` (sem sessão): 403 `acesso_negado` (§1).
- Usuário inativo, ou admin/operador de organização inativa: não faz login, e perde a sessão na requisição seguinte (401 `nao_autenticado`).

### 2.2 `PUT /auth/senha` (troca voluntária)

```json
{"senha_atual": "...", "password": "nova-senha", "password_confirmation": "nova-senha"}
```

- Senha nova: mínimo 8 caracteres, confirmada e **diferente da atual**; `senha_atual` errada: 422 em `senha_atual`. `papel` e `organizacao_id` são `prohibited` (422).
- Grava `senha_definida_em = agora`; trocas posteriores nunca voltam a exigir troca. A sessão atual continua; as **outras** sessões do usuário são encerradas.
- Disponível com senha pendente, por compatibilidade (a "atual" é a temporária e a operação conclui o primeiro acesso), mas o caminho do primeiro acesso é o §2.3.

### 2.3 `PUT /auth/primeiro-acesso`

O titular de uma conta **pendente** define a senha pessoal **sem redigitar a temporária**: ela já foi conferida no login, que criou a sessão.

```json
{"password": "nova-senha", "password_confirmation": "nova-senha"}
```

- Grava `senha_definida_em = agora` e libera o acesso normal na **mesma** sessão; a temporária deixa de valer; as outras sessões da conta caem.
- **A conta é a da sessão** (`$request->user()`): `id`, e-mail e afins no corpo são ignorados; `senha_atual`, `papel`, `organizacao_id` e `senha_definida_em` são `prohibited` (422).
- Sessão ausente: 401; sem `X-XSRF-TOKEN`: 419.
- Conta **já configurada**: **409 `primeiro_acesso_concluido`**, conferido de novo no banco com a linha travada e **antes** de validar o corpo; nada é alterado. A rota nunca é segunda via de troca de senha (isso é o §2.2).
- Senha nova: 8+ caracteres, confirmada e **diferente da temporária** (422 em `password`).
- Quem faz logout sem concluir entra de novo com a **mesma** temporária.

### 2.4 `PUT /usuarios/{id}/senha` (redefinição administrativa)

Não há recuperação por e-mail. **O admin não escolhe a senha**: o corpo é **vazio** (`password`, `password_confirmation`, `papel`, `organizacao_id`, `senha_definida_em` → 422). O servidor gera a temporária, devolve a conta ao primeiro acesso (`senha_definida_em = NULL`) e a mostra **uma única vez**.

**200**, `Cache-Control: no-store, private`:

```json
{"usuario": {"id": 7, "name": "...", "email": "...", "papel": "operador", "precisa_trocar_senha": true,
             "organizacao": {"id": 1, "nome": "..."}, "ativo": true, "criado_em": "..."},
 "senha_temporaria": "Kq7m-Xa4P-ru9T-Bz2W"}
```

| Quem chama | Pode redefinir a senha de |
|---|---|
| admin | admins e operadores da **própria** organização, exceto ele mesmo (para a própria senha: §2.2) |
| superadmin | **ninguém** (403 `acesso_negado`) |
| operador | ninguém (403) |

Alvo de outra organização ou inexistente: **404 `recurso_nao_encontrado`** (mesma resposta). As sessões abertas do alvo caem na próxima requisição (401). A mesma regra de senha temporária vale para criar usuário e para o administrador inicial (`contrato-administracao.md`).

### 2.5 Primeiro acesso e senha temporária

Conta criada por **outra pessoa** (admin cria admin/operador; superadmin designa o administrador inicial) ou com senha redefinida tem `usuarios.senha_definida_em = NULL`. Enquanto isso:

- login funciona e devolve `precisa_trocar_senha: true`;
- só respondem `GET /auth/me`, `PUT /auth/primeiro-acesso`, `PUT /auth/senha` e `POST /auth/logout`;
- **toda** outra rota de usuário dá **403 `senha_pendente`** (middleware `senha.definida`, no backend; não depende do React). Não é falta de permissão: o frontend leva à tela "Crie sua senha pessoal".

A temporária é gerada pelo Laravel (CSPRNG, 16 símbolos sem caracteres ambíguos, 4 grupos de 4); só o **hash** é gravado, e o texto claro sai **apenas** na resposta da operação que a gerou (`no-store`), nunca em log, cache nem arquivo. **Limitação aceita (escopo acadêmico):** quem cadastra conhece a temporária até a primeira troca. Esse conhecimento é limitado pela troca obrigatória no primeiro acesso.

### 2.6 Superadmin institucional

O superadmin administra **só o cadastro institucional** (organizações e administrador inicial; `contrato-administracao.md` §8). Em **toda** rota operacional (lixeiras, leituras, alertas, coletas, dispositivos, instalações, simulação) e de usuários (`/usuarios`, inclusive redefinição de senha) recebe **403 `acesso_negado`**, antes de qualquer busca: igual para id existente, inexistente ou de qualquer organização, nunca lista vazia. Vale também para chamadas diretas à API.

---

## 3. Ordem das camadas nas rotas de usuário

`auth:sanctum` (401) → `usuario.ativo` (usuário e organização ativos; senão encerra a sessão, 401) → `senha.definida` (403 `senha_pendente`) → `papel.organizacional` (superadmin: 403) → Form Request (papel 403, validação 422) → scope de organização (404) → Policy (403) → regra de negócio (409). Rotas de dispositivo **não** passam por `senha.definida` nem `papel.organizacional`.

## 4. Erros

Além dos erros gerais (404 de rota, 405, 413, 415, 429, 500, 503; `contrato-telemetria.md` §4):

| HTTP | `erro.codigo` | Quando | O frontend deve |
|---|---|---|---|
| 401 | `nao_autenticado` | Sem sessão, sessão expirada ou encerrada (logout, senha alterada, usuário/organização desativados) | Ir para o login |
| 401 | `credenciais_invalidas` | Login recusado (§2.1) | "E-mail ou senha inválidos" |
| 403 | `acesso_negado` | Papel não permite a ação (inclui superadmin em rota operacional/de usuários); login de origem não autorizada | Mostrar a mensagem; não repetir |
| 403 | `senha_pendente` | A senha ainda é a temporária | Levar ao primeiro acesso |
| 404 | `recurso_nao_encontrado` | Não existe **ou** é de outra organização | Tratar como inexistente |
| 409 | `primeiro_acesso_concluido` | `PUT /auth/primeiro-acesso` em conta já configurada | Reler `/auth/me` e ir à tela do papel |
| 419 | `csrf_invalido` | Falta `X-XSRF-TOKEN` ou expirou | Chamar `/sanctum/csrf-cookie` e repetir **uma** vez |
| 422 | `validacao_falhou` | Corpo inválido; `detalhes` por campo | Mostrar nos campos |
| 429 | `limite_excedido` | Login demais (`Retry-After`) | Esperar |

Consultas e administração: `contrato-consultas.md` e `contrato-administracao.md`.
