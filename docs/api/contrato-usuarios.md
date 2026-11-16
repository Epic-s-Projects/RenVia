# RenVia — Contrato da API de usuários (v1)

Contrato das rotas usadas pelo **frontend React** (Etapa 18). O contrato dos **dispositivos** (ESP32 e simulador) está em `contrato-telemetria.md`, que este documento chama de **contrato de telemetria**. Os dois fluxos de autenticação são separados (`CLAUDE.md` §9): a credencial de um não vale no outro.

O **formato único de erro** é o do contrato de telemetria §4.1 e vale para toda a API:

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

O frontend decide pelo status HTTP e por `erro.codigo`. A `mensagem` é para humanos e pode mudar.

---

## 1. Como a autenticação funciona

Sanctum em **modo SPA**: sessão por **cookie**, não por token. Não existe token de usuário, e não há nada para guardar em `localStorage`.

1. `GET /sanctum/csrf-cookie`: o servidor grava o cookie `XSRF-TOKEN`. Faça isso uma vez antes do login, e de novo depois de um logout ou de um 419.
2. `POST /api/v1/auth/login`: em caso de sucesso, o servidor grava o cookie de sessão `renvia-session` (`HttpOnly`, o JavaScript não o lê).
3. Nas requisições seguintes o navegador envia os cookies sozinho. Toda requisição que **altera** algo (POST, PUT, PATCH, DELETE) precisa do cabeçalho `X-XSRF-TOKEN` com o valor do cookie `XSRF-TOKEN`.

Com **axios**, basta configurar uma vez:

```js
axios.defaults.withCredentials = true;   // envia e recebe cookies em outra origem
axios.defaults.withXSRFToken = true;     // copia o cookie XSRF-TOKEN para o cabeçalho X-XSRF-TOKEN
```

Com **fetch**, use `credentials: 'include'` e copie à mão o cookie `XSRF-TOKEN` (decodificado com `decodeURIComponent`) para o cabeçalho `X-XSRF-TOKEN`.

Toda requisição deve mandar `Accept: application/json`.

### 1.1 ⚠ localhost × 127.0.0.1

Para o cookie (`SameSite=Lax`), `localhost` e `127.0.0.1` são **sites diferentes**. **O React e a API precisam usar o mesmo nome de host.** O `php artisan serve` mostra `http://127.0.0.1:8000`, e o Vite abre em `http://localhost:5173`. Se a página estiver em um e chamar a API no outro, o navegador não grava o cookie. Use `http://localhost:8000` como URL da API.

| Sintoma | Causa provável |
|---|---|
| Login → **403 `acesso_negado`**, mensagem citando localhost × 127.0.0.1 | O React está numa origem fora de `SANCTUM_STATEFUL_DOMAINS` (ex.: `127.0.0.1:5173`) |
| Login → **419 `csrf_invalido`**, mesmo depois do `/sanctum/csrf-cookie` | A página e a API estão em hosts diferentes: o cookie `XSRF-TOKEN` não foi gravado |
| Login → 200, e o `/auth/me` seguinte → **401** | Mesma causa, ou `withCredentials` faltando |

Configuração do backend (`.env`): `FRONTEND_URL=http://localhost:5173` (CORS) e `SANCTUM_STATEFUL_DOMAINS=localhost:5173` (origens que recebem sessão). A porta 5173 é o padrão do Vite, ainda sem decisão registrada.

**Verificação do fluxo de cookie e CSRF:** `bash backend/scripts/fumaca/fumaca_sanctum.sh`. O PHPUnit desliga o CSRF, então só este script (servidor real + curl, 11 verificações, só em `renvia_test`, apaga o que cria) prova esse fluxo. Rode depois de mexer em sessão, CORS, CSRF, `SANCTUM_STATEFUL_DOMAINS`/`FRONTEND_URL` ou no grupo de rotas de usuário. Detalhes no cabeçalho do script.

---

## 2. Endpoints

### 2.1 `POST /api/v1/auth/login`

Público. Limite: 5 requisições por minuto por e-mail + IP.

```json
{"email": "admin@renvia.invalid", "password": "..."}
```

**200:**

```json
{"usuario": {"id": 2, "name": "Admin", "email": "admin@renvia.invalid", "papel": "admin",
             "precisa_trocar_senha": false,
             "organizacao": {"id": 1, "nome": "FHO — Fundação Hermínio Ometto"}}}
```

`papel` ∈ `superadmin`, `admin`, `operador`. Para o superadmin, `organizacao` é `null`: ele não pertence a uma organização. **Desde a Etapa 24 isso não significa "vê todas"**: o superadmin é administrador **institucional** e recebe 403 em toda rota operacional e de usuários (§2.7). O frontend escolhe o shell pelo **papel**, nunca por `organizacao` ser `null`.

