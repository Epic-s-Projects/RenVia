# RenVia — Arquitetura do backend (Laravel)

Guia de estudo: como o Laravel implementa cada funcionalidade e onde está o código.
Os formatos exatos de requisição e resposta estão nos contratos em `docs/api/`. O banco está em `docs/arquitetura-banco-de-dados.md` e as telas em `docs/arquitetura-frontend.md`.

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

Tudo fica em `backend/`. Nos caminhos abaixo, `Auth/…` e `Admin/…` ficam em `app/Http/Controllers/Api/V1/`. O caminho de um pedido é sempre o mesmo:

```
routes/api.php → Middleware → Controller (+ Form Request) → Service → Model → PostgreSQL
                                         └─► Policy (pode?)        └─► Resposta JSON (mapper)
```

| Peça | Para que serve | Onde |
|---|---|---|
| **Routes** | Liga cada URL a um Controller e aos Middleware | `routes/api.php` |
| **Middleware** | Filtros antes do Controller: autenticação, sessão ativa, papel | `app/Http/Middleware/` |
| **Form Request** | Valida o corpo do pedido (422 se inválido) | `app/Http/Requests/Api/V1/` |
| **Controller** | Recebe, chama quem resolve e devolve a resposta. Fino | `app/Http/Controllers/Api/V1/` |
| **Service** | A regra de negócio de verdade | `app/Services/` |
| **Model** | Representa uma tabela (Eloquent) e guarda pequenas regras | `app/Models/` |
| **Policy** | Responde "este usuário pode fazer isto neste registro?" | `app/Policies/` |
| **Mappers de resposta** | Montam o JSON campo a campo (nunca `toArray()`) | `app/Http/Respostas/` |

**Exemplo real — criar uma lixeira (`POST /api/v1/lixeiras`):**

1. `routes/api.php` → `Admin\LixeiraController@criar`.
2. Middleware: `auth:sanctum`, `usuario.ativo`, `senha.definida`, `papel.organizacional`.
3. `CriarLixeiraRequest` valida os campos (422 se algo estiver errado).
4. `LixeiraController::criar` chama `Gate::authorize('create', Lixeira::class)` → `LixeiraPolicy::create` (só admin).
5. A organização vem do usuário logado (`CadastroRequest::organizacaoId`), nunca do corpo.
6. O Model é salvo no PostgreSQL e a resposta sai por `LixeiraJson`.

A lógica compartilhada fica nos Services (ex.: `ConsultaLixeiras`). Controllers não repetem regra.

---

## 3. Funcionalidades na prática

### 3.1 Login e autenticação

**O que faz?** Identifica o usuário por e-mail e senha e mantém a sessão por cookie.

**Como funciona?**
1. O React pede `GET /sanctum/csrf-cookie` (cookie de proteção contra CSRF).
2. `POST /api/v1/auth/login` → `LoginController`. `Auth::attemptWhen` confere a senha **e** se usuário e organização estão ativos.
3. Qualquer falha dá a **mesma** resposta (401 `credenciais_invalidas`), para não revelar se o e-mail existe.
4. Login certo → `session()->regenerate()` (evita fixação de sessão) e o Laravel envia o cookie de sessão (`HttpOnly`).
5. Nas próximas chamadas o cookie identifica o usuário. `GET /auth/me` (`UsuarioAtualController`) devolve papel e organização.
6. Limite: 5 tentativas por minuto por e-mail + IP (`throttle:login`, em `AppServiceProvider`).

**Onde está?** `Auth/LoginController.php`, `Auth/LogoutController.php`, `Auth/UsuarioAtualController.php`, `Middleware/GarantirAcessoAtivo.php` (derruba a sessão de quem foi desativado), `config/sanctum.php`, `config/cors.php`.

**Como demonstrar?** Entrar no sistema; depois desativar o usuário (como admin) e ver que a sessão dele cai na próxima ação.

**Como explicar?** "Usamos o Sanctum em modo SPA: a sessão fica num cookie HttpOnly, que o JavaScript não consegue ler. O token Bearer é só para dispositivos."

> O usuário **não** usa token. O dispositivo **não** usa sessão. Os dois fluxos são separados de propósito.

#### O que é o Sanctum?

O **Laravel Sanctum** é um pacote oficial do Laravel (`laravel/sanctum`) para autenticar usuários em APIs. Ele oferece dois modos de funcionamento:

