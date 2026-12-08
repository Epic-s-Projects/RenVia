# RenVia — Arquitetura do backend (Laravel)

Guia de estudo: como o Laravel implementa cada funcionalidade e onde está o código.
Os formatos exatos de requisição e resposta estão nos contratos em `docs/api/`. O banco está em `docs/arquitetura-banco-de-dados.md` e as telas em `docs/arquitetura-frontend.md`.

Os caminhos começam na raiz do repositório (`backend/...`). Na primeira vez que um tópico cita um arquivo, o caminho vem completo; depois, só o nome da classe e do método.

Os termos técnicos (Controller, Policy, transação, histerese…) são explicados no glossário, no fim.

---

## 1. Visão geral

O backend é uma **API REST em Laravel**. Ele não desenha telas: só recebe pedidos, aplica as regras, lê ou grava no PostgreSQL e devolve JSON.

Duas "portas de entrada", com autenticação diferente:

```
Dispositivo (ESP32)  ──HTTP/JSON + token──►  Laravel  ──►  PostgreSQL
Navegador (React)    ──HTTP/JSON + cookie──►  Laravel  ──►  PostgreSQL
```

- **Dispositivos** enviam medições (`POST /api/v1/telemetria`) com um token próprio.
- **Usuários** (React) fazem login, consultam lixeiras e alertas, registram coletas e administram cadastros, com sessão por cookie.

As duas portas estão em `backend/routes/api.php`: o grupo com `dispositivo` (token) e o grupo com `EnsureFrontendRequestsAreStateful` (sessão do Sanctum).

O Laravel decide tudo o que é regra: calcula a ocupação, abre alertas, decide quem pode ver o quê. O React só mostra.

**Estado real do projeto (importante para a apresentação)**

| Item | Situação |
|---|---|
| API de telemetria, alertas, coletas, administração, simulador manual | Implementado e testado |
| Dados do dashboard | **Telemetria real:** o ESP32-001 (dispositivo `real`, firmware 0.2.0) está instalado na REN-001 e envia leituras (distância, RSSI e temperatura) por HTTP/JSON. Em 30/11/2026 o ciclo físico foi comprovado no banco (vazio 0 %, papel 17 %, vazio 0 %). O resto do histórico (REN-002 em diante e a maior parte das leituras) é **simulado**, identificado como SIMULADO pelo `dispositivos.tipo` |
| Firmware do ESP32 (`firmware/`) | Mede com o HC-SR04 e o DS18B20, **envia telemetria HTTP/JSON** com token próprio, mostra a ocupação na OLED e o estado nos LEDs (os dois devolvidos pelo Laravel) e lê cartões RFID, com envio do evento `rfid_lido` ligado no código atual. Detalhes em `docs/arquitetura-firmware.md` |
| Previsão de enchimento, Machine Learning, rota otimizada | Não existem |

---

## 2. Organização do código

Tudo fica em `backend/`. O caminho de um pedido é sempre o mesmo:

```
routes/api.php → Middleware → Controller (+ Form Request) → Service → Model → PostgreSQL
                                         └─► Policy (pode?)        └─► Resposta JSON (mapper)
```

| Peça | Para que serve | Onde |
|---|---|---|
| **Routes** | Liga cada URL a um Controller e aos Middleware | `backend/routes/api.php` |
| **Middleware** | Filtros antes do Controller: autenticação, sessão ativa, papel. Os apelidos (`dispositivo`, `usuario.ativo`, `senha.definida`…) são registrados em `backend/bootstrap/app.php` | `backend/app/Http/Middleware/` |
| **Form Request** | Valida o corpo do pedido (422 se inválido) | `backend/app/Http/Requests/Api/V1/` |
| **Controller** | Recebe, chama quem resolve e devolve a resposta. Fino | `backend/app/Http/Controllers/Api/V1/` (administração em `Admin/`, login em `Auth/`) |
| **Service** | A regra de negócio de verdade | `backend/app/Services/` |
| **Model** | Representa uma tabela (Eloquent) e guarda pequenas regras | `backend/app/Models/` |
| **Policy** | Responde "este usuário pode fazer isto neste registro?" | `backend/app/Policies/` |
| **Mappers de resposta** | Montam o JSON campo a campo (nunca `toArray()`) | `backend/app/Http/Respostas/` |
| **Limites de requisição** | `throttle:login`, `throttle:dispositivo`, `throttle:simulacao` | `backend/app/Providers/AppServiceProvider.php` |

**Exemplo real — criar uma lixeira (`POST /api/v1/lixeiras`):**

1. Em `backend/routes/api.php`, a rota `Route::post('/lixeiras', [Admin\LixeiraController::class, 'criar'])` recebe o pedido.
2. Os Middleware do grupo rodam antes: `auth:sanctum`, `usuario.ativo` (`backend/app/Http/Middleware/GarantirAcessoAtivo.php`), `senha.definida` (`ExigirSenhaDefinida.php`) e `papel.organizacional` (`ExigirPapelOrganizacional.php`).
3. Em `backend/app/Http/Requests/Api/V1/Admin/CriarLixeiraRequest.php`, o Form Request valida os campos (422 se algo estiver errado).
4. Em `backend/app/Http/Controllers/Api/V1/Admin/LixeiraController.php`, `criar()` chama `Gate::authorize('create', Lixeira::class)`. Quem decide é `LixeiraPolicy::create`, em `backend/app/Policies/LixeiraPolicy.php` (só admin).
5. A organização vem do usuário logado, por `CadastroRequest::organizacaoId()` (`backend/app/Http/Requests/Api/V1/Admin/CadastroRequest.php`), nunca do corpo.
6. `backend/app/Models/Lixeira.php` é salvo no PostgreSQL e a resposta sai por `LixeiraJson::detalhe()` (`backend/app/Http/Respostas/LixeiraJson.php`).

A lógica compartilhada fica nos Services (ex.: `backend/app/Services/ConsultaLixeiras.php`). Controllers não repetem regra.

---

## 3. Funcionalidades na prática

### 3.1 Login e autenticação

**O que faz?** Identifica o usuário por e-mail e senha e mantém a sessão por cookie.

**Como funciona?**
1. O React pede `GET /sanctum/csrf-cookie`, uma rota do próprio pacote Sanctum (cookie de proteção contra CSRF). A configuração fica em `backend/config/sanctum.php`.
2. `POST /api/v1/auth/login` chega por `backend/routes/api.php` (com `throttle:login`) em `backend/app/Http/Controllers/Api/V1/Auth/LoginController.php`, validado por `backend/app/Http/Requests/Api/V1/Auth/LoginRequest.php`. No controller, `attemptWhen` confere a senha **e** `Usuario::temAcessoAtivo()` (`backend/app/Models/Usuario.php`): usuário e organização precisam estar ativos.
3. Qualquer falha dá a **mesma** resposta (401 `credenciais_invalidas`, montada por `ErroApi::credenciaisInvalidas()` em `backend/app/Http/Respostas/ErroApi.php`), para não revelar se o e-mail existe.
4. Login certo → `session()->regenerate()` (evita fixação de sessão) e o Laravel envia o cookie de sessão (`HttpOnly`).
5. Nas próximas chamadas o cookie identifica o usuário. `GET /auth/me` (`backend/app/Http/Controllers/Api/V1/Auth/UsuarioAtualController.php`) devolve papel e organização por `UsuarioJson::de()` (`backend/app/Http/Respostas/UsuarioJson.php`), com `precisa_trocar_senha`.
6. Limite: 5 tentativas por minuto por e-mail + IP, definido em `backend/app/Providers/AppServiceProvider.php` (`RateLimiter::for('login')`).
7. A cada pedido seguinte, `GarantirAcessoAtivo` (`backend/app/Http/Middleware/GarantirAcessoAtivo.php`) confere de novo se usuário e organização continuam ativos e derruba a sessão de quem foi desativado.