`precisa_trocar_senha` (Etapa 24): `true` enquanto a senha atual for a **temporária**, gerada por outra pessoa (cadastro ou redefinição administrativa). O login funciona normalmente; o resto da API fica bloqueado até a troca (§2.6).

Falha de credencial: **401 `credenciais_invalidas`**, com a **mesma** resposta para e-mail inexistente, senha errada, usuário desativado e organização desativada (o servidor não revela qual foi a causa).

### 2.2 `POST /api/v1/auth/logout`

Autenticado. Sem corpo. **204.** Encerra a sessão e troca o token CSRF: peça um `/sanctum/csrf-cookie` novo antes do próximo login.

### 2.3 `GET /api/v1/auth/me`

Autenticado. **200**, com o mesmo corpo do login. É como o React descobre, ao abrir, se ainda há sessão (200) ou não (401), e se precisa levar o usuário à tela de primeiro acesso (`precisa_trocar_senha`), sem provocar uma requisição proibida. Disponível também com a senha pendente.

### 2.4 `PUT /api/v1/auth/senha`

Autenticado. O usuário troca a **própria** senha, informando a **atual**: é a **troca voluntária**. Disponível também com a senha pendente; nesse caso (compatibilidade, Etapa 24) a "senha atual" é a temporária e a operação conclui o primeiro acesso, mas o caminho do primeiro acesso é o §2.4b.

```json
{"senha_atual": "...", "password": "nova-senha", "password_confirmation": "nova-senha"}
```

**204.** A senha nova tem no mínimo 8 caracteres e deve ser diferente da atual (senha atual errada: 422 em `senha_atual`). Grava `usuarios.senha_definida_em = agora`; uma troca voluntária posterior atualiza o instante e **nunca** volta a exigir troca. A sessão atual continua; as **outras** sessões do usuário são encerradas (AuthenticateSession, provado em teste com cookie real).

### 2.4b `PUT /api/v1/auth/primeiro-acesso` (Etapa 27)

Autenticado (sessão + CSRF). O titular de uma conta **pendente** (§2.6) define a senha pessoal **sem digitar de novo a temporária**: ela já foi conferida no login (§2.1), que é o que criou a sessão. Disponível com a senha pendente.

```json
{"password": "nova-senha", "password_confirmation": "nova-senha"}
```

**204.** Grava `usuarios.senha_definida_em = agora` e libera o acesso normal na **mesma** sessão; a senha temporária deixa de valer; as **outras** sessões da conta são encerradas.

Garantias do servidor (nada disso depende do React):

- **a conta é a da sessão**: o corpo não identifica ninguém. `id`, `email` e afins são ignorados; `senha_atual`, `papel`, `organizacao_id` e `senha_definida_em` são **proibidos** (422);
- sem sessão: **401 `nao_autenticado`**; sem `X-XSRF-TOKEN`: **419**; conta ou organização desativada: 401 (perde a sessão);
- só atende conta com `senha_definida_em = NULL`, conferido de novo no banco com a linha travada. Conta **já configurada**: **409 `primeiro_acesso_concluido`**, antes de validar o corpo, sem alterar nada. Esta rota **nunca** troca a senha de conta configurada: isso é o §2.4;
- a nova senha tem no mínimo 8 caracteres, confirmação igual e **diferente da temporária** (422 em `password`);
- quem sai (logout) sem concluir pode entrar de novo com a **mesma** temporária.

### 2.5 `PUT /api/v1/usuarios/{id}/senha`

Autenticado. **Redefinição administrativa**: não há recuperação de senha por e-mail. **Etapa 24: o admin NÃO escolhe a senha.** O corpo é **vazio**; o servidor gera uma senha temporária forte, substitui o hash, devolve a conta ao primeiro acesso (`senha_definida_em = NULL`) e a mostra **uma única vez**:

**200** (`Cache-Control: no-store`):

```json
{"usuario": {"id": 7, "name": "...", "email": "...", "papel": "operador", "precisa_trocar_senha": true,
             "organizacao": {"id": 1, "nome": "..."}, "ativo": true, "criado_em": "..."},
 "senha_temporaria": "Kq7m-Xa4P-ru9T-Bz2W"}
```

As sessões abertas do usuário-alvo são encerradas na próxima requisição delas (401). No próximo login, com a temporária, ele cai no primeiro acesso (§2.6).