- **Modo SPA (o que usamos):** o usuário faz login e o servidor guarda uma **sessão**. O navegador recebe um **cookie** que o identifica nas próximas chamadas. O Sanctum acrescenta a proteção contra CSRF e liga a sessão só ao domínio do nosso frontend.
- **Modo token de API:** o servidor gera um token que o cliente envia em cada chamada (`Authorization: Bearer ...`). Esse modo exige a tabela `personal_access_tokens`, que o RenVia **não** tem.

Na prática, no nosso projeto o Sanctum faz três coisas:
1. entrega a rota `GET /sanctum/csrf-cookie` (o React a chama antes do login);
2. liga a sessão e o CSRF às rotas de usuário (`EnsureFrontendRequestsAreStateful`);
3. fornece o `auth:sanctum`, que barra quem não está logado (401).

**Analogia:** a sessão é como a pulseira de um evento. Você prova quem é na entrada (login), recebe a pulseira (cookie) e, daí em diante, só mostra a pulseira. Se a organização cancelar a sua entrada, a pulseira deixa de valer na hora.

#### Por que Sanctum (modo SPA) e não outra forma de autenticação?

**Resposta curta:** o dashboard é uma SPA de primeira parte (nosso React falando com a nossa API, na mesma origem). Para esse caso, o Sanctum em modo SPA é o caminho que o próprio Laravel recomenda: sessão por cookie `HttpOnly`, sem guardar token no navegador e sem tabela extra.

**Os motivos, ligados ao que existe no código:**

1. **Nada de segredo ao alcance do JavaScript.** O cookie de sessão é `HttpOnly`: um script malicioso (XSS) não consegue lê-lo. O frontend não guarda nada em `localStorage` ou `sessionStorage` (decisão de `frontend/src/api/cliente.ts`: só o cookie identifica o usuário).
2. **Encerrar acesso na hora.** Como a sessão é do servidor, derrubar alguém é imediato: `GarantirAcessoAtivo` confere usuário e organização ativos **a cada requisição**, e trocar a senha encerra as outras sessões da conta (`AuthenticateSession`). Um token que já foi entregue ao navegador continua válido até expirar, a menos que se construa uma lista de revogação.
3. **Sem décima tabela.** O banco do RenVia tem exatamente 9 tabelas, modeladas nos scripts SQL. O modo SPA do Sanctum não usa `personal_access_tokens` (nunca foi criada; `ArquiteturaRotasTest` confere).
4. **CSRF resolvido.** Cookie de sessão exige proteção contra CSRF, e o Sanctum já traz o mecanismo (`/sanctum/csrf-cookie` + cabeçalho `X-XSRF-TOKEN`), que o `cliente.ts` aplica sozinho em todo POST, PUT e PATCH.
5. **Mesma origem, sem CORS.** O Vite faz proxy de `/api` para o Laravel, então o navegador só fala com um host.

**Comparação com as alternativas (se perguntarem):**

| Alternativa | Por que não serve melhor aqui |
|---|---|
| **Token Bearer / JWT guardado no navegador** | Precisa ficar em `localStorage` (legível por XSS) ou em cookie de qualquer forma. Revogação imediata exige lista de bloqueio. O Laravel desaconselha token de API para a SPA de primeira parte. JWT ainda exigiria biblioteca de terceiros. |
| **Passport (OAuth 2)** | Feito para dar acesso a aplicações **de terceiros** em nome do usuário. Traria várias tabelas `oauth_*` e fluxo de autorização que o RenVia não precisa: só existe um cliente, o nosso React. |
| **Sessão pura do Laravel, sem Sanctum** | Funcionaria, e na prática o modo SPA do Sanctum é a sessão do Laravel mais a rota `csrf-cookie` e o middleware que liga sessão e CSRF só para o domínio do frontend. Usamos o Sanctum porque entrega isso pronto e documentado. |
| **Login por serviço externo (Google, Microsoft etc.)** | Não há cadastro público: quem cria as contas é o administrador da organização (regra de negócio). Dependeria de terceiros e de internet para entrar no sistema. |