**Onde mais?** `backend/app/Http/Controllers/Api/V1/Auth/LogoutController.php`, `backend/config/cors.php`.

**Como demonstrar?** Entrar no sistema; depois desativar o usuário (como admin) e ver que a sessão dele cai na próxima ação.

**Como explicar?** "Usamos o Sanctum em modo SPA: a sessão fica num cookie HttpOnly, que o JavaScript não consegue ler. O token Bearer é só para dispositivos."

> O usuário **não** usa token. O dispositivo **não** usa sessão. Os dois fluxos são separados de propósito.

#### O que é o Sanctum?

O **Laravel Sanctum** é um pacote oficial do Laravel (`laravel/sanctum`) para autenticar usuários em APIs. Ele oferece dois modos de funcionamento:

- **Modo SPA (o que usamos):** o usuário faz login e o servidor guarda uma **sessão**. O navegador recebe um **cookie** que o identifica nas próximas chamadas. O Sanctum acrescenta a proteção contra CSRF e liga a sessão só ao domínio do nosso frontend.
- **Modo token de API:** o servidor gera um token que o cliente envia em cada chamada (`Authorization: Bearer ...`). Esse modo exige a tabela `personal_access_tokens`, que o RenVia **não** tem.

Na prática, no nosso projeto o Sanctum faz três coisas:
1. entrega a rota `GET /sanctum/csrf-cookie` (o React a chama antes do login);
2. liga a sessão e o CSRF às rotas de usuário: em `backend/routes/api.php`, o grupo das rotas de usuário usa `EnsureFrontendRequestsAreStateful`;
3. fornece o `auth:sanctum`, que barra quem não está logado (401).

**Analogia:** a sessão é como a pulseira de um evento. Você prova quem é na entrada (login), recebe a pulseira (cookie) e, daí em diante, só mostra a pulseira. Se a organização cancelar a sua entrada, a pulseira deixa de valer na hora.

#### Por que Sanctum (modo SPA) e não outra forma de autenticação?

**Resposta curta:** o dashboard é uma SPA de primeira parte (nosso React falando com a nossa API, na mesma origem). Para esse caso, o Sanctum em modo SPA é o caminho que o próprio Laravel recomenda: sessão por cookie `HttpOnly`, sem guardar token no navegador e sem tabela extra.

**Os motivos, ligados ao que existe no código:**

1. **Nada de segredo ao alcance do JavaScript.** O cookie de sessão é `HttpOnly`: um script malicioso (XSS) não consegue lê-lo. O frontend não guarda nada em `localStorage` ou `sessionStorage` (decisão de `frontend/src/api/cliente.ts`: só o cookie identifica o usuário).
2. **Encerrar acesso na hora.** Como a sessão é do servidor, derrubar alguém é imediato: `GarantirAcessoAtivo` confere usuário e organização ativos **a cada requisição**, e trocar a senha encerra as outras sessões da conta (`AuthenticateSession`). Um token que já foi entregue ao navegador continua válido até expirar, a menos que se construa uma lista de revogação.
3. **Sem décima tabela.** O banco do RenVia tem exatamente 9 tabelas, modeladas nos scripts SQL. O modo SPA do Sanctum não usa `personal_access_tokens` (nunca foi criada; `backend/tests/Feature/ArquiteturaRotasTest.php` confere).
4. **CSRF resolvido.** Cookie de sessão exige proteção contra CSRF, e o Sanctum já traz o mecanismo (`/sanctum/csrf-cookie` + cabeçalho `X-XSRF-TOKEN`), que o `cliente.ts` aplica sozinho em todo POST, PUT e PATCH.
5. **Mesma origem, sem CORS.** O Vite faz proxy de `/api` para o Laravel, então o navegador só fala com um host.

**Comparação com as alternativas (se perguntarem):**

| Alternativa | Por que não serve melhor aqui |
|---|---|
| **Token Bearer / JWT guardado no navegador** | Precisa ficar em `localStorage` (legível por XSS) ou em cookie de qualquer forma. Revogação imediata exige lista de bloqueio. O Laravel desaconselha token de API para a SPA de primeira parte. JWT ainda exigiria biblioteca de terceiros. |
| **Passport (OAuth 2)** | Feito para dar acesso a aplicações **de terceiros** em nome do usuário. Traria várias tabelas `oauth_*` e fluxo de autorização que o RenVia não precisa: só existe um cliente, o nosso React. |
| **Sessão pura do Laravel, sem Sanctum** | Funcionaria, e na prática o modo SPA do Sanctum é a sessão do Laravel mais a rota `csrf-cookie` e o middleware que liga sessão e CSRF só para o domínio do frontend. Usamos o Sanctum porque entrega isso pronto e documentado. |
| **Login por serviço externo (Google, Microsoft etc.)** | Não há cadastro público: quem cria as contas é o administrador da organização (regra de negócio). Dependeria de terceiros e de internet para entrar no sistema. |

**E o ESP32? Ele não usa Sanctum.** Microcontrolador não mantém sessão nem faz fluxo de CSRF. Por isso o dispositivo tem **autenticação própria**: token `Bearer <id>.<segredo>`, guardado no banco **só como hash** (`token_hash`, bcrypt) e conferido pelo middleware `AutenticarDispositivo` (`backend/app/Http/Middleware/AutenticarDispositivo.php`). A busca de token Bearer do Sanctum foi **desligada de propósito** (`Sanctum::getAccessTokenFromRequestUsing(fn () => null)` em `backend/app/Providers/AppServiceProvider.php`), para o token do ESP32 não ser tratado como token de usuário.

**Custos assumidos (para responder com honestidade):**
- Sessão exige cuidado com o endereço: React e API precisam usar o **mesmo nome de host** (`localhost` e `127.0.0.1` são sites diferentes para o cookie `SameSite=Lax`). Por isso o proxy do Vite e a porta fixa 5173.
- A API de usuário é *stateful* (sessão em arquivo). Se um dia houver aplicativo móvel ou integração de terceiros, essa parte pediria tokens: está fora do escopo do MVP.
- A senha temporária de um usuário novo é conhecida por quem o cadastrou até o primeiro acesso (limitação registrada no `CLAUDE.md` §8).

**Como explicar?** "Usamos o Sanctum em modo SPA porque nosso dashboard é uma aplicação de primeira parte: a sessão fica num cookie que o JavaScript não lê, podemos derrubar um usuário na hora e não precisamos de token no navegador nem de tabela extra. O ESP32 não usa sessão, tem token próprio com hash no banco."

> Referências: `CLAUDE.md` §9 e §9.1, `docs/api/contrato-usuarios.md`.

### 3.2 Permissões

São três camadas, cada uma suficiente para barrar:

| Camada | O que faz | Onde |
|---|---|---|
| Middleware | Bloqueia por papel antes de tudo | `backend/app/Http/Middleware/ExigirPapelOrganizacional.php` (superadmin → 403) e `ExigirSenhaDefinida.php` (primeiro acesso pendente → 403) |
| Scope de organização | A consulta só devolve registros da organização do usuário | `scopeVisivelPara` em `backend/app/Models/Concerns/IsoladoPorOrganizacao.php` (usado por `Lixeira`, `Dispositivo` e `Usuario`) e em `IsoladoPorLixeira.php` (usado por `Alerta` e `Instalacao`; `Leitura` tem o seu em `backend/app/Models/Leitura.php`) |
| Policy | Confere o papel no registro | `backend/app/Policies/` (`LixeiraPolicy`, `DispositivoPolicy`, `InstalacaoPolicy`, `AlertaPolicy`, `UsuarioPolicy`, `OrganizacaoPolicy`) |

**Exemplo real — um operador tenta listar dispositivos (`GET /api/v1/dispositivos`):**
1. Em `backend/routes/api.php`, a rota aponta para `Admin\DispositivoController::listar`. O operador passa pelos Middleware (ele tem papel organizacional).
2. Em `backend/app/Http/Controllers/Api/V1/Admin/DispositivoController.php`, `listar()` começa com `Gate::authorize('viewAny', Dispositivo::class)`.
3. Em `backend/app/Policies/DispositivoPolicy.php`, `viewAny()` devolve `$usuario->ehAdmin()`. Para o operador é falso → **403**.
4. Só para o admin a consulta continua, e então `Dispositivo::visivelPara($request->user())` limita à organização dele.

**O que cada papel pode:**

| | superadmin | admin | operador |
|---|---|---|---|
| Organizações e administrador inicial | sim | não (403) | não (403) |
| Ver lixeiras, leituras, alertas | **não** (403) | sim | sim |
| Reconhecer alerta, registrar coleta | não | sim | sim |
| Criar/editar lixeiras, instalações | não | sim | não (403) |
| **Dispositivos** (listar, ver, criar, token) | não | sim | **não (403)** |
| Usuários da organização | não | sim | não (403) |
| Simulador manual | não | sim | não (403) |

- O **superadmin é institucional**: cadastra organizações e o administrador inicial, mas não vê nenhum dado operacional.
- Outra organização responde **404**, igual a "não existe" (`Lixeira::visivelPara($usuario)->findOrFail($id)`). O usuário não descobre que o id existe.
- **Dispositivos só para admin:** `DispositivoPolicy::viewAny/view/create/update` exigem `ehAdmin()`. O operador continua vendo os dados do dispositivo **instalado** dentro da lixeira (consultas de lixeiras), mas não a administração.
- Ordem das checagens: papel (403) → validação (422) → scope (404) → Policy (403) → regra de negócio (409).
- `backend/tests/Feature/ArquiteturaRotasTest.php` falha se alguma rota nova ficar sem as proteções.

**Como explicar?** "O React esconde o que o usuário não pode usar, mas quem realmente nega é o Laravel. Mesmo chamando a URL na mão, o operador recebe 403 em dispositivos."

### 3.3 Cadastro de lixeiras

**O que faz?** O admin cadastra a lixeira com código, descrição, geometria (altura útil, zona morta), volume, limiares e intervalo de envio.

**Como funciona?**
1. `POST /api/v1/lixeiras` chega por `backend/routes/api.php` em `Admin\LixeiraController::criar` (`backend/app/Http/Controllers/Api/V1/Admin/LixeiraController.php`).
2. `backend/app/Http/Requests/Api/V1/Admin/CriarLixeiraRequest.php` valida o corpo. Só o admin passa (a checagem de papel está em `CadastroRequest`, a classe-base).
3. `criar()` completa os campos omitidos com `Lixeira::PADROES` (limiares 70/90, histerese 5, intervalo 900 s, em `backend/app/Models/Lixeira.php`) e confere as regras cruzadas com `Lixeira::errosDeConfiguracao()`. O código é único **dentro da organização** (a violação do índice vira erro de validação em `salvar()`).
4. O Model `Lixeira` grava em `lixeiras` e a resposta sai por `LixeiraJson::detalhe()` (`backend/app/Http/Respostas/LixeiraJson.php`).

**Regra importante:** com leituras gravadas, `altura_util_mm` e `zona_morta_mm` não mudam mais (409 `geometria_com_leituras`), porque `ocupacao_pct` já foi calculado com elas. `LixeiraController::atualizar` (`PATCH /lixeiras/{id}`) trava a linha da lixeira na transação para conferir isso com segurança. Quem protege a leitura da lixeira é `Lixeira::visivelPara()` + `LixeiraPolicy::update` (`backend/app/Policies/LixeiraPolicy.php`).

**Não há DELETE.** Lixeira e dispositivo são desativados (`/desativar`, em `LixeiraController::desativar`), nunca apagados.

### 3.4 Dispositivos e instalações

- **Dispositivo** (ESP32 ou simulado) e **lixeira** são coisas diferentes. A **instalação** liga um ao outro durante um período; leituras guardam `instalacao_id`. Models: `backend/app/Models/Dispositivo.php`, `backend/app/Models/Instalacao.php`.
- **Criar dispositivo:** `POST /api/v1/dispositivos` → `Admin\DispositivoController::criar` (`backend/app/Http/Controllers/Api/V1/Admin/DispositivoController.php`). O tipo é `real` ou `simulado`.
  - **Real:** a resposta traz o **token em claro uma única vez** (`Cache-Control: no-store`). No banco fica só o hash (bcrypt).
  - **Simulado:** nasce sem token utilizável.
- **Formato do token:** `Bearer <id>.<segredo>`. O segredo tem 32 bytes aleatórios em base64url e o hash é gerado por `CredencialDeDispositivo::gerar()` (`backend/app/Services/CredencialDeDispositivo.php`). Perdeu? Rotaciona: `POST /dispositivos/{id}/token` → `DispositivoController::rotacionarToken`.
- **Instalar:** `POST /api/v1/instalacoes` → `Admin\InstalacaoController::criar` (`backend/app/Http/Controllers/Api/V1/Admin/InstalacaoController.php`), que autoriza com `InstalacaoPolicy::create` e chama `InstalacaoService::criar()` (`backend/app/Services/InstalacaoService.php`). O serviço trava dispositivo e lixeira (nessa ordem), exige a **mesma organização** (422) e recusa se qualquer um já tem instalação ativa (409). O índice único parcial do banco é a última barreira.
- **Encerrar:** `POST /instalacoes/{id}/encerrar` → `InstalacaoController::encerrar` → `InstalacaoService::encerrar()` preenche `encerrada_em`. O dispositivo passa a receber 409 `sem_instalacao_ativa` (resposta do `AutenticarDispositivo`).
- **Trocar o ESP32 da lixeira:** encerra a instalação antiga, cria outra. A lixeira e o histórico ficam.

> Atenção ao nome: existem dois `DispositivoController`. O de `.../V1/Admin/` é a administração (acima). O de `backend/app/Http/Controllers/Api/V1/DispositivoController.php` é o diagnóstico `GET /api/v1/dispositivo`, que o próprio ESP32 chama com o token.

### 3.5 Recebimento de telemetria

**O que faz?** Recebe lotes de 1 a 50 medições de um dispositivo, grava as válidas e responde o que aconteceu com cada uma.

**Como funciona?** `POST /api/v1/telemetria`:

1. Em `backend/routes/api.php`, a rota fica no grupo `['dispositivo', 'throttle:dispositivo']` e recebe ainda `corpo.json`.
2. **Middleware `dispositivo`:** `backend/app/Http/Middleware/AutenticarDispositivo.php` confere o formato do token, busca o dispositivo pelo id, compara o segredo com o hash, exige dispositivo ativo e **atualiza `ultimo_contato_em`** (`Dispositivo::registrarContato()`, em `backend/app/Models/Dispositivo.php`). Resolve a instalação ativa (sem ela, 409) e entrega `dispositivo` e `instalacao` ao controller.
3. **`throttle:dispositivo`:** 10 requisições por minuto por dispositivo (definido em `backend/app/Providers/AppServiceProvider.php`).
4. **`corpo.json`:** `backend/app/Http/Middleware/ExigirCorpoJson.php` responde 415 se não for JSON, 413 se passar de 16 KB e 400 se vazio ou inválido.
5. `backend/app/Http/Requests/Api/V1/TelemetriaRequest.php` valida o envelope.
6. `backend/app/Http/Controllers/Api/V1/TelemetriaController.php` só delega a `TelemetriaService::processar()` (`backend/app/Services/TelemetriaService.php`). O serviço valida item a item (`prepararItem()`), calcula tempo e ocupação, e grava tudo de uma vez (`gravar()`).
7. A resposta traz, por item, `aceita`, `duplicada` ou `rejeitada` (com motivo). O controller acrescenta `configuracao.intervalo_envio_s` e os campos `lixeira.estado` e `lixeira.ocupacao_pct`, descritos abaixo.

**Pontos que valem explicar:**
- **Duplicatas:** a chave é `(instalacao_id, boot_count, sequencia)`. Se o ESP32 reenviar, o banco ignora (`ON CONFLICT DO NOTHING`, em `TelemetriaService::inserirLinhas()`) e o item volta `duplicada`. O primeiro `recebido_em` é preservado.
- **Estado de ocupação na resposta (`lixeira.estado`):** depois do commit, `TelemetriaService::estadoParaDispositivo()` lê o estado derivado dos alertas abertos da lixeira do dispositivo autenticado (`AlertaService::situacao()`, em `backend/app/Services/AlertaService.php`) e o `TelemetriaController` o acrescenta à resposta 200 (contrato-telemetria §5.6.1). É só leitura, sem nova regra: a histerese e os limiares continuam sendo do `AlertaService`. O campo é omitido (nunca `normal`) quando o lote só teve `rejeitada`, quando a avaliação dos alertas falhou ou quando a leitura do estado falhou. Usado pelos LEDs do firmware.
- **Ocupação na resposta (`lixeira.ocupacao_pct`, para a OLED):** também depois do commit, `TelemetriaService::ocupacaoParaDispositivo()` chama `ConsultaLixeiras::ocupacaoOperacional()` (`backend/app/Services/ConsultaLixeiras.php`) e devolve a **mesma ocupação operacional do dashboard** (item 3.10): inteiro de 0 a 100 quando confirmada; **`null` explícito** quando desconhecida agora (sem leitura, ou coleta posterior à última medição numa lixeira real); chave omitida só se a leitura do banco falhou (a resposta segue 200). O firmware não calcula nada: só mostra.
- **Temperatura:** `temperatura_c` é opcional, validada entre −55 e 125 °C (`TelemetriaService::REGRAS_ITEM`) e gravada com 1 casa decimal em `prepararItem()`; ausente vira `null`. Falha do DS18B20 não impede a leitura de distância.
- **Tempo:** `RegraDeTempo::limites()` (`backend/app/Services/RegraDeTempo.php`) aceita no máximo 30 dias para trás (dispositivo real) e 5 minutos para frente. O limite vem do **tipo do dispositivo no banco**, nunca do corpo.
- **Concorrência:** `TelemetriaService::gravar()` roda numa **transação** que trava a linha do dispositivo e depois a da lixeira (`FOR UPDATE`), sempre nessa ordem.
- **Alertas** são avaliados na mesma transação, por `TelemetriaService::avaliarAlertas()` (item 3.7). Se a avaliação falhar, as leituras ficam gravadas e o erro vai para o log.
- **Eventos pontuais** (`POST /api/v1/eventos`): `backend/app/Http/Controllers/Api/V1/EventoController.php` valida com `backend/app/Http/Requests/Api/V1/EventoRequest.php` e entrega a `EventoService::registrar()` (`backend/app/Services/EventoService.php`). Tipos aceitos: `boot`, `rfid_lido`, `aproximacao_pir`, `tampa_aberta`, `erro_sensor`, `wifi_reconectado`. Só são registrados na tabela `eventos` (Model `backend/app/Models/Evento.php`), exceto **`rfid_lido` com UID válido, que também tenta registrar uma coleta** (Etapa 41, detalhada no item 3.9). A resposta ganha `coleta.resultado` (`registrada`, `duplicada`, `cartao_desconhecido`, `recusada`, `uid_invalido`, `sem_uid`), sem dado pessoal. O UID não é autenticação (contrato-telemetria §6.5.1).

**Formato exato do JSON:** `docs/api/contrato-telemetria.md`.

**Como explicar?** "O ESP32 manda só dados brutos (distância, RSSI, temperatura). Quem calcula ocupação e alertas é o Laravel, para podermos recalcular se a regra mudar. Na resposta, o Laravel devolve o estado (para os LEDs) e a ocupação (para a OLED): o ESP32 só mostra."

### 3.6 Cálculo da ocupação

O dispositivo envia `distancia_mm`. O Laravel transforma em porcentagem e grava em `leituras.ocupacao_pct`.

```
ocupacao = (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100
```

Depois arredonda ao inteiro mais próximo e limita entre 0 e 100.

**Exemplo:** altura útil 260 mm, zona morta 20 mm, sensor mediu 140 mm.
`(260 − 140) / (260 − 20) × 100 = 120 / 240 × 100 = 50 %`.
Distância 20 mm (ou menos) → 100 %. Distância 260 mm (ou mais) → 0 %.

Por quê? O sensor fica no topo e mede a distância até a superfície do lixo: quanto **menor** a distância, mais cheia a lixeira. A zona morta é o trecho perto do sensor onde o HC-SR04 não mede bem.

**Quem faz o quê:**
1. `backend/app/Services/TelemetriaService.php` → `prepararItem()` recebe a `Lixeira` (altura útil e zona morta) e chama `$lixeira->ocupacaoPara($item['distancia_mm'])`.
2. `backend/app/Models/Lixeira.php` → `Lixeira::ocupacaoPara(int $distanciaMm)` aplica a fórmula, arredonda e limita a 0–100.
3. `TelemetriaService::gravar()` grava o resultado em `leituras.ocupacao_pct`, junto da distância bruta (`leituras.distancia_mm`).
4. A inversa, `Lixeira::distanciaPara()`, serve ao simulador (`SimulacaoManual::enviar`, item 3.11).
5. O peso (`Instalacao::pesoKgPara()`, em `backend/app/Models/Instalacao.php`) só existe se houver calibração; o MVP mede apenas ocupação.

Teste sem banco: `backend/tests/Unit/CalculoLeituraTest.php`.

> Dado bruto (`distancia_mm`) nunca é sobrescrito. A ocupação é derivada e gravada por conveniência de consulta.

### 3.7 Alertas

Cada lixeira tem `limiar_atencao` (padrão 70), `limiar_critico` (90) e `histerese_pct` (5).

| Alerta | Abre com **uma** leitura | Fecha com **uma** leitura |
|---|---|---|
| Atenção (`nivel_atencao`) | ocupação ≥ 70 | ocupação < 65 (70 − 5) |
| Crítico (`nivel_critico`) | ocupação ≥ 90 | ocupação < 85 (90 − 5) |