| Quem chama | Pode redefinir a senha de |
|---|---|
| admin | admins e operadores da **própria** organização, exceto a si mesmo |
| superadmin | **ninguém** (403, Etapa 24; antes: admins e operadores de qualquer organização) |
| operador | ninguém (403) |

Usuário de outra organização, ou inexistente: **404 `recurso_nao_encontrado`**, a mesma resposta nos dois casos. Para trocar a própria senha, use o §2.4.

`password`, `password_confirmation`, `papel`, `organizacao_id` e `senha_definida_em` são **proibidos** neste corpo (422, nada é alterado). No §2.4 também `papel` e `organizacao_id`.

### 2.6 Primeiro acesso (Etapa 24)

Toda conta criada por **outra pessoa** (admin criando admin ou operador, superadmin designando o administrador inicial) e toda redefinição administrativa deixam `usuarios.senha_definida_em = NULL`. Enquanto estiver assim:

- o login funciona e devolve `precisa_trocar_senha: true`;
- só respondem `GET /auth/me`, `PUT /auth/primeiro-acesso`, `PUT /auth/senha` e `POST /auth/logout`;
- **toda** outra rota de usuário responde **403 `senha_pendente`** (middleware `senha.definida`, no backend; não depende do React);
- ao concluir o §2.4b (só nova senha e confirmação; a temporária foi dada UMA vez, no login), o acesso normal é liberado na **mesma** sessão.

A senha temporária é gerada pelo Laravel (CSPRNG, 16 símbolos sem caracteres ambíguos, em 4 grupos), só o hash é gravado, e o texto claro sai **apenas** na resposta da operação que a gerou. Contas anteriores à Etapa 24 e as dos seeders de demonstração já têm a senha definida.

**Limitação conscientemente aceita (escopo acadêmico):** quem recebe a senha temporária ao cadastrar pode conhecê-la até o destinatário fazer a primeira troca. Uma evolução futura pode usar um convite enviado a um canal verificado do destinatário.

### 2.7 Superadmin (Etapa 24)

O superadmin administra **só o cadastro institucional**: organizações e o administrador inicial de cada uma (`contrato-administracao.md` §3). Em **toda** rota operacional (lixeiras, leituras, alertas, coletas, dispositivos, instalações) e de usuários (`/usuarios`, inclusive a redefinição de senha), ele recebe **403 `acesso_negado`**, antes de qualquer busca: a resposta é a mesma para id existente, inexistente ou de qualquer organização, e nunca uma lista vazia. Isso vale também fora do React (chamada direta à API).

---

## 3. Erros

Além dos erros gerais do contrato de telemetria §4.2 (404 de rota, 405, 413, 415, 429, 500, 503):

| HTTP | `erro.codigo` | Quando | O frontend deve… |
|---|---|---|---|
| 401 | `nao_autenticado` | Sem sessão, sessão expirada, ou sessão encerrada (logout, senha alterada, usuário ou organização desativados) | Ir para a tela de login |
| 401 | `credenciais_invalidas` | Login recusado (§2.1) | Mostrar "e-mail ou senha inválidos" |
| 403 | `acesso_negado` | O papel do usuário não permite a ação (inclui o superadmin em rota operacional ou de usuários, §2.7); ou login vindo de origem não autorizada (§1.1) | Mostrar a mensagem; não repetir |
| 403 | `senha_pendente` | A senha ainda é a temporária (§2.6) | Levar à tela "Crie sua senha pessoal"; não é falta de permissão |
| 409 | `primeiro_acesso_concluido` | `PUT /auth/primeiro-acesso` numa conta que já tem senha pessoal (§2.4b) | Reler `/auth/me` e seguir para a tela do papel |
| 404 | `recurso_nao_encontrado` | O registro não existe **ou** é de outra organização | Tratar como inexistente |
| 419 | `csrf_invalido` | Falta o `X-XSRF-TOKEN`, ou o token expirou | Chamar `/sanctum/csrf-cookie` e repetir a requisição uma vez |
| 422 | `validacao_falhou` | Corpo inválido; `detalhes` traz as mensagens por campo | Mostrar os erros nos campos |
| 429 | `limite_excedido` | Tentativas de login demais (cabeçalho `Retry-After`) | Esperar `Retry-After` segundos |

---

## 4. Fora deste contrato (etapas futuras)

As consultas de lixeiras, leituras e alertas estão em `contrato-consultas.md` (Etapa 19). Criar, editar, desativar e listar usuários, organizações, lixeiras, dispositivos e instalações estão em `contrato-administracao.md` (Etapa 20). Todo endpoint novo de usuário segue as regras deste documento: sessão + `usuario.ativo`, isolamento por organização com 404 para outra organização, e o formato único de erro.