**E o ESP32? Ele não usa Sanctum.** Microcontrolador não mantém sessão nem faz fluxo de CSRF. Por isso o dispositivo tem **autenticação própria**: token `Bearer <id>.<segredo>`, guardado no banco **só como hash** (`token_hash`, bcrypt) e conferido pelo middleware `AutenticarDispositivo`. A busca de token Bearer do Sanctum foi **desligada de propósito** (`AppServiceProvider`), para o token do ESP32 não ser tratado como token de usuário.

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
| Middleware | Bloqueia por papel antes de tudo | `ExigirPapelOrganizacional` (superadmin → 403), `ExigirSenhaDefinida` (primeiro acesso pendente → 403) |
| Scope de organização | A consulta só devolve registros da organização do usuário | `Models/Concerns/IsoladoPorOrganizacao.php` e `IsoladoPorLixeira.php` (`scopeVisivelPara`) |
| Policy | Confere o papel no registro | `app/Policies/` |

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
- `tests/Feature/ArquiteturaRotasTest.php` falha se alguma rota nova ficar sem as proteções.

**Como explicar?** "O React esconde o que o usuário não pode usar, mas quem realmente nega é o Laravel. Mesmo chamando a URL na mão, o operador recebe 403 em dispositivos."

### 3.3 Cadastro de lixeiras

**O que faz?** O admin cadastra a lixeira com código, descrição, geometria (altura útil, zona morta), volume, limiares e intervalo de envio.

**Como funciona?** `Admin/LixeiraController::criar` valida com `CriarLixeiraRequest`, completa os campos omitidos com `Lixeira::PADROES` (limiares 70/90, histerese 5, intervalo 900 s) e confere as regras cruzadas (`Lixeira::errosDeConfiguracao`). O código é único **dentro da organização**.

**Regra importante:** com leituras gravadas, `altura_util_mm` e `zona_morta_mm` não mudam mais (409 `geometria_com_leituras`), porque `ocupacao_pct` já foi calculado com elas. `LixeiraController::atualizar` trava a linha da lixeira na transação para conferir isso com segurança.

**Onde está?** `Admin/LixeiraController.php`, `Requests/Api/V1/Admin/CriarLixeiraRequest.php`, `Models/Lixeira.php`, `Policies/LixeiraPolicy.php`.

**Não há DELETE.** Lixeira e dispositivo são desativados (`/desativar`), nunca apagados.

### 3.4 Dispositivos e instalações

- **Dispositivo** (ESP32 ou simulado) e **lixeira** são coisas diferentes. A **instalação** liga um ao outro durante um período; leituras guardam `instalacao_id`.
- **Criar dispositivo** (`Admin/DispositivoController::criar`): o tipo é `real` ou `simulado`.
  - **Real:** a resposta traz o **token em claro uma única vez** (`Cache-Control: no-store`). No banco fica só o hash (bcrypt).
  - **Simulado:** nasce sem token utilizável.
- **Formato do token:** `Bearer <id>.<segredo>`. O segredo tem 32 bytes aleatórios em base64url (`Services/CredencialDeDispositivo.php`). Perdeu? Rotaciona: `POST /dispositivos/{id}/token`.
- **Instalar** (`InstalacaoService::criar`): trava dispositivo e lixeira (nessa ordem), exige a **mesma organização** (422) e recusa se qualquer um já tem instalação ativa (409). O índice único parcial do banco é a última barreira.
- **Encerrar** (`InstalacaoService::encerrar`): preenche `encerrada_em`. O dispositivo passa a receber 409 `sem_instalacao_ativa`.
- **Trocar o ESP32 da lixeira:** encerra a instalação antiga, cria outra. A lixeira e o histórico ficam.

**Onde está?** `Admin/DispositivoController.php`, `Admin/InstalacaoController.php`, `Services/InstalacaoService.php`, `Policies/DispositivoPolicy.php`, `Policies/InstalacaoPolicy.php`.

### 3.5 Recebimento de telemetria

**O que faz?** Recebe lotes de 1 a 50 medições de um dispositivo, grava as válidas e responde o que aconteceu com cada uma.

**Como funciona?** `POST /api/v1/telemetria`:

1. **Middleware `dispositivo`** (`AutenticarDispositivo`): confere o formato do token, busca o dispositivo pelo id, compara o segredo com o hash, exige dispositivo ativo e **atualiza `ultimo_contato_em`** (`Dispositivo::registrarContato`). Resolve a instalação ativa (sem ela, 409).
2. **`throttle:dispositivo`**: 10 requisições por minuto por dispositivo.
3. **`corpo.json`** (`ExigirCorpoJson`): 415 se não for JSON, 413 se passar de 16 KB, 400 se vazio ou inválido.
4. `TelemetriaRequest` valida o envelope.
5. `TelemetriaService::processar` valida item a item (`prepararItem`), calcula tempo e ocupação, e grava tudo de uma vez.
6. A resposta traz, por item, `aceita`, `duplicada` ou `rejeitada` (com motivo).