- **Histerese** é a "faixa de folga": entre 65 e 70, o alerta que já está aberto continua aberto. Sem ela, uma lixeira oscilando em 69–71 % abriria e fecharia alertas sem parar.
- **Sem debounce:** desde a Etapa 34, uma leitura basta. (Antes eram três; esse código foi removido.)
- Crítico aberto implica atenção aberta. Um episódio de enchimento gera 1 alerta de atenção e, se passar de 90 %, também 1 crítico.
- O **estado** (Normal/Atenção/Crítico) **não é coluna**: é derivado dos alertas abertos por `ConsultaLixeiras::estado()` (`backend/app/Services/ConsultaLixeiras.php`).

**Quem faz o quê, a cada leitura aceita:**
1. `TelemetriaService::gravar()` (`backend/app/Services/TelemetriaService.php`) insere as leituras e, na mesma transação, chama `avaliarAlertas()`.
2. `AlertaService::avaliar()` (`backend/app/Services/AlertaService.php`) lê os alertas abertos da tabela `alertas` (Model `backend/app/Models/Alerta.php`), aplica a fronteira temporal e pega os limiares em `Lixeira::limiaresDeNivel()` (`backend/app/Models/Lixeira.php`).
3. `AlertaService::transicoes()`, função pura e estática, decide abrir ou fechar (testada em `backend/tests/Unit/AlertaTransicoesTest.php`).
4. `AlertaService::gravar()` insere ou fecha as linhas de `alertas`.
5. Na consulta seguinte, `GET /lixeiras` mostra o estado, porque `LixeiraJson::resumo()` chama `ConsultaLixeiras::estado()` sobre os alertas abertos.

`AlertaService::situacao()` é só leitura e serve ao simulador e à resposta `lixeira.estado` do ESP32.

**Fronteira temporal.** Só leituras mais novas que tudo o que já se sabe da lixeira (última leitura fora do lote e última coleta) abrem ou fecham alertas (`AlertaService::fronteira()`). Assim, uma leitura antiga reenviada depois de uma queda de rede não reabre alerta encerrado, e uma leitura anterior a uma coleta não recria o alerta que a coleta encerrou. A leitura antiga fica no histórico.

**Exemplo (limiares 70/90/5):** 50 → 75 abre Atenção. 75 → 95 abre Crítico. 95 → 80 fecha Crítico e mantém Atenção. 80 → 60 fecha Atenção.

**Reconhecer ≠ resolver.** `POST /alertas/{id}/reconhecer` chega a `backend/app/Http/Controllers/Api/V1/ReconhecerAlertaController.php` (admin e operador): `Alerta::visivelPara()` acha o alerta (outra organização = 404), `AlertaPolicy::reconhecer` (`backend/app/Policies/AlertaPolicy.php`) autoriza, e só se preenche `reconhecido_em`. O alerta só **fecha** por leitura baixa (histerese) ou por **coleta**. Não existe "resolver manualmente".

> `motivo_resolucao = 'manual'` existe no banco apenas para uma regularização administrativa feita uma vez, em manutenção. Nenhuma tela nem rota o produz.

### 3.8 Conectividade

Online/Offline **não é coluna**: é calculado de `dispositivos.ultimo_contato_em` e do intervalo de envio da lixeira.

```
offline  se  agora − ultimo_contato_em  >  3 × intervalo_envio_s
```

Com 900 s (15 min), passa para Offline depois de 45 min sem contato. Sem nenhum contato: **Nunca comunicou**. Sem dispositivo instalado: origem `sem_dispositivo`.

**Quem faz o quê:**
1. A cada pedido autenticado de dispositivo ativo, `AutenticarDispositivo` chama `Dispositivo::registrarContato()` (`backend/app/Models/Dispositivo.php`), que atualiza `dispositivos.ultimo_contato_em`.
2. Nas consultas, `ConsultaLixeiras::instalacoes()` (`backend/app/Services/ConsultaLixeiras.php`) traz o dispositivo da instalação ativa com esse instante.
3. `LixeiraJson::dispositivo()` (`backend/app/Http/Respostas/LixeiraJson.php`) chama `ConsultaLixeiras::conectividade()` com o intervalo de envio da lixeira e põe `conectividade` no JSON.

O fator 3 (`ConsultaLixeiras::FATOR_OFFLINE`) tolera uma transmissão perdida sem marcar offline. É uma constante a ajustar depois dos testes com o ESP32 real. `conectividade()` é testada em `backend/tests/Unit/ConsultaLixeirasTest.php`.

**Se o ESP32 parar de comunicar:** `ultimo_contato_em` deixa de avançar, a lixeira vira Offline na tela e o alerta aberto continua aberto, com a **última** ocupação conhecida. Conectividade e estado de alerta são coisas independentes.

### 3.9 Coletas

**O que faz?** Registra que alguém esvaziou a lixeira, de duas formas: **manual** (qualquer papel da organização, pelo dashboard) ou **por RFID** (o ESP32 lê o cartão e envia o evento `rfid_lido`, item 3.5).

**Coleta manual — `POST /lixeiras/{id}/coletas`:**
1. `backend/routes/api.php` aponta para `ColetaController::registrar`.
2. `backend/app/Http/Requests/Api/V1/RegistrarColetaRequest.php` valida o corpo e entrega o instante por `ocorridaEm()`.
3. `backend/app/Http/Controllers/Api/V1/ColetaController.php` acha a lixeira com `Lixeira::visivelPara()` (outra organização = 404), autoriza com `Gate::authorize('registrarColeta')` (`LixeiraPolicy::registrarColeta`, em `backend/app/Policies/LixeiraPolicy.php`) e chama `ColetaService::registrarManual()`.
4. `backend/app/Services/ColetaService.php` roda o núcleo (`registrar()`), numa transação que trava a lixeira:
   - **Deduplicação:** outra coleta da mesma lixeira em ±60 s (`JANELA_DEDUPLICACAO_S`) → devolve a existente (200), sem criar nova.
   - Busca a última leitura até `ocorrida_em` para gravar `ocupacao_antes`. Sem leitura → 422 `sem_leitura`.
   - Insere em `coletas` (origem `manual`; Model `backend/app/Models/Coleta.php`).
   - **Resolve os alertas abertos** até aquele instante: `resolvido_em`, `motivo_resolucao = 'coleta'`.
5. O controller devolve a coleta por `ColetaJson::de()` (`backend/app/Http/Respostas/ColetaJson.php`): 201 se nova, 200 se duplicada. O histórico (`GET /lixeiras/{id}/coletas`) é `ColetaController::listar`.

**Coleta por RFID — evento `rfid_lido`:**
1. O ESP32 chama `POST /api/v1/eventos` (`backend/routes/api.php`, mesmo grupo de dispositivo da telemetria) → `EventoController` → `EventoService::registrar()` (`backend/app/Services/EventoService.php`).
2. `EventoService` normaliza o UID com `CartaoRfid::normalizar()` (`backend/app/Services/CartaoRfid.php`) e, numa **única transação** que trava a lixeira, grava o evento (`EventoService::gravar()`) e chama `coletaPorCartao()`.
3. `coletaPorCartao()` procura o UID em `Usuario` (`backend/app/Models/Usuario.php`, coluna `tag_rfid_uid`) **da mesma organização** da lixeira. Só segue se o usuário for admin ou operador ativo e `LixeiraPolicy::registrarColeta` o autorizar.
4. Então chama `ColetaService::registrarPorRfid()`, que usa o **mesmo núcleo** da coleta manual (janela de 60 s, última leitura, sem duas coletas seguidas sem medição). A coleta fica com `origem = rfid`, `evento_id` e o usuário dono do cartão.
5. A resposta do evento traz `coleta.resultado` (`registrada`, `duplicada`, `cartao_desconhecido`, `recusada`…). O UID **não é autenticação** e nunca sai em resposta de API: o histórico mostra o nome do operador, não o cartão.