**Pontos que valem explicar:**
- **Duplicatas:** a chave é `(instalacao_id, boot_count, sequencia)`. Se o ESP32 reenviar, o banco ignora (`ON CONFLICT DO NOTHING`) e o item volta `duplicada`. O primeiro `recebido_em` é preservado.
- **Estado de ocupação na resposta (`lixeira.estado`):** depois do commit, `TelemetriaService::estadoParaDispositivo()` lê o estado derivado dos alertas abertos da lixeira do dispositivo autenticado (`AlertaService::situacao()`) e o controller o acrescenta à resposta 200 (contrato-telemetria §5.6.1). É só leitura, sem nova regra: a histerese e os limiares continuam sendo do `AlertaService`. O campo é omitido (nunca `normal`) quando o lote só teve `rejeitada`, quando a avaliação dos alertas falhou ou quando a leitura do estado falhou. Usado pelos LEDs do firmware.
- **Ocupação na resposta (`lixeira.ocupacao_pct`, para a OLED):** também depois do commit, `TelemetriaService::ocupacaoParaDispositivo()` devolve a **mesma ocupação operacional do dashboard** (item 3.10): inteiro de 0 a 100 quando confirmada; **`null` explícito** quando desconhecida agora (sem leitura, ou coleta posterior à última medição numa lixeira real); chave omitida só se a leitura do banco falhou (a resposta segue 200). O firmware não calcula nada: só mostra.
- **Temperatura:** `temperatura_c` é opcional, validada entre −55 e 125 °C e gravada com 1 casa decimal; ausente vira `null`. Falha do DS18B20 não impede a leitura de distância.
- **Tempo:** `RegraDeTempo` aceita no máximo 30 dias para trás (dispositivo real) e 5 minutos para frente. O limite vem do **tipo do dispositivo no banco**, nunca do corpo.
- **Concorrência:** a gravação roda numa **transação** que trava a linha do dispositivo e depois a da lixeira (`FOR UPDATE`), sempre nessa ordem.
- **Alertas** são avaliados na mesma transação (item 3.7). Se a avaliação falhar, as leituras ficam gravadas e o erro vai para o log.
- **Eventos pontuais** (`POST /api/v1/eventos`, `EventoController`/`EventoService`): `boot`, `rfid_lido`, `aproximacao_pir`, `tampa_aberta`, `erro_sensor`, `wifi_reconectado`. Só são registrados, exceto **`rfid_lido` com UID válido, que também tenta registrar uma coleta** (Etapa 41): o `EventoService` grava o evento e, na mesma transação, procura o cartão entre os usuários da organização da lixeira e chama o núcleo compartilhado do `ColetaService` (`registrarPorRfid`, mesma janela de 60 s, snapshot e resolução de alertas da coleta manual). A resposta ganha `coleta.resultado` (`registrada`, `duplicada`, `cartao_desconhecido`, `recusada`, `uid_invalido`, `sem_uid`), sem dado pessoal. O UID não é autenticação (contrato-telemetria §6.5.1). O vínculo cartão-usuário é feito pelo comando `renvia:vincular-cartao` (simulação por padrão).

**Onde está?** `Http/Controllers/Api/V1/TelemetriaController.php`, `Http/Requests/Api/V1/TelemetriaRequest.php`, `Services/TelemetriaService.php`, `Services/RegraDeTempo.php`, `Middleware/AutenticarDispositivo.php`.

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

**Onde está?** `Models/Lixeira.php::ocupacaoPara(int $distanciaMm)` é chamado por `TelemetriaService::prepararItem`. A inversa, `Lixeira::distanciaPara()`, serve ao simulador. O peso (`Instalacao::pesoKgPara`) só existe se houver calibração; o MVP mede apenas ocupação.

Teste sem banco: `tests/Unit/CalculoLeituraTest.php`.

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
- O **estado** (Normal/Atenção/Crítico) **não é coluna**: é derivado dos alertas abertos (`ConsultaLixeiras::estado`).

**Fronteira temporal.** Só leituras mais novas que tudo o que já se sabe da lixeira (última leitura fora do lote e última coleta) abrem ou fecham alertas (`AlertaService::fronteira`). Assim, uma leitura antiga reenviada depois de uma queda de rede não reabre alerta encerrado, e uma leitura anterior a uma coleta não recria o alerta que a coleta encerrou. A leitura antiga fica no histórico.

**Exemplo (limiares 70/90/5):** 50 → 75 abre Atenção. 75 → 95 abre Crítico. 95 → 80 fecha Crítico e mantém Atenção. 80 → 60 fecha Atenção.

**Onde está?** `Services/AlertaService.php`:
- `transicoes()` — função pura que decide abrir/fechar (testada em `tests/Unit/AlertaTransicoesTest.php`).
- `avaliar()` — consulta o estado, aplica a fronteira e chama `gravar()`.
- `situacao()` — só leitura, usado pelo simulador.
- `Lixeira::limiaresDeNivel()` — monta abre/fecha a partir da configuração.

**Reconhecer ≠ resolver.** `POST /alertas/{id}/reconhecer` (`ReconhecerAlertaController`, admin e operador) só marca `reconhecido_em`. O alerta só **fecha** por leitura baixa (histerese) ou por **coleta**. Não existe "resolver manualmente".

> `motivo_resolucao = 'manual'` existe no banco apenas para uma regularização administrativa feita uma vez, em manutenção. Nenhuma tela nem rota o produz.

### 3.8 Conectividade

Online/Offline **não é coluna**: é calculado de `dispositivos.ultimo_contato_em` e do intervalo de envio da lixeira.

```
offline  se  agora − ultimo_contato_em  >  3 × intervalo_envio_s
```

Com 900 s (15 min), passa para Offline depois de 45 min sem contato. Sem nenhum contato: **Nunca comunicou**. Sem dispositivo instalado: origem `sem_dispositivo`.

O fator 3 (`ConsultaLixeiras::FATOR_OFFLINE`) tolera uma transmissão perdida sem marcar offline. É uma constante a ajustar depois dos testes com o ESP32 real.

**Onde está?** `ConsultaLixeiras::conectividade()` (testada em `tests/Unit/ConsultaLixeirasTest.php`).

**Se o ESP32 parar de comunicar:** `ultimo_contato_em` deixa de avançar, a lixeira vira Offline na tela e o alerta aberto continua aberto, com a **última** ocupação conhecida. Conectividade e estado de alerta são coisas independentes.

### 3.9 Coletas

**O que faz?** Registra que alguém esvaziou a lixeira, de duas formas: **manual** (qualquer papel da organização, pelo dashboard) ou **por RFID** (o ESP32 lê o cartão e envia o evento `rfid_lido`, item 3.5).

**Como funciona?** `POST /lixeiras/{id}/coletas` → `ColetaController::registrar` → `ColetaService::registrarManual`, numa transação que trava a lixeira:

1. **Deduplicação:** outra coleta da mesma lixeira em ±60 s (`JANELA_DEDUPLICACAO_S`) → devolve a existente (200), sem criar nova.
2. Busca a última leitura até `ocorrida_em` para gravar `ocupacao_antes`. Sem leitura → 422 `sem_leitura`.
3. Insere em `coletas` (origem `manual`).
4. **Resolve os alertas abertos** até aquele instante: `resolvido_em`, `motivo_resolucao = 'coleta'`.

**Coleta por RFID** (`ColetaService::registrarPorRfid`, chamada pelo `EventoService`): evento e coleta na **mesma transação**; só nasce se o UID for válido, estiver cadastrado em usuário **ativo** (admin ou operador) da **mesma organização** da lixeira, e passar das mesmas regras da manual (janela de 60 s, última leitura, sem duas coletas seguidas sem medição). Fica com `origem = rfid`, `evento_id` e o usuário dono do cartão. A resposta do evento traz `coleta.resultado` (`registrada`, `duplicada`, `cartao_desconhecido`, `recusada`…). O UID **não é autenticação** e nunca sai em resposta de API: o histórico mostra o nome do operador, não o cartão. O vínculo cartão-usuário é só pelo comando `php artisan renvia:vincular-cartao` (simulação por padrão). No banco `renvia` há hoje 2 coletas `rfid` na REN-001 (teste físico de 06/12/2026).

Se já existe coleta anterior sem medição nova depois dela: em lixeira simulada grava `ocupacao_antes = 0`; em lixeira real é recusada com 422 `sem_medicao_apos_coleta` (não inventamos valor).

**Onde está?** `Http/Controllers/Api/V1/ColetaController.php`, `Services/ColetaService.php`, `Policies/LixeiraPolicy::registrarColeta`.