O vínculo cartão-usuário é só pelo comando `php artisan renvia:vincular-cartao` (`backend/app/Console/Commands/VincularCartao.php`; simulação por padrão). No banco `renvia` há hoje 2 coletas `rfid` na REN-001 (teste físico de 06/12/2026).

Se já existe coleta anterior sem medição nova depois dela: em lixeira simulada grava `ocupacao_antes = 0`; em lixeira real é recusada com 422 `sem_medicao_apos_coleta` (não inventamos valor). Quem decide "simulada" é `ConsultaLixeiras::coletaSimulada()`.

**Como explicar?** "A coleta encerra os alertas, mas não cria leitura nova nem mexe no dispositivo. Quem confirma que a lixeira esvaziou, no caso real, é a próxima medição do sensor."

### 3.10 Ocupação operacional (última medição × o que mostramos)

Depois de uma coleta, o último valor do sensor ainda diz, por exemplo, 98 %, mas a lixeira acabou de ser esvaziada. Para não mostrar um número falso, a API devolve `ocupacao_operacional` junto da última leitura.

Em `backend/app/Services/ConsultaLixeiras.php`, `ConsultaLixeiras::ocupacaoOperacional()` compara o instante da última **medição** com o da última **coleta**:

| Situação | `base` | `valor_pct` |
|---|---|---|
| Sem leitura | `sem_leitura` | `null` |
| Sem coleta, ou coleta não posterior à medição | `medicao` | a ocupação medida |
| Coleta **posterior** à medição, lixeira **simulada** | `coleta_simulada` | **0** (derivado da coleta, não é medição) |
| Coleta posterior à medição, lixeira **real** (ou sem dispositivo) | `anterior_a_coleta` | `null` ("aguardando confirmação") |

- É **simulada** só se o dispositivo da última medição **e** o instalado hoje são simulados (`ConsultaLixeiras::coletaSimulada()`).
- Empate de instantes vale a medição. A comparação usa microssegundos no banco.
- Nada disso é gravado: é calculado na saída, sem leitura nova e sem consulta extra.
- Quando chega uma leitura nova depois da coleta, volta a ser `medicao`.

**Por onde sai:** `LixeiraJson::resumo()` e `LixeiraJson::detalhe()` (`backend/app/Http/Respostas/LixeiraJson.php`) chamam `LixeiraJson::ocupacaoOperacional()`, que usa a função acima, e o campo vai em `GET /lixeiras` e `GET /lixeiras/{id}`. A mesma função alimenta a OLED (`TelemetriaService::ocupacaoParaDispositivo()`) e o simulador. Teste: `backend/tests/Feature/Api/OcupacaoOperacionalTest.php`.

**Quatro coisas distintas:** última leitura do sensor · ocupação operacional · estado (alertas) · conectividade.

### 3.11 Simulador manual

**O que faz?** Deixa o administrador escolher uma lixeira com dispositivo **simulado** e uma porcentagem, e gera **uma leitura** como se viesse do sensor.

**Como funciona?** `POST /simulacao/lixeiras/{id}/leituras` com corpo só `{ "ocupacao_pct": 75 }`:

1. `backend/routes/api.php` liga a rota a `SimulacaoController::enviar`, com `throttle:simulacao` (20 por minuto por usuário; limite definido em `AppServiceProvider` a partir de `SimulacaoManual::LIMITE_POR_MINUTO`).
2. `backend/app/Http/Requests/Api/V1/Simulacao/EnviarLeituraSimuladaRequest.php` valida o corpo. Ele herda de `SimulacaoRequest`, que herda de `CadastroRequest`: só o admin passa (403 antes de validar).
3. `backend/app/Http/Controllers/Api/V1/SimulacaoController.php` só delega a `SimulacaoManual::enviar()` e traduz o `ErroDeSimulacao` (`backend/app/Exceptions/ErroDeSimulacao.php`) em resposta JSON.
4. `backend/app/Services/SimulacaoManual.php` resolve a lixeira com `Lixeira::visivelPara()`. **Elegível** = lixeira da organização, com instalação ativa de dispositivo **simulado** e ativo. Dispositivo real nunca entra.
5. Trava o dispositivo, escolhe o horário (agora) e a `sequencia` (MAX + 1). O navegador **não escolhe** `boot_count`, horário, dispositivo ou origem.
6. Converte a porcentagem em distância com `Lixeira::distanciaPara()`. Se a altura útil for pequena, o resultado pode ser aproximado (`exata: false`).
7. Envia pelo **mesmo `TelemetriaService::processar()`** do ESP32. Por isso valem as mesmas regras: ocupação, duplicatas, alertas, histerese.
8. Recusa (409 `leitura_anterior_a_mais_recente`) se o relógio não passar da última leitura ou coleta da lixeira.

As leituras simuladas usam `boot_count = 2.000.000.000` (`SimulacaoManual::BOOT_COUNT`), um "namespace" que nunca colide com um ESP32 real. A leitura é sempre **acrescentada**; nada do histórico é apagado.

**Onde mais?** `GET /simulacao/lixeiras` e `GET /simulacao/lixeiras/{id}` (`SimulacaoController::listar` e `mostrar`) usam `SimulacaoManual::elegiveis()` e `SimulacaoManual::situacao()`. Contrato: `docs/api/contrato-simulacao.md`.

**Como explicar?** "O simulador não escreve direto em leituras nem em alertas. Ele chama o mesmo serviço de telemetria do dispositivo, então testa as regras de verdade. Os dados são simulados e identificados como tal."

### 3.12 Consultas do dashboard

Só leitura. Todas por `papel.organizacional` e scope por organização. Os Controllers ficam em `backend/app/Http/Controllers/Api/V1/` e os nomes abaixo são arquivos dessa pasta.

| Rota | O que devolve | Controller |
|---|---|---|
| `GET /lixeiras` | Lista com origem, conectividade, última leitura, estado, ocupação operacional, coordenadas | `ListarLixeirasController` |
| `GET /lixeiras/{id}` | Detalhe, instalações e alertas abertos | `MostrarLixeiraController` |
| `GET /lixeiras/{id}/leituras` | Histórico paginado, período de até 31 dias | `ListarLeiturasController` |
| `GET /alertas` | Alertas abertos e resolvidos, com filtros | `ListarAlertasController` |
| `GET /lixeiras/{id}/coletas` | Coletas da lixeira | `ColetaController::listar` |

**Exemplo real — o detalhe de uma lixeira (`GET /api/v1/lixeiras/{id}`):**
1. `backend/routes/api.php`: `Route::get('/lixeiras/{id}', MostrarLixeiraController::class)`.
2. `backend/app/Http/Controllers/Api/V1/MostrarLixeiraController.php` (`__invoke`) busca com `Lixeira::visivelPara($request->user())->findOrFail($id)` (outra organização ou id inexistente = 404) e confere `Gate::authorize('view', $lixeira)`.
3. Chama os métodos de `backend/app/Services/ConsultaLixeiras.php`: `instalacoes()`, `ultimasLeituras()`, `alertasAbertos()` e `ultimasColetas()`. Cada um faz **uma** consulta.
4. `LixeiraJson::detalhe()` (`backend/app/Http/Respostas/LixeiraJson.php`) monta o JSON campo a campo; a última leitura sai por `LeituraJson::de()` (`backend/app/Http/Respostas/LeituraJson.php`) e a resposta é `{ "lixeira": ... }`.
5. No React, `frontend/src/features/lixeiras/detalhe/consulta.ts` (`useLixeira`) lê o campo `lixeira`.