**Como explicar?** "A coleta encerra os alertas, mas não cria leitura nova nem mexe no dispositivo. Quem confirma que a lixeira esvaziou, no caso real, é a próxima medição do sensor."

### 3.10 Ocupação operacional (última medição × o que mostramos)

Depois de uma coleta, o último valor do sensor ainda diz, por exemplo, 98 %, mas a lixeira acabou de ser esvaziada. Para não mostrar um número falso, a API devolve `ocupacao_operacional` junto da última leitura.

`ConsultaLixeiras::ocupacaoOperacional()` compara o instante da última **medição** com o da última **coleta**:

| Situação | `base` | `valor_pct` |
|---|---|---|
| Sem leitura | `sem_leitura` | `null` |
| Sem coleta, ou coleta não posterior à medição | `medicao` | a ocupação medida |
| Coleta **posterior** à medição, lixeira **simulada** | `coleta_simulada` | **0** (derivado da coleta, não é medição) |
| Coleta posterior à medição, lixeira **real** (ou sem dispositivo) | `anterior_a_coleta` | `null` ("aguardando confirmação") |

- É **simulada** só se o dispositivo da última medição **e** o instalado hoje são simulados (`coletaSimulada()`).
- Empate de instantes vale a medição. A comparação usa microssegundos no banco.
- Nada disso é gravado: é calculado na saída, sem leitura nova e sem consulta extra.
- Quando chega uma leitura nova depois da coleta, volta a ser `medicao`.

**Quatro coisas distintas:** última leitura do sensor · ocupação operacional · estado (alertas) · conectividade.

### 3.11 Simulador manual

**O que faz?** Deixa o administrador escolher uma lixeira com dispositivo **simulado** e uma porcentagem, e gera **uma leitura** como se viesse do sensor.

**Como funciona?** `POST /simulacao/lixeiras/{id}/leituras` com corpo só `{ "ocupacao_pct": 75 }` → `SimulacaoController::enviar` → `SimulacaoManual::enviar`:

1. Só admin (`SimulacaoRequest`). Limite de 20 por minuto por usuário.
2. **Elegível** = lixeira da organização, com instalação ativa de dispositivo **simulado** e ativo. Dispositivo real nunca entra.
3. Trava o dispositivo, escolhe o horário (agora) e a `sequencia` (MAX + 1). O navegador **não escolhe** `boot_count`, horário, dispositivo ou origem.
4. Converte a porcentagem em distância (`Lixeira::distanciaPara`). Se a altura útil for pequena, o resultado pode ser aproximado (`exata: false`).
5. Envia pelo **mesmo `TelemetriaService::processar`** do ESP32. Por isso valem as mesmas regras: ocupação, duplicatas, alertas, histerese.
6. Recusa (409 `leitura_anterior_a_mais_recente`) se o relógio não passar da última leitura ou coleta da lixeira.

As leituras simuladas usam `boot_count = 2.000.000.000` (`SimulacaoManual::BOOT_COUNT`), um "namespace" que nunca colide com um ESP32 real. A leitura é sempre **acrescentada**; nada do histórico é apagado.

**Onde está?** `Services/SimulacaoManual.php`, `Http/Controllers/Api/V1/SimulacaoController.php`, `Requests/Api/V1/Simulacao/`. Contrato: `docs/api/contrato-simulacao.md`.

**Como explicar?** "O simulador não escreve direto em leituras nem em alertas. Ele chama o mesmo serviço de telemetria do dispositivo, então testa as regras de verdade. Os dados são simulados e identificados como tal."

### 3.12 Consultas do dashboard

Só leitura. Todas por `papel.organizacional` e scope por organização.

| Rota | O que devolve | Código |
|---|---|---|
| `GET /lixeiras` | Lista com origem, conectividade, última leitura, estado, ocupação operacional, coordenadas | `ListarLixeirasController` |
| `GET /lixeiras/{id}` | Detalhe, instalações e alertas abertos | `MostrarLixeiraController` |
| `GET /lixeiras/{id}/leituras` | Histórico paginado, período de até 31 dias | `ListarLeiturasController` |
| `GET /alertas` | Alertas abertos e resolvidos, com filtros | `ListarAlertasController` |
| `GET /lixeiras/{id}/coletas` | Coletas da lixeira | `ColetaController::listar` |