**Como acha a última medição?** `ConsultaLixeiras::ultimasLeituras()` busca, em **uma** consulta para todas as lixeiras, a leitura de maior `medido_em` entre todas as instalações da lixeira. A listagem faz um número fixo de consultas, com 3 ou com 20 lixeiras (travado por `backend/tests/Feature/Api/LixeirasListagemTest.php`, que falha se houver consulta por lixeira).

**REAL × SIMULADO:** `origem` (`real`, `simulado` ou `sem_dispositivo`) é derivada de `dispositivos.tipo` da instalação ativa por `ConsultaLixeiras::origem()`, sempre texto (nunca `null`). A última leitura traz o `bruto` (distância, RSSI e `temperatura_c`, que pode ser `null`). O dashboard usa a origem para marcar o que é medição física e o que é simulação; nenhuma tela decide isso pelo código da lixeira.

Regras que não mudam: ordenar por `medido_em` (não por `recebido_em`); `ultima_leitura: null` é "sem leitura", nunca 0 %; campos explícitos nos mappers (`LixeiraJson`, `LeituraJson`, `backend/app/Http/Respostas/AlertaJson.php`), então segredos como `token_hash` nunca saem.

### 3.13 Gestão de usuários

Controller: `backend/app/Http/Controllers/Api/V1/Admin/UsuarioController.php`. Regras: `backend/app/Services/GestaoDeUsuarios.php`. Permissões: `backend/app/Policies/UsuarioPolicy.php`.

- **Criar** (`UsuarioController::criar`, só admin): quem cadastra **não escolhe a senha**. `GestaoDeUsuarios::criarComSenhaTemporaria()` gera uma senha aleatória (`SenhaTemporaria::gerar()`, em `backend/app/Services/SenhaTemporaria.php`) e devolve **uma vez**. A conta nasce com `senha_definida_em = NULL`. `papel` e `organizacao_id` não vêm do corpo (422).
- **Primeiro acesso:** o usuário entra com a temporária. O middleware `senha.definida` (`backend/app/Http/Middleware/ExigirSenhaDefinida.php`) dá 403 `senha_pendente` em tudo, exceto `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` e `/auth/logout`. `PUT /auth/primeiro-acesso` (`backend/app/Http/Controllers/Api/V1/Auth/PrimeiroAcessoController.php`, só nova senha + confirmação) chama `GestaoDeUsuarios::concluirPrimeiroAcesso()`, grava a senha pessoal e libera a sessão. Depois disso responde 409.
- **Trocar a própria senha:** `PUT /auth/senha` (`backend/app/Http/Controllers/Api/V1/Auth/AlterarPropriaSenhaController.php`, exige a atual). Derruba as outras sessões.
- **Redefinir senha de outra pessoa** (`backend/app/Http/Controllers/Api/V1/RedefinirSenhaController.php`, só admin, só na própria organização): `GestaoDeUsuarios::redefinirComSenhaTemporaria()` gera nova temporária e devolve o alvo ao primeiro acesso. Ninguém redefine a própria por aqui, nem a de superadmin.
- **Último admin:** nunca se rebaixa nem se desativa o último admin ativo da organização (409 `ultimo_admin`). A conferência é feita em `GestaoDeUsuarios::atualizar()` e `mudarSituacao()`, que usam `ehOUltimoAdminAtivo()`. Ninguém muda o próprio papel nem se desativa.
- **Administrador inicial:** o superadmin cria a organização (`Admin\OrganizacaoController::criar`) e designa **só o primeiro admin** por `AdministracaoInicial::designar()` (`backend/app/Services/AdministracaoInicial.php`), chamado por `Admin\AdministradorInicialController::designar`. Depois que esse admin ativa a conta, o superadmin não mexe mais nela (409 `administracao_ativada`).
- **Recuperação excepcional:** se nenhum admin consegue entrar, quem administra o servidor roda `php artisan renvia:recuperar-acesso-admin <organizacao> <email> --motivo="..."` (`backend/app/Console/Commands/RecuperarAcessoAdmin.php`). O comando só atua sobre admin **existente**, pede confirmação, registra o motivo no log (sem a senha) e imprime a senha temporária uma vez. Não existe rota de API para isso.

---

## 4. Fluxos completos

### 4.1 Uma leitura chega e aparece no dashboard
1. **ESP32 ou simulador** → `POST /api/v1/telemetria` (`backend/routes/api.php`).
2. `backend/app/Http/Middleware/AutenticarDispositivo.php` confere o token e atualiza `ultimo_contato_em`.
3. `backend/app/Services/TelemetriaService.php` valida, chama `Lixeira::ocupacaoPara()` (`backend/app/Models/Lixeira.php`) e faz o INSERT em `leituras` (idempotente).
4. Na mesma transação, `AlertaService::avaliar()` (`backend/app/Services/AlertaService.php`) abre ou fecha alertas.
5. **React**, a cada 30 s → `GET /lixeiras` → `ListarLixeirasController` (`backend/app/Http/Controllers/Api/V1/ListarLixeirasController.php`), que usa `ConsultaLixeiras` (última leitura, alertas, conectividade) e `LixeiraJson::resumo()`.
6. A tela mostra ocupação, estado e Online.

### 4.2 Uma ocupação gera um alerta
Leitura 50 → 75 %: em `backend/app/Services/AlertaService.php`, `transicoes()` vê `75 ≥ 70` e `nivel_atencao` fechado → `gravar()` insere em `alertas` (`aberto_em` = `medido_em` da leitura, `valor_disparo` = 75, `leitura_abertura_id`). `GET /lixeiras` passa a mostrar estado **Atenção** (`ConsultaLixeiras::estado()`) e a lixeira entra nas prioridades do mapa.

### 4.3 Uma coleta atualiza a situação
1. `POST /lixeiras/{id}/coletas` → `ColetaController::registrar` (`backend/app/Http/Controllers/Api/V1/ColetaController.php`).
2. `ColetaService::registrarManual()` (`backend/app/Services/ColetaService.php`) faz o INSERT em `coletas` e o UPDATE dos alertas abertos (`motivo_resolucao = 'coleta'`).
3. Na consulta seguinte: o estado volta a Normal e `ConsultaLixeiras::ocupacaoOperacional()` devolve 0 % (simulada) ou "aguardando confirmação" (real) até a próxima leitura.

### 4.4 Um login libera as telas
1. `GET /sanctum/csrf-cookie` → `POST /auth/login` (`backend/app/Http/Controllers/Api/V1/Auth/LoginController.php`) → sessão.
2. `GET /auth/me` (`UsuarioAtualController`) devolve papel, organização e `precisa_trocar_senha`.
3. O React monta o menu do papel e, se a senha estiver pendente, leva a `/primeiro-acesso`.
4. Cada pedido seguinte passa por `auth:sanctum` → `usuario.ativo` (`GarantirAcessoAtivo`) → `senha.definida` (`ExigirSenhaDefinida`) → `papel.organizacional` (`ExigirPapelOrganizacional`), todos em `backend/app/Http/Middleware/`.

---

## 5. Perguntas prováveis dos professores

**Como uma leitura chega ao banco?**
O dispositivo manda `POST /api/v1/telemetria` com token. `AutenticarDispositivo` (`backend/app/Http/Middleware/`) autentica, `TelemetriaService::processar()` (`backend/app/Services/TelemetriaService.php`) valida e calcula, e grava em `leituras` com `INSERT ... ON CONFLICT DO NOTHING`. Demonstração: simulador manual → `leituras` no pgAdmin.

**Como a ocupação é calculada?**
`Lixeira::ocupacaoPara()` (`backend/app/Models/Lixeira.php`): `(altura útil − distância) ÷ (altura útil − zona morta) × 100`, arredondada e limitada a 0–100.

**Como um alerta é gerado?**
`AlertaService::transicoes()` (`backend/app/Services/AlertaService.php`) compara a ocupação com o limiar da lixeira (70/90) e a histerese (5). Uma leitura basta.

**Por que a histerese?**
Para o alerta não ficar abrindo e fechando quando a ocupação oscila perto do limite.

**Como uma coleta altera a situação?**
`ColetaService` (`backend/app/Services/ColetaService.php`) grava a coleta e fecha os alertas abertos. A ocupação operacional (`ConsultaLixeiras::ocupacaoOperacional()`) passa a 0 % se for simulada, ou "aguardando confirmação" se for real.

**Como os usuários são autenticados?**
Sanctum em modo SPA: login cria sessão em cookie HttpOnly. `LoginController` (`backend/app/Http/Controllers/Api/V1/Auth/`) e `GarantirAcessoAtivo` (`backend/app/Http/Middleware/`).

**Como as permissões são aplicadas?**
Middleware (`papel.organizacional`), scope `visivelPara` (`backend/app/Models/Concerns/`) e Policies (`backend/app/Policies/`). Outra organização → 404; papel errado → 403.

**Por que o operador não vê Dispositivos?**
`DispositivoPolicy` (`backend/app/Policies/DispositivoPolicy.php`) exige admin: `viewAny()` devolve `ehAdmin()`. O React também esconde o item, mas o 403 do Laravel é o que vale.

**Como evitam registros duplicados?**
Leituras: chave única `(instalacao_id, boot_count, sequencia)`. Coletas: janela de 60 s (`ColetaService::JANELA_DEDUPLICACAO_S`). Instalações: índices únicos parciais no banco.

**O que acontece se o ESP32 parar de comunicar?**
Fica Offline depois de 3 × o intervalo de envio (`ConsultaLixeiras::FATOR_OFFLINE`). Alertas abertos continuam, com a última ocupação conhecida.

**O ESP32 já envia dados reais ao Laravel?**
Sim. O ESP32-001 (dispositivo `real`, firmware 0.2.0) envia a telemetria à API, e o banco tem centenas de leituras reais da REN-001 (564 em 07/12/2026, 467 com temperatura). A prova documentada é o relatório de 30/11 e o adendo de envio periódico (`RenVia-backups`, fora do Git). Quem lê o banco deve filtrar `dispositivos.tipo = 'real'` para separar o dado físico do simulado. Detalhes do lado do ESP32 em `docs/arquitetura-firmware.md`.

**Por que o simulador não escreve direto no banco?**
Para exercitar as mesmas regras do dispositivo real: `SimulacaoManual` (`backend/app/Services/SimulacaoManual.php`) chama `TelemetriaService`.

**O que é `senha.definida`?**
Middleware (`ExigirSenhaDefinida`, em `backend/app/Http/Middleware/`) que impede quem ainda usa a senha temporária de acessar o sistema antes de criar a própria.

**Como o administrador recupera o acesso se esquecer a senha?**
Outro admin da organização redefine (`RedefinirSenhaController`). Se nenhum consegue, `php artisan renvia:recuperar-acesso-admin` (`backend/app/Console/Commands/RecuperarAcessoAdmin.php`), executado por quem administra o servidor.

---

## 6. Testes

PHPUnit (não Pest), em PostgreSQL (`renvia_test`, nunca o banco `renvia`). A suíte atual tem **950 testes** passando (conferido em 07/12/2026). Mapa rápido, com os arquivos em `backend/tests/`:

| Assunto | Arquivos |
|---|---|
| Telemetria | `backend/tests/Feature/Api/TelemetriaApiTest.php`, `backend/tests/Feature/TelemetriaServiceTest.php` |
| Alertas | `backend/tests/Unit/AlertaTransicoesTest.php`, `backend/tests/Feature/AlertaServiceTest.php` |
| Ocupação, conectividade | `backend/tests/Unit/CalculoLeituraTest.php`, `backend/tests/Unit/ConsultaLixeirasTest.php`, `backend/tests/Feature/Api/OcupacaoOperacionalTest.php` |
| Permissões e isolamento | `backend/tests/Feature/Auth/`, `backend/tests/Feature/Admin/DispositivosAdminTest.php`, `backend/tests/Feature/ArquiteturaRotasTest.php` |
| Coletas | `backend/tests/Feature/Api/ColetasTest.php`, `backend/tests/Feature/Api/EventosRfidColetaTest.php` |
| Simulador | `backend/tests/Feature/Simulacao/` |
| Recuperação de admin | `backend/tests/Feature/Console/RecuperarAcessoAdminTest.php` |

---

## 7. Glossário

- **API / endpoint:** conjunto de URLs que o React e os dispositivos chamam. Cada URL + método (GET, POST…) é um endpoint.
- **JSON:** formato de texto para trocar dados (`{"ocupacao_pct": 75}`).
- **Controller:** classe que recebe o pedido e devolve a resposta. Fica fina; a regra vai para o Service.
- **Form Request:** classe que valida o corpo do pedido antes do Controller rodar (erro 422).
- **Service:** classe com a regra de negócio (ex.: `AlertaService`).
- **Model / Eloquent:** o Model representa uma tabela; Eloquent é o mecanismo do Laravel que lê e grava por ele.
- **Scope:** filtro reutilizável de consulta (ex.: `visivelPara` só traz registros da organização do usuário).
- **Middleware:** filtro que roda antes do Controller (login, papel, limite de requisições).
- **Autenticação:** provar quem você é (login). **Autorização:** decidir o que você pode fazer.
- **Policy:** classe que decide "este usuário pode fazer isto neste registro?".
- **Sessão / cookie HttpOnly:** o servidor lembra do usuário por um cookie que o JavaScript não consegue ler.
- **CSRF:** ataque em que outro site usa sua sessão. O Sanctum exige um cookie/cabeçalho extra para barrar.
- **Token (Bearer):** senha longa enviada no cabeçalho `Authorization`. Usado só pelos dispositivos.
- **Hash (bcrypt):** transformação de mão única. Guardamos o hash do token e da senha, nunca o original.
- **Transação:** grupo de operações que valem todas ou nenhuma.
- **`FOR UPDATE` (trava):** impede que dois pedidos alterem a mesma linha ao mesmo tempo.
- **Idempotência:** reenviar a mesma leitura não cria outra (chave única + `DO NOTHING`).
- **Histerese:** faixa de folga entre abrir e fechar um alerta (abre em 70, fecha abaixo de 65).
- **Rate limit (throttle):** limite de requisições por minuto.
- **Mapper:** código que monta o JSON de saída campo a campo.
- **Seeder:** programa que popula o banco de desenvolvimento com dados de exemplo.
- **Artisan:** linha de comando do Laravel (`php artisan ...`).