**Como acha a última medição?** `ConsultaLixeiras::ultimasLeituras()` busca, em **uma** consulta para todas as lixeiras, a leitura de maior `medido_em` entre todas as instalações da lixeira. A listagem faz um número fixo de consultas, com 3 ou com 20 lixeiras (travado por `tests/Feature/Api/LixeirasListagemTest.php`, que falha se houver consulta por lixeira).

**REAL × SIMULADO:** `origem` (`real`, `simulado` ou `sem_dispositivo`) é derivada de `dispositivos.tipo` da instalação ativa, sempre texto (nunca `null`). A última leitura traz o `bruto` (distância, RSSI e `temperatura_c`, que pode ser `null`). O dashboard usa a origem para marcar o que é medição física e o que é simulação; nenhuma tela decide isso pelo código da lixeira.

Regras que não mudam: ordenar por `medido_em` (não por `recebido_em`); `ultima_leitura: null` é "sem leitura", nunca 0 %; campos explícitos nos mappers (`LixeiraJson`, `LeituraJson`, `AlertaJson`), então segredos como `token_hash` nunca saem.

### 3.13 Gestão de usuários

- **Criar** (`Admin/UsuarioController::criar`, só admin): quem cadastra **não escolhe a senha**. `GestaoDeUsuarios::criarComSenhaTemporaria` gera uma senha aleatória (`SenhaTemporaria`) e devolve **uma vez**. A conta nasce com `senha_definida_em = NULL`. `papel` e `organizacao_id` não vêm do corpo (422).
- **Primeiro acesso:** o usuário entra com a temporária. O middleware `senha.definida` dá 403 `senha_pendente` em tudo, exceto `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` e `/auth/logout`. `PUT /auth/primeiro-acesso` (`PrimeiroAcessoController`, só nova senha + confirmação) grava a senha pessoal e libera a sessão. Depois disso responde 409.
- **Trocar a própria senha:** `PUT /auth/senha` (exige a atual). Derruba as outras sessões.
- **Redefinir senha de outra pessoa** (`RedefinirSenhaController`, só admin, só na própria organização): gera nova temporária e devolve o alvo ao primeiro acesso. Ninguém redefine a própria por aqui, nem a de superadmin.
- **Último admin:** nunca se rebaixa nem se desativa o último admin ativo da organização (409 `ultimo_admin`, `GestaoDeUsuarios`). Ninguém muda o próprio papel nem se desativa.
- **Administrador inicial:** o superadmin cria a organização e designa **só o primeiro admin** (`AdministracaoInicial`). Depois que esse admin ativa a conta, o superadmin não mexe mais nela (409 `administracao_ativada`).
- **Recuperação excepcional:** se nenhum admin consegue entrar, quem administra o servidor roda `php artisan renvia:recuperar-acesso-admin <organizacao> <email> --motivo="..."` (`Console/Commands/RecuperarAcessoAdmin.php`). O comando só atua sobre admin **existente**, pede confirmação, registra o motivo no log (sem a senha) e imprime a senha temporária uma vez. Não existe rota de API para isso.

---

## 4. Fluxos completos

### 4.1 Uma leitura chega e aparece no dashboard
```
ESP32/simulador → POST /telemetria
  → AutenticarDispositivo (token ok, ultimo_contato_em atualizado)
  → TelemetriaService: valida, Lixeira::ocupacaoPara(), INSERT em leituras (idempotente)
  → AlertaService::avaliar (mesma transação)
React (a cada 30 s) → GET /lixeiras → ConsultaLixeiras (última leitura + alertas + conectividade)
  → a tela mostra ocupação, estado e Online
```

### 4.2 Uma ocupação gera um alerta
Leitura 50 → 75 %: `transicoes()` vê `75 ≥ 70` e `nivel_atencao` fechado → `gravar()` insere em `alertas` (`aberto_em` = `medido_em` da leitura, `valor_disparo` = 75, `leitura_abertura_id`). `GET /lixeiras` passa a mostrar estado **Atenção** e a lixeira entra nas prioridades do mapa.

### 4.3 Uma coleta atualiza a situação
`POST /lixeiras/{id}/coletas` → `ColetaService::registrarManual` → INSERT em `coletas` + UPDATE dos alertas abertos (`motivo_resolucao = 'coleta'`). Na consulta seguinte: estado volta a Normal; a ocupação operacional vira 0 % (simulada) ou "aguardando confirmação" (real) até a próxima leitura.

### 4.4 Um login libera as telas
`csrf-cookie` → `POST /auth/login` → sessão → `GET /auth/me` devolve papel, organização e `precisa_trocar_senha`. O React monta o menu do papel e, se a senha estiver pendente, leva a `/primeiro-acesso`. Cada pedido seguinte passa por `auth:sanctum` → `usuario.ativo` → `senha.definida` → `papel.organizacional`.

---

## 5. Perguntas prováveis dos professores

**Como uma leitura chega ao banco?**
O dispositivo manda `POST /api/v1/telemetria` com token. `AutenticarDispositivo` autentica, `TelemetriaService::processar` valida e calcula, e grava em `leituras` com `INSERT ... ON CONFLICT DO NOTHING`. Demonstração: simulador manual → `leituras` no pgAdmin.

**Como a ocupação é calculada?**
`Lixeira::ocupacaoPara()`: `(altura útil − distância) ÷ (altura útil − zona morta) × 100`, arredondada e limitada a 0–100.

**Como um alerta é gerado?**
`AlertaService::transicoes()` compara a ocupação com o limiar da lixeira (70/90) e a histerese (5). Uma leitura basta.

**Por que a histerese?**
Para o alerta não ficar abrindo e fechando quando a ocupação oscila perto do limite.

**Como uma coleta altera a situação?**
`ColetaService` grava a coleta e fecha os alertas abertos. A ocupação operacional (`ConsultaLixeiras::ocupacaoOperacional`) passa a 0 % se for simulada, ou "aguardando confirmação" se for real.

**Como os usuários são autenticados?**
Sanctum em modo SPA: login cria sessão em cookie HttpOnly. `LoginController`, `GarantirAcessoAtivo`.

**Como as permissões são aplicadas?**
Middleware (`papel.organizacional`), scope `visivelPara` e Policies. Outra organização → 404; papel errado → 403.

**Por que o operador não vê Dispositivos?**
`DispositivoPolicy` exige admin. O React também esconde o item, mas o 403 do Laravel é o que vale.

**Como evitam registros duplicados?**
Leituras: chave única `(instalacao_id, boot_count, sequencia)`. Coletas: janela de 60 s. Instalações: índices únicos parciais no banco.

**O que acontece se o ESP32 parar de comunicar?**
Fica Offline depois de 3 × o intervalo de envio. Alertas abertos continuam, com a última ocupação conhecida.

**O ESP32 já envia dados reais ao Laravel?**
Sim. O ESP32-001 (dispositivo `real`, firmware 0.2.0) envia a telemetria à API, e o banco tem centenas de leituras reais da REN-001 (564 em 07/12/2026, 467 com temperatura). A prova documentada é o relatório de 30/11 e o adendo de envio periódico (`RenVia-backups`, fora do Git). Quem lê o banco deve filtrar `dispositivos.tipo = 'real'` para separar o dado físico do simulado. Detalhes do lado do ESP32 em `docs/arquitetura-firmware.md`.

**Por que o simulador não escreve direto no banco?**
Para exercitar as mesmas regras do dispositivo real: `SimulacaoManual` chama `TelemetriaService`.

**O que é `senha.definida`?**
Middleware que impede quem ainda usa a senha temporária de acessar o sistema antes de criar a própria.

**Como o administrador recupera o acesso se esquecer a senha?**
Outro admin da organização redefine. Se nenhum consegue, `php artisan renvia:recuperar-acesso-admin` (executado por quem administra o servidor).

---

## 6. Testes

PHPUnit (não Pest), em PostgreSQL (`renvia_test`, nunca o banco `renvia`). A suíte atual tem **950 testes** passando (conferido em 07/12/2026). Mapa rápido:

| Assunto | Arquivos |
|---|---|
| Telemetria | `tests/Feature/Api/TelemetriaApiTest.php`, `TelemetriaServiceTest.php` |
| Alertas | `tests/Unit/AlertaTransicoesTest.php`, `tests/Feature/AlertaServiceTest.php` |
| Ocupação, conectividade | `tests/Unit/CalculoLeituraTest.php`, `ConsultaLixeirasTest.php`, `tests/Feature/Api/OcupacaoOperacionalTest.php` |
| Permissões e isolamento | `tests/Feature/Auth/`, `tests/Feature/Admin/DispositivosAdminTest.php`, `ArquiteturaRotasTest.php` |
| Coletas | `tests/Feature/Api/ColetasTest.php` |
| Simulador | `tests/Feature/Simulacao/` |
| Recuperação de admin | `tests/Feature/Console/RecuperarAcessoAdminTest.php` |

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
