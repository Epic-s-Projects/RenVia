# RenVia — Arquitetura do backend

Guia para quem vai estudar, manter ou **defender** o backend (`RenVia/backend/`) e não acompanhou a construção. Pressupõe pouca familiaridade com Laravel e usa exemplos reais do código.

**Como ler.** Quem tem pouco tempo: leia a [seção 1](#1-visão-geral), a [seção 9](#9-telemetria-do-esp32-ao-banco) (o caminho de uma leitura) e a [seção 19](#19-decisões-arquiteturais-e-justificativas-técnicas) (por que cada escolha foi feita). Quem vai mexer no código: a [seção 3](#3-pasta-por-pasta) diz o que cada arquivo faz, quem o chama e quando abri-lo, e a [seção 20](#20-glossário-de-arquivos) é um índice rápido. Quem vai ser arguido: as seções [21](#21-glossário-técnico) e [22](#22-perguntas-que-o-professor-pode-fazer).

**Rótulos usados no texto.** Para não misturar fato com opinião, afirmações importantes vêm marcadas:

| Rótulo | Significa |
|---|---|
| **Implementado** | Comportamento visto no código (o arquivo é citado). |
| **Decisão documentada** | Registrada pela equipe em `CLAUDE.md`, nos contratos (`docs/api/`) ou nos comentários do código. A fonte é citada. |
| **Justificativa técnica inferida** | Por que a escolha faz sentido tecnicamente. Não é um registro de reunião nem de discussão histórica. |
| **Limitação conhecida** | Algo que o sistema não faz ou faz de forma parcial, sem solução hoje. |
| **Futuro** | Não existe no código. |

**Este documento não repete o que já está escrito em outro lugar.** Ele remete a:

- `docs/api/contrato-telemetria.md`: o formato exato da API dos dispositivos (chamado de **contrato de telemetria**), tabela de erros e decisões de protocolo.
- `docs/api/contrato-usuarios.md`, `contrato-consultas.md`, `contrato-administracao.md` e `contrato-simulacao.md`: o formato das rotas de usuário, das consultas do dashboard, das rotas administrativas e do simulador manual.
- `CLAUDE.md` (raiz): as regras do projeto e as decisões já tomadas.
- `database/*.sql` (raiz do repositório): os scripts SQL, **fonte de verdade** da modelagem.
- `docs/arquitetura-frontend.md`: a outra parte do sistema (React), documentada à parte.

**Estado do documento.** Escrito na Etapa 15 e revisado por completo na **Etapa 31, em 2026-11-19**, conferido contra o código do `main` nessa data. Descreve o backend com: telemetria e eventos de dispositivo; alertas de nível (`nivel_atencao` e `nivel_critico`); coletas manuais; consultas do dashboard; APIs administrativas (lixeiras, dispositivos, instalações, usuários, organizações); autenticação de usuários por sessão (Sanctum SPA); superadmin institucional e primeiro acesso seguro (Etapas 24 e 27); simulador manual do dashboard (Etapa 30). Não existem no código: os alertas `temperatura_anomala` e `dispositivo_silencioso` (o banco já aceita os tipos, nenhum código os gera), coletas das origens `rfid` e `inferida`, e qualquer rota que apague registros. A Etapa 31 (prioridades e ligação indicativa no mapa) é **só frontend** e não alterou o backend. A **Etapa 32** removeu o simulador externo em Python e o comando `renvia:provisionar-simulados` (ver `CLAUDE.md` §10.1): o que ficou foi o simulador manual do dashboard. Onde um conceito é descrito mas ainda não existe, o texto avisa. O frontend não é descrito aqui: ver o documento citado acima.

**Estado do hardware e do firmware (leia antes dos fluxos).**

| Situação | O que existe hoje |
|---|---|
| **Implementado** | A API de telemetria, os alertas, o dashboard e o simulador manual do dashboard. O simulador externo em Python foi removido (Etapa 32). |
| **Firmware real** | `firmware/src/main.cpp` (156 linhas): conecta ao Wi-Fi, mede a distância com o HC-SR04 a cada segundo e mostra o valor no display OLED. **Ainda não envia nada à API:** não monta JSON, não usa HTTP, não guarda `boot_count` na NVS e não mantém fila de reenvio. |
| **Simulado** | Tudo o que hoje chega à API vem dos simuladores. Leituras simuladas são sintéticas, não medições físicas. |
| **Futuro** | A integração ESP32 → HTTP/JSON descrita no contrato de telemetria (comportamento esperado do firmware: NVS, fila, reenvio) é **especificação**, ainda sem implementação em firmware. |
| **Limitação conhecida** | A fórmula de ocupação, o `FATOR_OFFLINE` e a estratégia de relógio do ESP32 (`CLAUDE.md` §11.3) só poderão ser validados quando o hardware real enviar dados. |

Onde este documento diz "o ESP32 envia", leia como o **contrato** que o firmware deverá cumprir, exercitado hoje pelos simuladores.

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Organização de pastas](#2-organização-de-pastas)
3. [Pasta por pasta](#3-pasta-por-pasta)
   - [`app/Models/`](#appmodels)
   - [`app/Http/Controllers/`](#apphttpcontrollers)
   - [`app/Http/Middleware/`](#apphttpmiddleware)
   - [`app/Http/Requests/`](#apphttprequests)
   - [`app/Http/Respostas/`](#apphttprespostas)
   - [`app/Policies/`](#apppolicies)
   - [`app/Services/`](#appservices)
   - [`app/Rules/` e `app/Exceptions/`](#apprules-e-appexceptions)
   - [`app/Console/Commands/`](#appconsolecommands)
   - [`app/Providers/`](#appproviders)
   - [`bootstrap/app.php`](#bootstrapappphp)
   - [`routes/`](#routes)
   - [`config/`](#config)
   - [`database/migrations/` e `database/seeders/`](#databasemigrations-e-databaseseeders)
   - [`tests/` e `scripts/`](#tests-e-scripts)
4. [Autenticação](#4-autenticação)
5. [Autorização e isolamento por organização](#5-autorização-e-isolamento-por-organização)
6. [Organizações e usuários](#6-organizações-e-usuários)
7. [Lixeiras e dispositivos](#7-lixeiras-e-dispositivos)
8. [Instalações](#8-instalações)
9. [Telemetria: do ESP32 ao banco](#9-telemetria-do-esp32-ao-banco)
10. [Leituras, dados brutos e ocupação](#10-leituras-dados-brutos-e-ocupação)
11. [Alertas, histerese e coletas](#11-alertas-histerese-e-coletas)
12. [Conectividade e estado da lixeira](#12-conectividade-e-estado-da-lixeira)
13. [Simulador manual e dispositivos simulados](#13-simulador-manual-e-dispositivos-simulados)
14. [Histórico e consultas do dashboard](#14-histórico-e-consultas-do-dashboard)
15. [A API: rotas, erros e respostas](#15-a-api-rotas-erros-e-respostas)
16. [Banco de dados](#16-banco-de-dados)
17. [Testes e scripts de verificação](#17-testes-e-scripts-de-verificação)
18. [Fluxos passo a passo](#18-fluxos-passo-a-passo)
19. [Decisões arquiteturais e justificativas técnicas](#19-decisões-arquiteturais-e-justificativas-técnicas)
20. [Glossário de arquivos](#20-glossário-de-arquivos)
21. [Glossário técnico](#21-glossário-técnico)
22. [Perguntas que o professor pode fazer](#22-perguntas-que-o-professor-pode-fazer)
23. [Coisas que surpreendem](#23-coisas-que-surpreendem)
24. [Observações encontradas durante a documentação](#24-observações-encontradas-durante-a-documentação)

---

## 1. Visão geral

### O que o backend faz

O backend é uma **API REST em Laravel** (PHP) sobre **PostgreSQL**. Ele existe para três coisas:

1. **Receber telemetria** de dispositivos (ESP32 com sensor ultrassônico HC-SR04, ou o simulador) e transformá-la em dado confiável: valida, calcula a ocupação, grava sem duplicar e abre ou fecha alertas.
2. **Servir o dashboard** (React) com o que ele precisa: lixeiras, última leitura, estado, conectividade, histórico, alertas, coletas.
3. **Administrar o cadastro** e o acesso: organizações, usuários, lixeiras, dispositivos, instalações, tokens, o simulador manual.

A cadeia completa do projeto (**Decisão documentada**, `CLAUDE.md` §2):

```
Sensor HC-SR04 → ESP32 → Wi-Fi → HTTP/JSON → Laravel REST API → PostgreSQL → React → Dashboard
```

### As camadas

Uma requisição atravessa camadas com responsabilidades separadas. A regra de ouro: **cada camada faz uma coisa**, e a regra de negócio mora na penúltima.

```
  Cliente (ESP32 ou navegador React)
        │  HTTP/JSON
        ▼
  routes/api.php            decide QUAL controller atende e QUAIS middlewares vêm antes
        ▼
  Middleware                autenticação, throttle, tipo do corpo, papel, senha definida
        ▼
  Form Request              valida o formato do que chegou (422) e, às vezes, o papel (403)
        ▼
  Controller                recebe, delega, formata a resposta; NÃO decide regra de negócio
        ▼
  Service                   a regra de negócio (telemetria, alertas, coletas, usuários...)
        ▼
  Model / DB::table         acesso ao PostgreSQL (Eloquent ou query builder)
        ▼
  PostgreSQL                CHECKs, UNIQUEs, índices parciais, FKs: a última linha de defesa
```

Dois elementos "transversais": a **Policy** (pergunta "este usuário pode fazer isto neste registro?") e o **scope `visivelPara`** (pergunta "este registro existe para este usuário?"). Ambos são explicados na [seção 5](#5-autorização-e-isolamento-por-organização). O **`ErroApi`** garante que todo erro da API saia no mesmo formato JSON (seção [15](#15-a-api-rotas-erros-e-respostas)).

### Dois mundos de autenticação que não se misturam

**Implementado** (`routes/api.php`, `app/Providers/AppServiceProvider.php`):

| | Dispositivos (ESP32) | Usuários (dashboard React) |
|---|---|---|
| Credencial | Token `Bearer <id>.<segredo>`; o banco guarda só o hash bcrypt | Sessão por cookie `HttpOnly`, criada no login |
| Quem confere | Middleware próprio `AutenticarDispositivo` (alias `dispositivo`) | `auth:sanctum` do Laravel Sanctum, no modo SPA |
| CSRF | Não se aplica (não há cookie) | Sim, via `/sanctum/csrf-cookie` e cabeçalho `X-XSRF-TOKEN` |
| Rotas | `/dispositivo`, `/telemetria`, `/eventos` | todas as demais (exceto `/health` e `/auth/login`, públicas) |

O Sanctum **não** é usado no modo token: não existe a tabela `personal_access_tokens`, o Model `Usuario` não usa `HasApiTokens`, e a busca de token Bearer do Sanctum está desligada. Os detalhes estão na [seção 4](#4-autenticação).

### O que está fora do backend

- **Simulador externo em Python: removido (Etapa 32).** Existiu em `RenVia/simulador/` e enviava leituras sintéticas por **esta mesma API pública**. O código continua no histórico do Git, e os dados que ele gerou permanecem no banco como leituras de dispositivos `simulado` (`CLAUDE.md` §10.1). Para testar sem hardware, use o simulador manual do dashboard (seção 13).
- `RenVia/frontend/` (React + Vite + TypeScript): o dashboard. Ver `docs/arquitetura-frontend.md`.
- `RenVia/firmware/`: código do ESP32 (PlatformIO). Fora do escopo deste documento.

### Números do código (conferidos por `git ls-files` e `grep`, sem executar nada)

| O que | Quantidade |
|---|---|
| Rotas em `routes/api.php` (travadas por inventário em `ArquiteturaRotasTest`) | 50 |
| Controllers em `app/Http/Controllers/Api/V1/` (fora a classe-base) | 23: 12 na raiz, 5 em `Auth/`, 6 em `Admin/` (ver [seção 3](#apphttpcontrollers)) |
| Services em `app/Services/` | 12 |
| Middlewares próprios em `app/Http/Middleware/` | 5 |
| Models | 9 (um por tabela) + 2 traits em `Concerns/` |
| Policies | 6 |
| Migrations | 10 (9 tabelas + `senha_definida_em`) |
| Métodos de teste (contagem estática de `function test_` e `#[Test]`) | cerca de 530 |

---

## 2. Organização de pastas

Há **duas pastas `database/`**, e a confusão é comum (**Decisão documentada**, `CLAUDE.md` §3):

- `RenVia/database/`: os **9 scripts SQL** (`01_organizacoes.sql` a `09_coletas.sql`). São a **fonte de verdade** da modelagem.
- `RenVia/backend/database/`: a pasta padrão do Laravel, com **migrations** e **seeders**. As migrations são traduções fiéis dos scripts.

Nunca unir as duas. O repositório Git é um só, na raiz.

```
RenVia/
├── backend/                  API Laravel (este documento)
│   ├── app/
│   │   ├── Console/Commands/     comandos artisan próprios (simulados, recuperação de admin)
│   │   ├── Exceptions/           ErroDeSimulacao
│   │   ├── Http/
│   │   │   ├── Controllers/Api/V1/   controllers (raiz, Admin/, Auth/)
│   │   │   ├── Middleware/           5 middlewares próprios
│   │   │   ├── Requests/Api/V1/      Form Requests (raiz, Admin/, Auth/, Simulacao/)
│   │   │   └── Respostas/            ErroApi e os "mappers" JSON (pasta nossa, não do Laravel)
│   │   ├── Models/                   9 Models + Concerns/ (isolamento por organização)
│   │   ├── Policies/                 6 Policies
│   │   ├── Providers/                AppServiceProvider
│   │   ├── Rules/                    regra de validação Cnpj
│   │   └── Services/                 12 Services: a regra de negócio
│   ├── bootstrap/app.php         montagem do Laravel: aliases de middleware, exceções
│   ├── config/                   configuração (sanctum, cors, auth, session, database...)
│   ├── database/                 migrations e seeders do Laravel
│   ├── routes/                   api.php (toda a API), web.php e console.php (scaffold)
│   ├── scripts/                  ferramentas nossas: validacao/, fumaca/, alertas/, demonstracao/
│   └── tests/                    Feature/ e Unit/ (PHPUnit, em PostgreSQL)
├── database/                 scripts SQL (fonte de verdade)
├── docs/                     documentação (esta, contratos em docs/api/)
├── firmware/                 ESP32
├── frontend/                 React
└── CLAUDE.md                 contexto e decisões do projeto
```

**Por que `Api/V1/`:** a pasta acompanha a versão `/api/v1` das URLs (**Justificativa técnica inferida**: permite uma futura `V2` sem quebrar clientes já em campo, como um ESP32 instalado).

---

## 3. Pasta por pasta

Os caminhos são relativos a `RenVia/backend/`. Para cada pasta: o que é no Laravel, o que o RenVia colocou, e uma tabela com **responsabilidade, quem chama, o que usa e quando mexer**. As regras de negócio em profundidade ficam nas seções 4 a 14.

### `app/Models/`

**O que é.** Um *Model* representa **uma tabela**. O Laravel usa o **Eloquent**, que transforma linhas em objetos: `Lixeira::find(1)` devolve um objeto com `$lixeira->codigo`, e `$lixeira->instalacoes` devolve as instalações dela. Cada Model declara `$table` (sem isso o Laravel deduziria o plural em inglês e erraria `Instalacao` → `instalacaos`), `$fillable` (colunas graváveis em massa), `casts()` e os relacionamentos.

**O que o RenVia colocou.** Um Model por tabela, nove no total, traduzindo os scripts SQL.

| Model | Tabela | Relacionamentos | Notas |
|---|---|---|---|
| `Organizacao` | `organizacoes` | tem muitos `usuarios`, `lixeiras`, `dispositivos` | Raiz do isolamento. **Não** usa o trait de isolamento (quem decide o acesso a ela é a `OrganizacaoPolicy`). |
| `Usuario` | `usuarios` | pertence a `organizacao`; tem muitas `coletas` | Estende `Authenticatable`. `password` com cast `hashed` e em `$hidden`. "Lembrar-me" desligado (`$rememberTokenName = ''`). `temAcessoAtivo()`, `precisaTrocarSenha()`, `ehSuperadmin()`, `ehAdmin()`. Usa `IsoladoPorOrganizacao`. |
| `Lixeira` | `lixeiras` | pertence a `organizacao`; tem muitas `instalacoes`, `alertas`, `coletas` | Guarda as fórmulas: `ocupacaoPara()`, `distanciaPara()` (inversa), `limiaresDeNivel()`, `errosDeConfiguracao()`, `resolucaoPct()`. Constante `PADROES`. Usa `IsoladoPorOrganizacao`. |
| `Dispositivo` | `dispositivos` | pertence a `organizacao`; tem muitas `instalacoes` | `token_hash` em `$hidden`. `registrarContato()` (atualiza `ultimo_contato_em` sem tocar `updated_at`). Online/offline **não é coluna**. Usa `IsoladoPorOrganizacao`. |
| `Instalacao` | `instalacoes` | pertence a `dispositivo` e `lixeira`; tem muitas `leituras`, `eventos` | `pesoKgPara()`, escopo `ativa()` (= `encerrada_em IS NULL`). Usa `IsoladoPorLixeira`. |
| `Leitura` | `leituras` | pertence a `instalacao`; tem muitos `alertas` | `$timestamps = false` (registro imutável). Tem seu próprio `scopeVisivelPara` (via instalação). |
| `Alerta` | `alertas` | pertence a `lixeira` e a `leituraAbertura` | Escopo `aberto()` (= `resolvido_em IS NULL`). Usa `IsoladoPorLixeira`. |
| `Evento` | `eventos` | pertence a `instalacao`; tem **um** `coleta` | `$timestamps = false`. `payload` com cast `array`. |
| `Coleta` | `coletas` | pertence a `lixeira`, `usuario`, `evento` | `usuario` e `evento` podem ser nulos (coleta inferida ou manual sem evento). |

**Pontos de atenção:**

- **Escopos** (`scopeAtiva`, `scopeAberto`, `scopeVisivelPara`): atalhos de consulta chamados sem o prefixo. `Instalacao::ativa()->get()` equivale a `WHERE encerrada_em IS NULL`.
- **`$timestamps = false` em `Leitura` e `Evento`:** o Eloquent costuma gerir `created_at` e `updated_at`; essas tabelas não têm as colunas.
- **Nomes de coluna em português** (`codigo`, `ocupacao_pct`, `encerrada_em`). Exceção: a coluna do nome do usuário é `name`, e não `nome`.
- **Nem todo acesso passa pelo Eloquent.** Os Services `TelemetriaService`, `AlertaService`, `ColetaService`, `EventoService` e `InstalacaoService` gravam por `DB::table()` (query builder), para controlar o formato dos instantes (texto ISO com `Z` e microssegundos; ver [seção 16](#16-banco-de-dados)).

#### Os traits de isolamento: `Concerns/`

| Arquivo | Usado por | O que faz |
|---|---|---|
| `IsoladoPorOrganizacao.php` | `Usuario`, `Lixeira`, `Dispositivo` (as tabelas com `organizacao_id`) | `scopeVisivelPara($usuario)`: superadmin → `WHERE false`; admin/operador → `WHERE organizacao_id = <a dele>`; não superadmin sem organização → `LogicException`. |
| `IsoladoPorLixeira.php` | `Instalacao`, `Alerta` (e, indiretamente, `Leitura`) | `scopeVisivelPara`: **delega** a `Lixeira::visivelPara()`, para que a regra do papel fique em um lugar só. |

Quem chama: todo controller de usuário que busca um registro (`Lixeira::visivelPara($request->user())->findOrFail($id)`). Quando mexer: ao criar um Model novo com `organizacao_id` ou `lixeira_id`, ou ao mudar a regra do que cada papel enxerga. Explicação completa na [seção 5](#5-autorização-e-isolamento-por-organização).

#### Os métodos de cálculo (funções puras)

Dependem só dos dados do próprio Model e não consultam o banco. Por isso são testadas sem banco (`tests/Unit/CalculoLeituraTest.php`, `AlertaTransicoesTest.php`, `SimulacaoConversaoTest.php`). A [seção 10](#10-leituras-dados-brutos-e-ocupação) explica as fórmulas.

| Método | Em | Quem chama |
|---|---|---|
| `ocupacaoPara(int $distanciaMm): int` | `Lixeira` | `TelemetriaService::prepararItem()`, `Lixeira::ocupacaoExataPara()` |
| `distanciaPara(int $ocupacaoPct): int` | `Lixeira` | `SimulacaoManual::enviar()` |
| `limiaresDeNivel(): array` | `Lixeira` | `AlertaService::avaliar()`, `transicoes()` e `situacao()` |
| `errosDeConfiguracao(array): array` | `Lixeira` | controllers administrativos de lixeira (422 em vez de 500 do CHECK) |
| `pesoKgPara(?int $pesoRaw): ?string` | `Instalacao` | `TelemetriaService::prepararItem()` |

---

### `app/Http/Controllers/`

**O que é.** O controller é o ponto onde a rota "entrega" a requisição. A função dele é **receber, chamar quem sabe fazer o trabalho e devolver a resposta**. Regra de negócio dentro do controller só se testa por HTTP; por isso ela vive nos Services.

**Como são os nossos.** A maioria é **invocável** (um único método `__invoke`; a rota fica `Route::get('/health', HealthController::class)`). Os administrativos (`Admin/`), o `ColetaController` e o `SimulacaoController` agrupam vários métodos (`listar`, `criar`, `atualizar`...).

Tudo em `app/Http/Controllers/Api/V1/`.

**Dispositivo** (autenticados pelo token; leem `$request->attributes->get('dispositivo')` e `->get('instalacao')`, **não** `$request->user()`):

| Arquivo | Rota | Faz | Usa |
|---|---|---|---|
| `HealthController` | `GET /health` | Responde `{"status":"ok"}`. Público; não consulta o banco. | — |
| `DispositivoController` | `GET /dispositivo` | Diagnóstico: "o token funciona e o dispositivo está vinculado à lixeira X". Devolve só o que o middleware já descobriu. | — |
| `TelemetriaController` | `POST /telemetria` | Delega ao `TelemetriaService`, monta a resposta (`resumo`, `resultados`, `configuracao.intervalo_envio_s`, `recebido_em`). 200 mesmo com itens `duplicada`/`rejeitada`. | `TelemetriaRequest`, `TelemetriaService` |
| `EventoController` | `POST /eventos` | Um evento pontual por requisição; 201, ou 422 `tempo_invalido`. | `EventoRequest`, `EventoService` |

**Autenticação de usuário** (`Auth/`):

| Arquivo | Rota | Faz |
|---|---|---|
| `LoginController` | `POST /auth/login` | `attemptWhen` (senha certa **e** usuário/organização ativos), `session()->regenerate()`. Toda falha dá a mesma resposta. Sem sessão (origem fora de `SANCTUM_STATEFUL_DOMAINS`) responde 403 com aviso. |
| `LogoutController` | `POST /auth/logout` | Encerra a sessão e troca o token CSRF. |
| `UsuarioAtualController` | `GET /auth/me` | Devolve o usuário logado (inclui `precisa_trocar_senha`). |
| `AlterarPropriaSenhaController` | `PUT /auth/senha` | Troca da própria senha (exige a atual). Conclui o primeiro acesso se for a temporária. |
| `PrimeiroAcessoController` | `PUT /auth/primeiro-acesso` | Conta pendente define a senha pessoal só com nova + confirmação (Etapa 27). 409 depois. |

**Consultas do dashboard** (só `GET`, `papel.organizacional`):

| Arquivo | Rota | Faz |
|---|---|---|
| `ListarLixeirasController` | `GET /lixeiras` | A primeira tela: lixeiras com origem, dispositivo, conectividade, última leitura, estado e coordenadas. Filtros `estado`, `origem`, `ativo`. 6 consultas SQL por requisição, qualquer que seja o tamanho da página. |
| `MostrarLixeiraController` | `GET /lixeiras/{id}` | Detalhe: cadastro, geometria, limiares, instalações, última leitura, alertas abertos. Scope (404) e Policy (403). |
| `ListarLeiturasController` | `GET /lixeiras/{id}/leituras` | Histórico paginado de **todas** as instalações da lixeira, ordenado por `medido_em`. Período `[de, ate)` de no máximo 31 dias. |
| `ListarAlertasController` | `GET /alertas` | Episódios abertos e resolvidos, com filtros. |

**Operação** (qualquer papel organizacional, salvo indicação):

| Arquivo | Rota | Faz |
|---|---|---|
| `ReconhecerAlertaController` | `POST /alertas/{id}/reconhecer` | Marca `reconhecido_em` (o primeiro vence). **Não resolve** o alerta. 409 se já resolvido. |
| `ColetaController` | `GET`/`POST /lixeiras/{id}/coletas` | Histórico de coletas; registra coleta **manual** via `ColetaService`. |
| `RedefinirSenhaController` | `PUT /usuarios/{id}/senha` | Redefinição administrativa (só admin): gera senha temporária. |
| `SimulacaoController` | `GET /simulacao/lixeiras`, `GET /simulacao/lixeiras/{id}`, `POST /simulacao/lixeiras/{id}/leituras` | Simulador manual do dashboard (só admin). Converte `ErroDeSimulacao` em resposta de erro. |

**Administração** (`Admin/`; admin da organização, exceto organizações, que são só do superadmin):

| Arquivo | Faz |
|---|---|
| `LixeiraController` | Criar, atualizar (`PATCH`), ativar, desativar lixeira. Bloqueia mudança de `altura_util_mm`/`zona_morta_mm` quando há leituras (409 `geometria_com_leituras`). |
| `DispositivoController` | Listar, mostrar, criar (com credencial), atualizar, ativar/desativar, rotacionar token. **Não confundir** com o `DispositivoController` da raiz (o `GET /dispositivo` do próprio dispositivo). |
| `InstalacaoController` | Criar, mostrar, encerrar instalação; listar as instalações de uma lixeira. |
| `UsuarioController` | Listar, mostrar, criar (com senha temporária), atualizar, ativar/desativar usuários da própria organização. |
| `OrganizacaoController` | Listar, mostrar, criar, atualizar, ativar/desativar organizações (só superadmin). |
| `AdministradorInicialController` | Designar, corrigir e-mail e reemitir senha do **administrador inicial** de uma organização (só superadmin; só antes da ativação). |

O `Controller.php` (classe-base, vazia) vem do Laravel.

**Como todos os controllers de usuário buscam um registro** (padrão repetido, **Implementado**): `Modelo::visivelPara($request->user())->findOrFail($id)` → `Gate::authorize('acao', $registro)` → delegar ao Service. **Sem route-model binding** de propósito: o binding automático buscaria o registro **sem** o scope e vazaria a existência do id.

---

### `app/Http/Middleware/`

**O que é.** Uma camada que a requisição atravessa **antes** do controller. Cada camada **ou** chama `$next($request)` (deixa passar) **ou** devolve uma resposta direta (barra). São registrados com um **alias** em `bootstrap/app.php` e citados nas rotas. Os middlewares do Sanctum (`EnsureFrontendRequestsAreStateful`, `auth:sanctum`) vêm do pacote; não estão nesta pasta.

**O que o RenVia colocou: cinco.**

| Arquivo (alias) | Aplicado a | Responsabilidade | Resposta quando barra |
|---|---|---|---|
| `AutenticarDispositivo` (`dispositivo`) | `/dispositivo`, `/telemetria`, `/eventos` | Autentica o token `Bearer <id>.<segredo>`, exige dispositivo ativo, registra `ultimo_contato_em`, descobre a instalação ativa | 401 `nao_autenticado`, 403 `dispositivo_inativo`, 409 `sem_instalacao_ativa` |
| `ExigirCorpoJson` (`corpo.json`) | `POST /telemetria`, `POST /eventos` | Confere `Content-Type`, tamanho (16 KB) e sintaxe do JSON | 415, 413, 400 |
| `GarantirAcessoAtivo` (`usuario.ativo`) | toda rota de usuário depois do login | A cada requisição, confere usuário e organização ativos; senão encerra a sessão | 401 `nao_autenticado` |
| `ExigirSenhaDefinida` (`senha.definida`) | toda rota de usuário **exceto** `/auth/logout`, `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` | Enquanto `senha_definida_em` é `NULL`, barra | 403 `senha_pendente` |
| `ExigirPapelOrganizacional` (`papel.organizacional`) | rotas operacionais e de usuários (não as de organização) | Barra o superadmin antes de qualquer busca | 403 `acesso_negado` |

#### `AutenticarDispositivo` em detalhe

Implementa a autenticação do ESP32/simulador (contrato de telemetria §2). Em ordem:

1. Confere o formato `Bearer <id>.<segredo>` por regex: o id é inteiro positivo de até 18 dígitos e o segredo tem exatamente 43 caracteres base64url. Recusar outro formato aqui evita rodar bcrypt (lento de propósito) sobre lixo.
2. Busca o dispositivo **pela chave primária** (`Dispositivo::find`): bcrypt não é pesquisável, então varrer a tabela testando senha em cada linha seria inviável. É o motivo de o token ser `<id>.<segredo>` e não só um segredo.
3. `Hash::check()` do segredo contra `token_hash`. O banco guarda **só o hash**, nunca o token em claro.
4. `ativo = false` → 403.
5. `registrarContato()`: atualiza `ultimo_contato_em` com o `now()` do **PostgreSQL**, por `toBase()->update(...)` (sem tocar `updated_at`, porque "o dispositivo falou comigo" não é uma alteração de cadastro).
6. Procura a instalação ativa; sem ela → 409.
7. Deixa dispositivo e instalação em `$request->attributes`.

As quatro causas de 401 (cabeçalho ausente, formato errado, id inexistente, segredo errado) dão **resposta idêntica**, para não revelar se o id existe. **Limitação conhecida** (comentário no arquivo e contrato §2.4): id inexistente responde mais rápido que segredo errado (sem bcrypt), então o tempo de resposta revela se o id existe. Não foi mitigado de propósito: o id não é segredo, e um bcrypt fictício em toda requisição anônima abriria uma superfície de negação de serviço enquanto não há rate limit por IP.

#### A ordem dos middlewares importa

- **Rotas de usuário** (`routes/api.php`): `EnsureFrontendRequestsAreStateful` → `auth:sanctum` → `usuario.ativo` → `senha.definida` → `papel.organizacional` (as quatro rotas do primeiro acesso ficam antes de `senha.definida`).
- **Rotas de dispositivo**: `dispositivo` → `throttle:dispositivo` → `corpo.json`. O `bootstrap/app.php` tem uma linha extra (`prependToPriorityList`) que **não deve ser removida**: sem ela o Laravel reordena o throttle para *antes* da autenticação (ele mantém uma lista interna de prioridade) e o limite por dispositivo deixaria de funcionar, porque o dispositivo ainda não seria conhecido.

**Como estudar:** abra `AutenticarDispositivo.php` (88 linhas, comentado), depois `routes/api.php` para ver onde cada alias é aplicado, depois `tests/Feature/Api/AutenticacaoDispositivoTest.php`.

---

### `app/Http/Requests/`

**O que é.** Um *Form Request* é uma classe só para **validar** (e, opcionalmente, autorizar pelo papel) uma requisição. O controller declara que recebe um `LoginRequest` e o Laravel executa a validação **antes** de chamar o controller; se falhar, o controller nem roda. A falha vira `ValidationException`, que o `ErroApi` converte em 422 `validacao_falhou`.

**O que o RenVia colocou** (em `app/Http/Requests/Api/V1/`):

| Grupo | Arquivos | Notas |
|---|---|---|
| Dispositivo | `TelemetriaRequest` (valida só o **envelope**: `leituras` 1–50, `firmware`, `uptime_envio_ms`), `EventoRequest` (tipo, tempo, payload ≤ 2 KB) | Os **itens** de `leituras` são validados no `TelemetriaService`, não aqui: um item ruim não pode virar 422 que descarta o lote inteiro. |
| Auth | `Auth/LoginRequest`, `Auth/AlterarPropriaSenhaRequest`, `Auth/PrimeiroAcessoRequest`, `RedefinirSenhaRequest` | `papel` e `organizacao_id` são `prohibited` (422 explícito, nunca ignorado em silêncio). `PrimeiroAcessoRequest::authorize()` já devolve 409 se a conta não está pendente. |
| Consultas | `ConsultaRequest` (base: paginação e instantes), `ListarLixeirasRequest`, `ListarLeiturasRequest`, `ListarAlertasRequest`, `ListarPaginadoRequest` | Valor fora do limite é **422**, nunca ajuste silencioso. |
| Coleta | `RegistrarColetaRequest` | `ocorrida_em` opcional (30 dias atrás a 5 min à frente); `origem`, `usuario_id`, `evento_id`, `tag_rfid_uid`, `ocupacao_antes` são `prohibited`. |
| Admin | `Admin/CadastroRequest` (base), `LixeiraRequest` → `CriarLixeiraRequest`/`AtualizarLixeiraRequest`, `CriarDispositivoRequest`, `AtualizarDispositivoRequest`, `ListarDispositivosRequest`, `CriarInstalacaoRequest`, `CriarUsuarioRequest`, `AtualizarUsuarioRequest`, `ListarUsuariosRequest`, `OrganizacaoRequest`, `AdministradorInicialRequest` | `CadastroRequest::authorize()` barra **pelo papel** antes de validar (403 vem antes de 422): admin, ou superadmin nos de organização (`somenteSuperadmin()`). Exceção: `ListarDispositivosRequest` e `ListarUsuariosRequest` estendem `ListarPaginadoRequest` e não barram por papel (a Policy decide no controller). `organizacao_id` é sempre `prohibited` na criação: a organização é a do usuário logado. |
| Simulação | `Simulacao/SimulacaoRequest` (base, só admin), `Simulacao/EnviarLeituraSimuladaRequest` | Corpo só `{ ocupacao_pct }`; `boot_count`, `sequencia`, `medido_em`, `dispositivo_id`, `distancia_mm`, `token` etc. são `prohibited`. |

**Dois padrões que valem explicar:**

- **Números estritos:** `integer:strict`/`numeric:strict` (a string `"123"` e o booleano `true` seriam aceitos sem o `strict`).
- **`authorize()` em dois sentidos:** nos requests de **cadastro**, decide pelo **papel** (para o 403 vir antes do 422). Nos de busca de um registro-alvo (`RedefinirSenhaRequest`, consultas), é `true`: quem pode o quê **sobre aquele registro** só se sabe depois de buscá-lo, e isso é feito no controller (scope → Policy).

---

### `app/Http/Respostas/`

**O que é.** **Pasta nossa, não do Laravel.** Formata o que sai da API.

| Arquivo | Faz |
|---|---|
| `ErroApi` | O **único** lugar que monta um erro. `resposta(status, codigo, mensagem, detalhes, headers)`; atalhos `naoAutenticado()` (401 do dispositivo), `sessaoAusente()` (401 de usuário), `credenciaisInvalidas()`, `superadminSemAcessoOperacional()`, `senhaPendente()`, `primeiroAcessoConcluido()`; e `deExcecao()`, que converte **qualquer** exceção de `api/*` (validação 422, autenticação 401, exceções HTTP, e 500 `erro_interno` sem vazar detalhe). |
| `UsuarioJson`, `LixeiraJson`, `LeituraJson`, `AlertaJson`, `DispositivoJson`, `InstalacaoJson`, `ColetaJson` | "Mappers": montam cada resposta com uma lista **explícita** de campos. Nenhum Model nem relacionamento é serializado automaticamente. |
| `PaginacaoJson` | Bloco `paginacao` das listas. |
| `Tempo` | Formata instantes de saída (UTC, `Z`, **milissegundos**, truncados) e prepara os instantes que vão a `where()` como texto ISO com `Z` (nunca Carbon). |

**Por que o formato único de erro.** Sem ele, cada parte do Laravel devolveria erro de um jeito (validação num formato, 404 em outro, erro de servidor em HTML). O firmware do ESP32 tem pouca memória e precisa de **um** caminho de código para tratar erros: ler o status HTTP, ler `erro.codigo`, decidir. (**Decisão documentada**, contrato de telemetria §4.1.)

```json
{"erro": {"codigo": "nao_autenticado", "mensagem": "Token ausente ou inválido.", "detalhes": {}}}
```

`detalhes` **sempre** é um objeto `{}`, nunca `[]` (o PHP converte array vazio em `[]`, então o código faz cast explícito).

**Por que mappers de campos explícitos.** É assim que `token_hash`, `password` e `tag_rfid_uid` não saem **sem depender dos `$hidden`** dos Models (o `Usuario` não esconde `tag_rfid_uid`, por exemplo). `NenhumaCredencialVazaTest` e `NenhumaCredencialVazaAdminTest` varrem o JSON bruto das rotas atrás de chaves e valores sensíveis.

---

### `app/Policies/`

**O que é.** Uma *Policy* responde "este usuário **pode** fazer esta ação **neste** registro?". O Laravel liga a Policy ao Model pelo nome (`Usuario` → `UsuarioPolicy`) e a consulta com `Gate::authorize('acao', $registro)`; se a resposta for não, lança uma exceção que o `ErroApi` transforma em 403 `acesso_negado`.

**O que o RenVia colocou** (seis; **Implementado**):

| Arquivo | Métodos | Regra resumida |
|---|---|---|
| `LixeiraPolicy` | `view`, `registrarColeta`, `create`, `update` | Ver e registrar coleta: admin e operador da própria organização. Criar e editar: só admin. Superadmin: nada. |
| `DispositivoPolicy` | `viewAny`, `view`, `create`, `update` | Tudo é só do admin da própria organização: ler (`GET /dispositivos`), administrar e emitir/rotacionar credencial. Operador e superadmin: nada (403); o operador vê o dispositivo instalado pelas consultas de lixeiras. |
| `InstalacaoPolicy` | `view`, `create`, `update` | A instalação chega à organização **pela lixeira**. Ler: admin e operador; criar/encerrar: admin. |
| `AlertaPolicy` | `reconhecer` | Admin e operador da organização do alerta (o operador é quem vai até a lixeira). |
| `UsuarioPolicy` | `viewAny`, `view`, `create`, `update`, `administrar`, `redefinirSenha` | **Só admin**, na própria organização. `administrar` e `redefinirSenha` nunca valem para si mesmo nem para um superadmin. Operador: nenhum privilégio. |
| `OrganizacaoPolicy` | `viewAny`, `view`, `create`, `update` | **Só superadmin.** |

**Não há `before()` que libere tudo ao superadmin.** Desde a Etapa 24 nenhuma Policy operacional ou de usuários o autoriza.

**Por que a Policy é separada do scope:** o scope `visivelPara` responde "este registro **existe** para este usuário?" (outra organização = 404). A Policy responde "dentre o que ele vê, **o que pode fazer**?" (um operador vê os colegas, mas não redefine a senha deles = 403). Ela também é a **segunda camada** do isolamento: se um controller esquecer o scope, a Policy ainda nega.

---

### `app/Services/`

**O que é.** O Laravel não tem essa pasta por padrão: é uma convenção da comunidade para guardar **regra de negócio** que não cabe num Controller. O controller recebe e delega; o Service decide.

**Por que o RenVia usa.** A regra de negócio num Service é testável direto, sem subir rota nem autenticar (`tests/Feature/TelemetriaServiceTest.php` passa um dispositivo e uma instalação diretamente). E pode ser reaproveitada por mais de um ponto de entrada: o `TelemetriaService` é chamado pela rota do dispositivo **e** pelo simulador manual do dashboard. (**Justificativa técnica inferida**; o padrão de camadas está em `docs/api/*` e nos comentários do código.)

**O que o RenVia colocou: 12 arquivos.**

| Service | Responsabilidade | Quem chama | Usa | Quando mexer |
|---|---|---|---|---|
| `TelemetriaService` | Ingestão de leituras: valida cada item, resolve o tempo, calcula derivados, grava com idempotência, atualiza `rssi`/`firmware`, aciona os alertas. Método público: `processar()`. | `TelemetriaController`, `SimulacaoManual` | `RegraDeTempo`, `AlertaService`, `Lixeira::ocupacaoPara`, `Instalacao::pesoKgPara` | Mudar campo da leitura, regra de validação, de idempotência, ou de `rssi`. |
| `AlertaService` | Alertas de nível: `avaliar()` (consulta e grava), `fronteira()` (maior leitura fora do lote e maior coleta), `transicoes()` (função pura com a regra de UMA leitura), `situacao()` (só leitura, para o simulador). Sem contadores desde a Etapa 34. | `TelemetriaService`, `SimulacaoManual` (só `situacao`) | `Lixeira::limiaresDeNivel`, `ConsultaLixeiras::estado` | Mudar a histerese, a fronteira temporal, ou novo tipo de alerta. |
| `ColetaService` | Coleta **manual**: dedup por janela de 60 s, snapshot da última leitura, grava e resolve alertas abertos com motivo `coleta`. | `ColetaController` | — | Coleta RFID/inferida, mudar a janela. |
| `EventoService` | Registra **um** evento pontual do dispositivo em `eventos`. Não cria coleta. | `EventoController` | `RegraDeTempo` | Quando eventos passarem a ter efeitos (por exemplo, `rfid_lido` criar coleta). |
| `RegraDeTempo` | Regra de tempo dos dispositivos: modos A/B, plausibilidade por tipo, formato ISO com `Z`. | `TelemetriaService`, `EventoService` | — | Mudar limites de plausibilidade ou formato de data. |
| `ConsultaLixeiras` | Consultas **em lote** do dashboard (`instalacoes`, `ultimasLeituras` com LATERAL, `alertasAbertos`) e regras puras `estado()`, `origem()`, `conectividade()` e, desde a Etapa 35, `ocupacaoOperacional()` e `coletaSimulada()`. Constante `FATOR_OFFLINE = 3`. | `ListarLixeirasController`, `MostrarLixeiraController`, `ListarLeiturasController`, `ListarAlertasController`, `ReconhecerAlertaController`, `Admin/LixeiraController`, `LixeiraJson`, `SimulacaoManual` | — | Mudar o que a listagem mostra; ajustar o fator offline após testes com o ESP32 real. |
| `GestaoDeUsuarios` | Mudanças de usuário com a regra do **último admin ativo** (com `FOR UPDATE`), criação e redefinição com **senha temporária**, definição da própria senha, **primeiro acesso**. | `UsuarioController`, `RedefinirSenhaController`, `AlterarPropriaSenhaController`, `PrimeiroAcessoController`, `AdministracaoInicial`, comando `RecuperarAcessoAdmin` | `SenhaTemporaria` | Regra de senha, papéis, último admin. |
| `AdministracaoInicial` | O único ato do superadmin sobre contas: designar, reemitir senha e corrigir e-mail do **administrador inicial**; situação administrativa derivada. | `AdministradorInicialController`, `OrganizacaoController` (resumos) | `GestaoDeUsuarios` | Fluxo de onboarding de uma organização. |
| `InstalacaoService` | Criar e encerrar instalação: mesma organização, uma ativa por lixeira e por dispositivo, locks dispositivo → lixeira. | `Admin/InstalacaoController` | `TelemetriaService::FORMATO_BANCO` | Regras de vínculo dispositivo–lixeira. |
| `SimulacaoManual` | Simulador manual do dashboard: elegibilidade, conversão ocupação → distância, `boot_count` reservado, sequência sob lock, **entra pelo `TelemetriaService`**. | `SimulacaoController` | `TelemetriaService`, `AlertaService`, `ConsultaLixeiras` | Mudar regras do simulador (ver [seção 13](#13-simulador-manual-e-dispositivos-simulados)). |
| `CredencialDeDispositivo` | Gera o segredo (32 bytes base64url, 43 caracteres) e o hash bcrypt; monta `"<id>.<segredo>"`. | `Admin/DispositivoController` | — | Formato do token. |
| `SenhaTemporaria` | Gera a senha temporária de 16 símbolos (alfabeto de 56, sem ambíguos) com `random_int` (CSPRNG). | `GestaoDeUsuarios` | — | Política de senha temporária. |

A descrição passo a passo de cada Service está nas seções 8 a 13.

---

### `app/Rules/` e `app/Exceptions/`

| Arquivo | O que é |
|---|---|
| `app/Rules/Cnpj.php` | Regra de validação customizada: CNPJ **formatado** (`00.000.000/0000-00`), validando só o formato, **sem conferir dígitos verificadores**. É uma **decisão de escopo acadêmica** (`CLAUDE.md` §6.4), não um defeito. Usada por `OrganizacaoRequest` (mesma regra no `POST` e no `PATCH`). |
| `app/Exceptions/ErroDeSimulacao.php` | `RuntimeException` com `status`, `codigo` e `detalhes`, lançada por `SimulacaoManual` para recusas de negócio. O `SimulacaoController` a converte em resposta via `ErroApi::resposta()`. |

---

### `app/Console/Commands/`

**O que é.** Comandos de terminal próprios, no estilo de `php artisan migrate`. O Laravel descobre sozinho qualquer classe de `Commands/` que estenda `Command`; o nome vem do `$signature`.

| Comando | O que faz | Travas |
|---|---|---|
| `php artisan renvia:limpar-simulados` | Apaga as **leituras** dos dispositivos simulados para o histórico sintético poder ser refeito. Sem `--confirmar` só mostra o que apagaria. `--incluir-alertas` apaga também os alertas abertos por essas leituras (a FK `RESTRICT` de `alertas.leitura_abertura_id` impede apagar a leitura). | Só `simulado`; só `local`/`testing`, **sem** `--force`; confere se o que não era alvo ficou intacto. |
| `php artisan renvia:recuperar-acesso-admin {organizacao} {email} --motivo=...` | **Recuperação excepcional** (Etapa 24): nenhum admin consegue entrar. Gera senha temporária para um admin **existente** da organização, mostra uma vez no terminal. | `--motivo` (≥ 10 caracteres, vai para o log), confirmação, `--reativar` explícito, nunca cria conta, senha **não** vai a arquivo nem a log. |

Nenhum toca na REN-001 nem no ESP32-001 (o dispositivo **real**). Quem chama: uma pessoa, no terminal; nenhum código da aplicação. Quando mexer: ao mudar o perfil das lixeiras simuladas ou o fluxo de recuperação.

---

### `app/Providers/`

**O que é.** Um *Service Provider* é onde a aplicação **se configura ao iniciar**. A lista dos ativos está em `bootstrap/providers.php`.

**O que o RenVia colocou.** Só o `AppServiceProvider.php`, no método `boot()`:

1. **`Schema::defaultTimePrecision(null)`**: sem isso, `timestampTz()` nas migrations geraria `timestamp(0) with time zone` (sem fração de segundo) em vez do `TIMESTAMPTZ` dos scripts SQL. **Não remover**: a validação de schema falharia.
2. **`RateLimiter::for('dispositivo', ...)`**: 10 requisições por minuto, chave = `id` do dispositivo (lido de `$request->attributes`, onde o middleware o deixou; por isso a ordem importa).
3. **`Sanctum::getAccessTokenFromRequestUsing(fn () => null)`**: desliga a busca de token Bearer do Sanctum. Usamos só sessão; sem esta linha o token do ESP32 (`Bearer 1.xxx`) numa rota de usuário faria o Sanctum procurar a tabela inexistente `personal_access_tokens`, e a resposta seria 500. **Não remover.**
4. **`RateLimiter::for('simulacao', ...)`**: `SimulacaoManual::LIMITE_POR_MINUTO` (20) por **usuário** autenticado, nunca por IP.
5. **`RateLimiter::for('login', ...)`**: 5 tentativas por minuto por e-mail + IP.

---

### `bootstrap/app.php`

**O que é.** O arquivo onde o Laravel é montado: arquivos de rotas, middlewares, exceções. Nas versões recentes concentra-se aqui o que antes ficava espalhado.

| Bloco | O que faz |
|---|---|
| `withRouting` | Liga `routes/web.php`, `routes/api.php`, `routes/console.php` e a rota `/up` (health check padrão do Laravel, diferente do nosso `/api/v1/health`). O prefixo `api` vem daqui. |
| `withMiddleware` → `alias` | Cria os apelidos `dispositivo`, `corpo.json`, `usuario.ativo`, `senha.definida`, `papel.organizacional`. |
| `withMiddleware` → `redirectGuestsTo(fn () => null)` | O padrão do Laravel manda o visitante não autenticado para `route('login')`, que não existe; sem `Accept: application/json` isso viraria 500. Sem redirecionamento, o `ErroApi` responde 401. **Não remover.** |
| `withMiddleware` → `prependToPriorityList` | Garante `AutenticarDispositivo` **antes** do `ThrottleRequests`. |
| `withExceptions` → `shouldRenderJsonWhen` | Exceções em `api/*` (ou com `Accept: application/json`) viram JSON. |
| `withExceptions` → `render` | Toda exceção em `api/*` passa por `ErroApi::deExcecao()`. A decisão é pelo **caminho**, então vale até sem `Accept` e para 404/405, que acontecem antes de qualquer middleware. |

Observe o que **não** está aqui: `$middleware->statefulApi()`. Ele poria o stateful do Sanctum em todo o grupo `api`, inclusive na telemetria (**Decisão documentada**, `CLAUDE.md` §9.1: proibido).

---

### `routes/`

| Arquivo | Para que serve no Laravel | No RenVia |
|---|---|---|
| `web.php` | Páginas web com sessão e CSRF | Só a rota padrão do scaffold (`/`, view `welcome`). **Sem uso:** o frontend é um projeto React separado. |
| `api.php` | APIs consumidas por programas; ganha o prefixo `/api` | **Toda a API**: 50 rotas, em dois grupos (dispositivo e usuário). |
| `console.php` | Comandos de terminal como funções | Só o exemplo `inspire` do scaffold. |

**Por que o `api.php` foi criado manualmente.** Em um Laravel recente ele **não existe** até rodar `php artisan install:api`, que também publicaria a migration `personal_access_tokens`. O RenVia nunca roda esse comando (**Decisão documentada**, `CLAUDE.md` §9.1).

A estrutura real (resumida; os comentários do arquivo explicam cada bloco):

```php
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);                 // público

    // Dispositivos: token próprio. Sem sessão, cookie ou CSRF.
    Route::middleware(['dispositivo', 'throttle:dispositivo'])->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
        Route::post('/telemetria', TelemetriaController::class)->middleware('corpo.json');
        Route::post('/eventos', EventoController::class)->middleware('corpo.json');
    });

    // Usuários: sessão por cookie (Sanctum SPA), só neste grupo.
    Route::middleware(EnsureFrontendRequestsAreStateful::class)->group(function () {
        Route::post('/auth/login', LoginController::class)->middleware('throttle:login');

        Route::middleware(['auth:sanctum', 'usuario.ativo'])->group(function () {
            // o mínimo do primeiro acesso: logout, me, senha, primeiro-acesso
            Route::middleware('senha.definida')->where(['id' => '[1-9][0-9]{0,17}'])->group(function () {
                // INSTITUCIONAL (só superadmin): /organizacoes e /administrador-inicial
                Route::middleware('papel.organizacional')->group(function () {
                    // OPERACIONAL e de USUÁRIOS: lixeiras, alertas, coletas, dispositivos,
                    // simulação, instalações, usuários
                });
            });
        });
    });
});
```

O inventário completo das 50 rotas está na [seção 15](#15-a-api-rotas-erros-e-respostas).

---

### `config/`

Cada arquivo devolve um array de opções; os valores costumam vir do `.env` (não versionado) por `env('CHAVE', 'padrão')`. O RenVia alterou:

| Arquivo | Alteração | Por quê |
|---|---|---|
| `database.php` | Conexão `pgsql` com `'timezone' => 'UTC'`, **fixo e sem `env()`** | O Laravel envia datas ao PostgreSQL como `Y-m-d H:i:s` **sem fuso**. Se a sessão do banco estiver em outro fuso, o instante gravado fica deslocado (3 h no futuro em `America/Sao_Paulo`). Fixar na conexão resolve para todos. Teste de regressão: `tests/Feature/FusoHorarioTest.php`. Não alterar sem nova decisão (`CLAUDE.md` §6.6). |
| `auth.php` | Provider de usuários aponta para `App\Models\Usuario`; `'passwords' => null` | O broker de redefinição por e-mail está **desligado** (redefinição é administrativa). Tem de ser `null`: o Laravel mescla com o `auth.php` do framework, e sem a chave o broker padrão (tabela inexistente `password_reset_tokens`) voltaria. Um teste confere. |
| `sanctum.php` | `stateful` = `SANCTUM_STATEFUL_DOMAINS` (padrão `localhost:5173`, **sem** `127.0.0.1`); guard `web`; `validate_csrf_token` → `PreventRequestForgery` (CSRF do Laravel 13) | Só a SPA recebe sessão. Sem `expiration` nem `token_prefix` (só valem para tokens). |
| `cors.php` | `allowed_origins = [FRONTEND_URL]`, `supports_credentials = true` | Sem credenciais o navegador descarta o cookie; com credenciais, `*` é proibido. Em desenvolvimento o Vite faz proxy (mesma origem), então o CORS quase não é exercitado. |
| `session.php` | Driver padrão `file` (o do Laravel é `database`) | Não existe tabela `sessions`. Cookie `HttpOnly`, `SameSite=Lax`; nome derivado de `APP_NAME`. |
| `app.php` | Fuso fixo em UTC | Esta versão do Laravel não lê `APP_TIMEZONE` do `.env`. |

`filesystems.php`, `logging.php`, `mail.php`, `queue.php`, `cache.php` e `services.php` são do scaffold. **Não existe `config/renvia.php`** (o simulador manual não tem habilitação por configuração; ver [observações](#24-observações-encontradas-durante-a-documentação)).

---

### `database/migrations/` e `database/seeders/`

Descritos em profundidade na [seção 16](#16-banco-de-dados). Em resumo: **10 migrations** (9 tabelas, de `2026_10_05_000001_create_organizacoes_table.php` a `..._000009_create_coletas_table.php`, mais `2026_11_10_000001_add_senha_definida_em_to_usuarios_table.php`) e **5 seeders** chamados por `DatabaseSeeder` (`OrganizacaoSeeder`, `UsuarioSeeder`, `LixeiraSeeder`, `DispositivoSeeder`, `InstalacaoSeeder`).

---

### `tests/` e `scripts/`

Descritos na [seção 17](#17-testes-e-scripts-de-verificação). Em resumo: PHPUnit (sem Pest) em **PostgreSQL `renvia_test`** (nunca SQLite, nunca o banco `renvia`), `Feature/` e `Unit/`; e `backend/scripts/` com `validacao/` (schema), `fumaca/` (Sanctum com servidor real), `alertas/` (conferência dos alertas) e `demonstracao/` (coleta de demonstração).

---

## 4. Autenticação

**Autenticar** responde "quem é você?". No RenVia há **dois fluxos independentes** (**Decisão documentada**, `CLAUDE.md` §9): o ESP32 **não é tratado como usuário** para reaproveitar a autenticação de usuário, e a sessão de um usuário não vale numa rota de dispositivo.

### 4.1 Dispositivos: token Bearer próprio (`id.segredo`)

**Implementado** em `app/Http/Middleware/AutenticarDispositivo.php`, `app/Services/CredencialDeDispositivo.php` e `app/Http/Controllers/Api/V1/Admin/DispositivoController.php`.

**Formato do token.** `Authorization: Bearer <dispositivo_id>.<segredo>`:

- `<dispositivo_id>`: o `id` (chave primária) de `dispositivos`. Não é segredo: serve para **achar a linha** sem varrer a tabela.
- `<segredo>`: 32 bytes aleatórios (`random_bytes(32)`) em base64url, sempre **43 caracteres**.

Exemplo **fictício** de requisição de dispositivo:

```
POST /api/v1/telemetria
Authorization: Bearer 7.<43 caracteres do segredo>
Content-Type: application/json

{"leituras":[{"boot_count":3,"sequencia":0,"medido_em":"2026-11-19T12:00:00Z","distancia_mm":140,"rssi":-67}]}
```

**O que o banco guarda.** Só `dispositivos.token_hash`: o **bcrypt** do segredo (`Hash::make`). O token em claro existe apenas na resposta que o emitiu e **nunca** é gravado, logado nem devolvido de novo. Hash não é reversível: perdeu o token, só resta emitir outro (rotação).

**Quando um token é emitido** (**Implementado**):

| Situação | Onde | Token na resposta? |
|---|---|---|
| Seed do desenvolvimento (ESP32-001) | `DispositivoSeeder` | Impresso uma vez no terminal e em `storage/app/private/seed-tokens.txt` (ignorado pelo Git). |
| Admin cria dispositivo **real** | `POST /dispositivos` | Sim, uma única vez, com `Cache-Control: no-store`. |
| Admin cria dispositivo **simulado** | `POST /dispositivos` | **Não.** O hash de um segredo gerado e descartado na hora é gravado (`token_hash` é NOT NULL); nenhuma credencial utilizável existe até a rotação. |
| Admin rotaciona | `POST /dispositivos/{id}/token` | Sim, uma única vez; o token anterior **para de valer na hora**. |

**Por que o token simulado só nasce quando pedido** (**Decisão documentada**, `CLAUDE.md` §13): o simulador **manual** do dashboard usa a sessão do admin e nunca precisa de token. O simulador Python, único cliente que usava um token de dispositivo simulado, foi removido (Etapa 32). **Limitação conhecida:** os tokens que os dispositivos SIM-002 a SIM-020 receberam do comando removido continuam válidos no banco e podem autenticar `POST /telemetria` até serem revogados (decisão pendente); o dashboard só oferece rotação para dispositivo real, e a rota `POST /dispositivos/{id}/token` continua aceitando um simulado.

**O que o middleware faz, em ordem:** ver [`app/Http/Middleware/`](#apphttpmiddleware). Resumo dos códigos: 401 `nao_autenticado` (as quatro causas dão resposta idêntica), 403 `dispositivo_inativo`, 409 `sem_instalacao_ativa`. Depois vêm `throttle:dispositivo` (429) e, nos `POST`, `corpo.json` (415/413/400).

**Por que não há sessão nem CSRF aqui.** O ESP32 não tem navegador nem cookies; o CSRF protege contra um site malicioso que aproveita o cookie do usuário, e aqui não há cookie para aproveitar. O grupo de rotas de dispositivo **não** passa por `EnsureFrontendRequestsAreStateful`: um dispositivo que mandasse `Origin` de domínio stateful levaria 419 se passasse. O script de fumaça confere isso (passo 11, `/telemetria` com `Origin` stateful deve dar 401, não 419).

### 4.2 Usuários: Laravel Sanctum em modo SPA (sessão por cookie)

#### O que é o Laravel Sanctum

Pacote oficial do Laravel (`laravel/sanctum`) com **dois modos de uso**:

1. **Tokens de API** (cada usuário gera tokens pessoais, guardados na tabela `personal_access_tokens`);
2. **Autenticação de SPA** (uma aplicação de página única do **mesmo domínio ou subdomínio** usa a **sessão por cookie** do Laravel, com proteção CSRF).

O RenVia usa **só o modo 2** (**Decisão documentada**, `CLAUDE.md` §9.1: a documentação do Laravel desaconselha tokens de API para a SPA de primeira parte). Sinais, todos **Implementados**:

| Evidência | Arquivo |
|---|---|
| `config/sanctum.php`: `'guard' => ['web']` (o guard de **sessão**) e comentário "só sessão por cookie, NUNCA token de API" | `config/sanctum.php` |
| `Sanctum::getAccessTokenFromRequestUsing(fn () => null)`: a busca de token Bearer do Sanctum está **desligada** | `app/Providers/AppServiceProvider.php` |
| Não existe a tabela `personal_access_tokens`; `ArquiteturaRotasTest` confere | `tests/Feature/ArquiteturaRotasTest.php` |
| `Usuario` **não** usa `HasApiTokens` | `app/Models/Usuario.php` |
| O stateful do Sanctum fica **só** no grupo de rotas de usuário | `routes/api.php` |

**O que o Sanctum faz por nós:**

- `EnsureFrontendRequestsAreStateful`: se a requisição vem de uma origem em `SANCTUM_STATEFUL_DOMAINS` (cabeçalho `Origin`/`Referer`), liga **sessão, cookies e CSRF** para ela; senão, a requisição segue sem sessão.
- `auth:sanctum`: o "porteiro" das rotas protegidas: sem sessão válida, 401 (o `ErroApi` converte a `AuthenticationException` em `nao_autenticado`).
- `AuthenticateSession` (mapeado em `config/sanctum.php`): guarda na sessão o hash da senha do usuário; se a senha mudar, as **outras sessões** do mesmo usuário caem.
- `/sanctum/csrf-cookie`: rota registrada pelo próprio pacote; grava o cookie `XSRF-TOKEN`.

#### Como funciona o login do dashboard (passo a passo)

1. **Antes de tudo**, o React chama `GET /sanctum/csrf-cookie`. O servidor grava o cookie `XSRF-TOKEN` (legível pelo JavaScript) e o cookie de sessão.
2. `POST /api/v1/auth/login` com `{email, password}`, mandando o valor do cookie `XSRF-TOKEN` no cabeçalho `X-XSRF-TOKEN` (o `fetch` do React faz isso em `frontend/src/api/cliente.ts`: um 419 busca cookie novo e repete **uma vez**).
3. Middlewares: `EnsureFrontendRequestsAreStateful` (liga sessão e CSRF) → `throttle:login` (5/min por e-mail + IP).
4. `LoginRequest` valida o formato (e-mail, senha).
5. `LoginController`: se não há sessão (origem fora de `SANCTUM_STATEFUL_DOMAINS`), 403 `acesso_negado` com aviso sobre `localhost` × `127.0.0.1`. Senão: `Auth::guard('web')->attemptWhen(credenciais, fn ($u) => $u->temAcessoAtivo())`. Se falhar, 401 `credenciais_invalidas`: **a mesma resposta** para e-mail inexistente, senha errada, usuário inativo e organização inativa. O Laravel executa isso em **tempo constante** (`Timebox`), para o tempo de resposta não revelar se o e-mail existe.
6. `session()->regenerate()`: nova identificação de sessão depois do login (impede **fixação de sessão**).
7. Resposta 200 `{usuario: {id, name, email, papel, precisa_trocar_senha, organizacao}}` (`UsuarioJson::de`). O cookie de sessão é `HttpOnly` (o JavaScript não o lê) e `SameSite=Lax`; **nada** da sessão vai para `localStorage`.
8. A cada requisição seguinte: stateful → `auth:sanctum` → `usuario.ativo` (`GarantirAcessoAtivo`: usuário e organização **ainda** ativos; senão encerra a sessão e responde 401) → `senha.definida` → `papel.organizacional`.

**Logout:** `POST /auth/logout` invalida a sessão e troca o token CSRF.

#### Sessão: onde fica

`SESSION_DRIVER=file`: arquivos em `storage/framework/sessions/`, **sem tabela**. O padrão do Laravel é `database`, que exigiria a tabela `sessions`; `config/session.php` foi ajustado para `file` (**Decisão documentada**, `CLAUDE.md` §6.0). Nos testes, `SESSION_DRIVER=array` (`phpunit.xml`). **Limitação conhecida:** sessões em arquivo não podem ser listadas por usuário para derrubá-las "de fora"; por isso o `GarantirAcessoAtivo` confere o estado a cada requisição.

#### CSRF: onde se aplica

**CSRF** (*Cross-Site Request Forgery*) é o ataque em que um site malicioso faz o navegador do usuário (que já tem o cookie de sessão) disparar uma requisição que altera estado. A defesa: toda requisição que **altera estado** (POST, PUT, PATCH) deve mandar no cabeçalho `X-XSRF-TOKEN` o mesmo valor do cookie `XSRF-TOKEN`; um site de outra origem não consegue lê-lo.

| Onde | CSRF? |
|---|---|
| Rotas de **usuário** que alteram estado (`POST/PUT/PATCH`) | **Sim**, pelo `PreventRequestForgery` (CSRF do Laravel 13, mapeado em `config/sanctum.php`). Sem o cabeçalho: 419 `csrf_invalido`. |
| Rotas de **dispositivo** | **Não** se aplicam (não há cookie). |
| `GET` | Não exige o cabeçalho. |

**Os testes PHPUnit desligam a verificação de CSRF** (`runningUnitTests()`), por isso o fluxo completo de cookie + CSRF é conferido por `backend/scripts/fumaca/fumaca_sanctum.sh` (servidor real em `renvia_test` + `curl`). **Rodar depois de mexer em sessão, CORS, CSRF, stateful domains ou no grupo de rotas de usuário.**

#### A armadilha `localhost` × `127.0.0.1`

Para o cookie `SameSite=Lax`, `localhost` e `127.0.0.1` são **sites diferentes**. O `php artisan serve` sobe em `127.0.0.1:8000` e o Vite costuma abrir em `localhost:5173`. Em desenvolvimento, o Vite faz **proxy** de `/api` e `/sanctum` para o backend (**mesma origem**, sem CORS), e o React deve ser aberto **sempre** em `http://localhost:5173`. Sintomas de erro: login com `Origin` fora de `SANCTUM_STATEFUL_DOMAINS` → 403 `acesso_negado`; cookie `XSRF-TOKEN` não gravado → 419 `csrf_invalido`; ou login 200 seguido de 401 no `/auth/me`. Detalhe: `docs/api/contrato-usuarios.md` e `CLAUDE.md` §9.1.

#### O que **não** é usado do Sanctum (e por quê)

| Recurso do Sanctum | Usado? | Motivo |
|---|---|---|
| Tokens de API (`personal_access_tokens`, `HasApiTokens`, `createToken`) | **Não** | Sessão por cookie é o recomendado para SPA de primeira parte; a tabela de tokens seria a **10ª tabela** sem consumidor. |
| `php artisan install:api` | **Nunca** | Publicaria a migration de tokens e ofereceria rodar `migrate`. O Sanctum foi instalado só por Composer, com `vendor:publish --tag=sanctum-config`. |
| Busca de token Bearer do Sanctum | **Desligada** | Sem isso, o token do ESP32 numa rota de usuário faria o Sanctum consultar a tabela inexistente (500 em vez de 401). |
| `$middleware->statefulApi()` | **Proibido** | Poria sessão e CSRF em todo o grupo `api`, inclusive na telemetria (um dispositivo com `Origin` stateful levaria 419). |

**Atenção a uma confusão comum:** o token de dispositivo (`Bearer 1.xxx`) é um mecanismo **próprio do RenVia**, **não** é um token do Sanctum, e o Sanctum **ignora** o cabeçalho `Authorization`. Nem tudo no RenVia é Bearer, nem tudo é cookie: **dispositivos usam o token próprio; usuários usam sessão**.

### 4.3 Senhas dos usuários

- **Hash:** o cast `'password' => 'hashed'` do `Usuario` grava sempre o hash (nunca o texto); o hash é do mecanismo padrão do Laravel (bcrypt).
- **Quem cadastra não escolhe a senha** (**Decisão documentada**, Etapa 24, `CLAUDE.md` §8): `password`/`password_confirmation` são `prohibited` na criação de usuário, na redefinição e no administrador inicial. `GestaoDeUsuarios` gera uma **senha temporária** (`SenhaTemporaria`: 16 símbolos de um alfabeto de 56, sem ambíguos como 0/O e 1/l/I, em 4 grupos separados por hífen, `random_int` = gerador criptograficamente seguro). Ela aparece **uma vez**, na resposta que a gerou (`Cache-Control: no-store`); no banco vai só o hash.
- **Primeiro acesso** (Etapas 24 e 27): conta criada ou com senha redefinida por outra pessoa tem `usuarios.senha_definida_em = NULL`. O login funciona e `/auth/me` traz `precisa_trocar_senha: true`, mas o middleware `senha.definida` responde **403 `senha_pendente`** em toda rota de usuário, exceto `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` e `/auth/logout`. A temporária é digitada **uma vez**, no login; `PUT /auth/primeiro-acesso` pede só a nova senha e a confirmação. Fluxo completo na [seção 18](#18-fluxos-passo-a-passo).
- **Limitação aceita** (`CLAUDE.md` §8): quem cadastra conhece a senha temporária até a primeira troca. Evolução futura: convite por canal verificado.
- **Sem recuperação por e-mail:** o broker de senha está desligado (`'passwords' => null`). A redefinição é **administrativa** (`PUT /usuarios/{id}/senha`) ou, no caso excepcional de nenhum admin conseguir entrar, o comando `renvia:recuperar-acesso-admin`.

### 4.4 Rate limiting: três limitadores

| Nome | Limite | Chave | Onde | Estouro |
|---|---|---|---|---|
| `dispositivo` | 10/min | `id` do dispositivo (um balde para `/dispositivo`, `/telemetria` e `/eventos`) | `AppServiceProvider`; rotas de dispositivo | 429 `limite_excedido` + `Retry-After` |
| `login` | 5/min | e-mail (minúsculo) + IP | `POST /auth/login` | 429 |
| `simulacao` | 20/min | **usuário** autenticado | `POST /simulacao/lixeiras/{id}/leituras` | 429 |

Token errado **não** consome o balde do dispositivo (o throttle roda depois da autenticação). **Pendência registrada** (`CLAUDE.md` §9.2): o rate limit de 20/min por IP em falhas de autenticação do dispositivo (contrato §4.3) **não** foi implementado (problema de NAT compartilhado); seria decidido junto com a mitigação do tempo do bcrypt.

### Como estudar esta parte do código

1. `routes/api.php`: veja os dois grupos de middleware.
2. `app/Http/Middleware/AutenticarDispositivo.php` e `GarantirAcessoAtivo.php`.
3. `app/Http/Controllers/Api/V1/Auth/LoginController.php`.
4. `config/sanctum.php` e `app/Providers/AppServiceProvider.php` (as duas linhas que desligam o modo token).
5. `tests/Feature/Auth/LoginTest.php`, `RegressaoDispositivoTest.php` e `scripts/fumaca/fumaca_sanctum.sh`.
6. **Na interface:** abra o DevTools (aba Rede) no login do React e veja `csrf-cookie`, o `X-XSRF-TOKEN` e o cookie de sessão `HttpOnly`.
7. **Para explicar ao professor:** por que dois fluxos; o que é CSRF e por que só as rotas de usuário o têm; por que o token do dispositivo guarda só o hash.

---

## 5. Autorização e isolamento por organização

**Autorizar** responde "o que você pode fazer?". É uma pergunta **depois** de autenticar. No RenVia cada pedido de usuário passa por camadas, nesta ordem (**Decisão documentada**, `CLAUDE.md` §13, "Ordem das checagens"):

| # | Camada | Pergunta | Resposta quando nega | Onde |
|---|---|---|---|---|
| 1 | `auth:sanctum` | Há sessão? | 401 `nao_autenticado` | Sanctum |
| 2 | `usuario.ativo` | Usuário e organização ativos? | 401 | `GarantirAcessoAtivo` |
| 3 | `senha.definida` | Já definiu a senha pessoal? | 403 `senha_pendente` | `ExigirSenhaDefinida` |
| 4 | `papel.organizacional` | É superadmin numa rota operacional? | 403 `acesso_negado` | `ExigirPapelOrganizacional` |
| 5 | Form Request `authorize()` | O **papel** pode usar este tipo de rota? | 403 (antes da validação) | `CadastroRequest` |
| 6 | Form Request `rules()` | O formato está certo? | 422 `validacao_falhou` | `*Request` |
| 7 | Scope `visivelPara` | O registro **existe** para este usuário? | **404** `recurso_nao_encontrado` | `Concerns/IsoladoPor*` |
| 8 | Policy | O papel pode agir **neste** registro? | 403 `acesso_negado` | `app/Policies/` |
| 9 | Service | A regra de negócio permite? | 409 (`ultimo_admin`, `geometria_com_leituras`...) | `app/Services/` |

### Os papéis

**Implementado** (Policies, `CadastroRequest`, `routes/api.php`; **Decisão documentada**, `CLAUDE.md` §8):

| Ação | superadmin | admin | operador |
|---|---|---|---|
| Cadastrar/editar/ativar/desativar **organizações**; designar o administrador inicial | sim | 403 | 403 |
| Ver lixeiras, leituras, alertas, instalações, dispositivos, coletas | **403** | sim (própria organização) | sim (própria organização) |
| Reconhecer alerta; registrar coleta manual | **403** | sim | sim |
| Criar/editar/ativar lixeira, dispositivo, instalação; emitir/rotacionar token | **403** | sim | 403 |
| Gerenciar usuários (listar, criar, editar, ativar/desativar, redefinir senha) | **403** | sim (própria organização) | 403 |
| Simulador manual | **403** | sim | 403 |
| Trocar a própria senha; ver `/auth/me` | sim | sim | sim |

**O superadmin é institucional** (Etapa 24): não vê nem opera nenhum dado operacional, não administra usuários, não emite tokens e não assume identidade de ninguém. Só cadastra organizações e designa o administrador **inicial** de cada uma. A recusa tem **três camadas, cada uma suficiente sozinha**: middleware `papel.organizacional` (403 antes de qualquer busca) → scopes `visivelPara` vazios (`WHERE false`) → Policies sem privilégio para ele.

**Vários superadmins** (verificado e travado por `tests/Feature/Admin/MultiplosSuperadminsTest.php`): organizações pertencem à **plataforma**, não à conta que as cadastrou; todo superadmin ativo vê a **mesma** lista (`OrganizacaoController::listar` não filtra por ator). Um superadmin só nasce pelo `UsuarioSeeder` ou direto no banco; **nenhuma** rota cria ou promove superadmin (o Form Request aceita só `papel ∈ {admin, operador}`).

### O isolamento por organização (multi-tenancy)

**Multi-tenancy:** várias organizações usam o mesmo sistema e **nenhuma vê os dados da outra**. `organizacoes` é a raiz do isolamento. `organizacao_id` existe fisicamente **só em `usuarios`, `lixeiras` e `dispositivos`**; as demais tabelas chegam à organização por relacionamento (`leitura` → `instalacao` → `lixeira` → `organizacao_id`).

#### Como foi implementado: scope **local** explícito

```php
// Padrão repetido em todo controller de usuário (ex.: MostrarLixeiraController)
$lixeira = Lixeira::visivelPara($request->user())->with('organizacao:id,nome')->findOrFail($id);
Gate::authorize('view', $lixeira);
```

O `visivelPara` (trait `IsoladoPorOrganizacao`) decide **pelo papel**: superadmin → `whereRaw('false')`; admin/operador → `where organizacao_id = <do usuário>`; outra organização → o registro simplesmente não aparece e o `findOrFail` dá **404, idêntico ao de id inexistente** (`recurso_nao_encontrado`): quem não tem acesso não descobre que o id existe em outra organização.

**Justificativa técnica inferida (e registrada em `CLAUDE.md` §7): por que não um *Global Scope*.** Um Global Scope filtraria toda consulta sozinho, mas:

- teria de ler o usuário logado **dentro do Model**, e a ingestão de telemetria roda **sem usuário** (o ESP32 não é usuário; `auth()->user()` é `null` ali);
- não cobriria as consultas com `DB::table()` (usadas por `TelemetriaService`, `AlertaService`, `ConsultaLixeiras`): daria uma **falsa sensação de proteção**.

**Trade-off:** o scope explícito pode ser **esquecido** num controller novo. Alternativa comum: Global Scope (mais automático, mas atingiria a ingestão e esconderia o filtro). Mitigações (todas **Implementadas**): a **Policy** nega mesmo sem o scope; `ArquiteturaRotasTest` falha se alguma rota de `/api/v1` não for de dispositivo, pública listada, ou protegida por `auth:sanctum` + `usuario.ativo`, e traz o **inventário exato** das 50 rotas; e a regra de que **todo endpoint de usuário novo precisa de um teste "recurso de outra organização por ID → 404"**.

#### A armadilha do `IS NULL`

O `organizacao_id` `NULL` do superadmin **não** quer dizer "vê os registros sem organização". Um `where('organizacao_id', $usuario->organizacao_id)` com esse `NULL` vira, no Eloquent, `organizacao_id IS NULL`: em lixeiras e dispositivos volta vazio sem erro, e em usuários devolve **exatamente os superadmins** (uma tela de usuários "pareceria funcionar", com os dados errados). Por isso o scope decide pelo **papel**, nunca por `organizacao_id` ser nulo, e um não superadmin sem organização (impossível pelo CHECK `chk_usuarios_papel_organizacao`) lança `LogicException` em vez de filtrar por `NULL`.

#### Tabelas indiretas

`Instalacao` e `Alerta` (que têm `lixeira_id`) usam `IsoladoPorLixeira`; `Leitura` tem um scope próprio que passa pela instalação. Todos **delegam** a `Lixeira::visivelPara()`: a regra do papel fica em **um lugar só**.

**Regra que vale para consultas manuais:** `DB::table()` e SQL cru (como as de `ConsultaLixeiras`) **não herdam** scope nenhum. Elas só podem receber ids vindos de uma consulta que **já passou** por `visivelPara()`, nunca ids do request.

#### Uma regra que o banco não garante

O schema **não** garante que `dispositivos.organizacao_id` seja igual a `lixeiras.organizacao_id` (um `CHECK` não consulta outra tabela). Ao criar uma instalação, `InstalacaoService::criar()` **valida** isso (422); sem essa checagem, leituras de um dispositivo da organização B apareceriam numa lixeira da A. O mesmo vale para os ids do **corpo** (`dispositivo_id`, `lixeira_id`): passam pelo scope, e "de outra organização" recebe a mesma mensagem 422 de "inexistente".

#### Por que o isolamento não pode depender do frontend

O dashboard filtra e esconde botões (por exemplo, o operador não vê "Nova lixeira"), mas isso é **apresentação**: qualquer pessoa pode chamar a API com `curl`. Por isso o backend: (1) **nunca aceita `organizacao_id` do cliente** (`prohibited` em todo corpo de criação: a organização vem do usuário logado); (2) aplica o scope e a Policy em **toda** consulta; (3) responde 403/404 independentemente do que a tela mostra. (**Justificativa técnica inferida**; a regra de não aceitar `organizacao_id` do frontend é **decisão documentada**, `CLAUDE.md` §7.)

### Como estudar esta parte do código

1. `app/Models/Concerns/IsoladoPorOrganizacao.php` (50 linhas, comentado) e `IsoladoPorLixeira.php`.
2. `app/Http/Controllers/Api/V1/MostrarLixeiraController.php`: o padrão scope → Policy.
3. `app/Policies/UsuarioPolicy.php` e `LixeiraPolicy.php`.
4. `tests/Feature/Auth/IsolamentoOrganizacaoTest.php`, `IsolamentoIndiretoTest.php`, `SuperadminInstitucionalTest.php` e `tests/Feature/ArquiteturaRotasTest.php`.
5. **Na interface:** entre como admin e como operador e compare os menus; depois, no DevTools, chame uma rota restrita e veja o 403.
6. **Para explicar ao professor:** a diferença 404 (não existe para você) × 403 (existe, mas você não pode); por que o scope é local; por que o frontend não é a barreira.

---

## 6. Organizações e usuários

### Organizações

- **Cadastro institucional:** só o superadmin (`OrganizacaoPolicy`; `OrganizacaoController`). Rotas: `GET/POST /organizacoes`, `GET/PATCH /organizacoes/{id}`, `POST /organizacoes/{id}/ativar|desativar`.
- **CNPJ:** `organizacoes.cnpj CHAR(18)`, armazenado **formatado** (`00.000.000/0000-00`). A regra `App\Rules\Cnpj` valida **só o formato** (e a unicidade pelo `Rule::unique`), **não** os dígitos verificadores. **Decisão de escopo acadêmica, deliberada** (`CLAUDE.md` §6.4): aceita CNPJ fictício como `11.111.111/1111-11`; antes de uso real, reintroduzir a conferência (a versão anterior está em `git log -- backend/app/Rules/Cnpj.php`).
- **Telefone:** `VARCHAR(30)`, texto livre no contrato; a máscara de celular vive só no frontend.
- **Desativar uma organização:** os usuários dela perdem o login e a sessão na próxima requisição (`temAcessoAtivo()` confere `organizacao->ativo`).
- **Limitação conhecida e não alterada de propósito** (`CLAUDE.md` §15, Etapa 24): com a organização desativada, os **dispositivos dela continuam enviando telemetria** e tendo leituras aceitas, porque `AutenticarDispositivo` confere só `dispositivos.ativo`. Correção proposta para etapa própria: 403 no middleware do dispositivo, decidindo antes o que acontece com a fila de reenvio do ESP32.

### O administrador inicial (`AdministracaoInicial`)

O único ato do superadmin sobre contas: designar o **primeiro** administrador de uma organização. **Implementado** em `app/Services/AdministracaoInicial.php`:

- **Situação administrativa derivada** (sem coluna): `sem_administrador` (nenhuma linha `papel = admin`), `aguardando_primeiro_acesso` (há admin, mas nenhum com `senha_definida_em`), `ativa` (algum admin já definiu a própria senha).
- `designar()`: só numa organização **ativa** que **nunca** recebeu admin (uma conta pendente já conta; **não** é "nenhum admin ativo", que abriria uma brecha). Gera senha temporária; a conta nasce pendente.
- `reemitirSenha()` e `corrigirEmail()`: só **antes** da ativação; depois, 409 `administracao_ativada`, **de vez**: a gestão passa aos administradores da organização.
- **Concorrência:** toda operação trava a linha da **organização** (`SELECT … FOR UPDATE`) antes de conferir. Duas designações simultâneas: a segunda espera a primeira, relê e vê o admin criado (409).
- **Exposição mínima:** o resumo traz só nome, e-mail e situação da conta do administrador inicial (o de menor `id`), em 2 consultas para qualquer quantidade de organizações (`resumos()`, `DISTINCT ON`).

### Usuários da organização (`GestaoDeUsuarios`, `UsuarioController`)

- **Só o admin** gerencia usuários, na própria organização (`UsuarioPolicy`). Papéis atribuíveis: `admin` e `operador`.
- **Ninguém muda o próprio papel nem se desativa** (`UsuarioPolicy::administrar`).
- **Uma organização nunca fica sem admin ativo** (**Decisão documentada**, `CLAUDE.md` §8): `GestaoDeUsuarios` trava com `SELECT … FOR UPDATE` os admins ativos da organização (em ordem de `id`, para não haver deadlock) antes de rebaixar ou desativar; devolve 409 `ultimo_admin`. Por que num Service com lock e não na Policy: dois admins rebaixando um ao outro **ao mesmo tempo** passariam os dois pela checagem "há outro admin ativo?" antes de qualquer UPDATE. **Limitação declarada:** não há teste automatizado de concorrência real para esta regra (o PHPUnit usa uma conexão só); os testes cobrem a regra sequencial.
- **Sem `fill($request->all())`:** `papel` e `organizacao_id` estão no `$fillable` do `Usuario` (os seeders precisam), então os Form Requests os marcam `prohibited`, e os controllers usam `forceFill` de **lista explícita** de campos. (`CLAUDE.md` §14.)
- **Redefinição de senha:** admin redefine admins e operadores da **própria** organização (senha temporária, volta ao primeiro acesso); superadmin e operador, ninguém; ninguém a própria por essa rota (para isso há `PUT /auth/senha`).
- **Isolamento:** usuário de outra organização → 404; o admin nem enxerga o superadmin (o scope o exclui).

**Como estudar:** `UsuarioPolicy.php`, `GestaoDeUsuarios.php`, `AdministracaoInicial.php`, depois `tests/Feature/Admin/UsuariosAdminTest.php`, `AdministradorInicialTest.php` e `tests/Feature/Auth/RedefinirSenhaTest.php`. **Para explicar:** por que o superadmin deixou de ver dados (privilégio mínimo) e como a organização nunca fica sem admin.

---

## 7. Lixeiras e dispositivos

### Lixeira ≠ dispositivo

A **lixeira** é o objeto físico permanente no campus. O **dispositivo** é o ESP32 com o sensor: hardware que quebra, queima, é trocado. Por isso são entidades separadas (**Decisão documentada**, `CLAUDE.md` §10). A ligação entre as duas, ao longo do tempo, é a **instalação** ([seção 8](#8-instalações)).

### Lixeiras (`LixeiraController`, `Lixeira`)

Campos de configuração (tabela `lixeiras`; `database/03_lixeiras.sql`):

| Campo | Significado | Padrão |
|---|---|---|
| `codigo`, `descricao` | Identificação; `codigo` é único **por organização** (`uq_lixeiras_org_codigo`) | — |
| `latitude`, `longitude` | Posição; o par exato (0, 0) é a sentinela "localização não cadastrada" | — |
| `altura_util_mm` | Distância do sensor ao fundo | — |
| `zona_morta_mm` | Faixa em que o HC-SR04 não mede bem (< altura útil) | 20 |
| `volume_util_l` | Volume útil | — |
| `limiar_atencao`, `limiar_critico`, `histerese_pct` | Níveis de alerta | 70, 90, 5 |
| `intervalo_envio_s` | Intervalo esperado de envio do dispositivo; base da conectividade | 900 |
| `ativo` | Lixeira ativa; mudado só por `ativar`/`desativar` | — |

- **Os padrões** vivem em `Lixeira::PADROES` e **precisam ser iguais** aos do script SQL: a checagem entre campos usa esses valores.
- **Regras entre campos** (`Lixeira::errosDeConfiguracao()`, as mesmas dos CHECKs): `zona_morta < altura_util`; `limiar_atencao < limiar_critico`; `limiar_atencao − histerese ≥ 0`; `limiar_atencao < limiar_critico − histerese` (o que mantém os alertas aninhados). Respondem **422 com mensagem** em vez de deixar o banco recusar (23514, que viraria 500).
- **Geometria travada** (409 `geometria_com_leituras`, **Decisão documentada**, `CLAUDE.md` §13): `altura_util_mm` e `zona_morta_mm` não mudam numa lixeira que já tem leituras, porque `ocupacao_pct` é um dado **derivado gravado** calculado com a geometria atual; mudá-la tornaria o histórico incoerente. A checagem e o UPDATE ficam atômicos (a lixeira é travada com `FOR UPDATE`, o mesmo lock da ingestão). Recalcular o histórico exigiria decisão própria. Limiares, histerese e intervalo **podem** mudar: valem daqui para frente.
- **Sem DELETE** (desativação lógica; FKs `ON DELETE RESTRICT`; `ArquiteturaRotasTest` falha se surgir rota `DELETE`).
- Só o **admin** cria/edita **e consulta** dispositivos (`GET /dispositivos`); o operador recebe 403.

### Dispositivos (`Admin/DispositivoController`, `Dispositivo`)

- `tipo ∈ {real, simulado}` (`chk_dispositivos_tipo`), **imutável** depois da criação, assim como `organizacao_id`.
- **Real × simulado:** o simulador usa a **mesma API** do ESP32; não existe arquitetura paralela (`CLAUDE.md` §10.1). O dashboard distingue visualmente. A plataforma sabe se uma lixeira é simulada **pelo dado** (`dispositivos.tipo` da instalação ativa), nunca por prefixo de código: `ConsultaLixeiras::origem()` devolve `real`, `simulado` ou `sem_dispositivo` (nunca `null`).
- `firmware` nasce `'nao-reportado'` (valor deliberadamente "não versão") até o ESP32 reportar. `rssi` = snapshot do sinal da medição válida mais recente **conhecida**; `ultimo_contato_em` usa o relógio do servidor.
- **Credencial:** ver [4.1](#41-dispositivos-token-bearer-próprio-idsegredo).
- Desativar um dispositivo (`ativo = false`): a API dele responde 403 `dispositivo_inativo`.

### `firmware`, `rssi` e `ultimo_contato_em`: onde cada um é gravado

| Campo | Gravado por | Observação |
|---|---|---|
| `ultimo_contato_em` | `AutenticarDispositivo` e `SimulacaoManual` (via `Dispositivo::registrarContato()`) | Toda requisição autenticada de dispositivo **ativo**, inclusive a que termina em 409. Relógio do PostgreSQL. |
| `rssi` | `TelemetriaService::gravar()` | Só se a leitura aceita é **estritamente mais recente** que a mais recente já conhecida (comparando **todas** as instalações do dispositivo), para o store-and-forward não sobrescrever com valor antigo. |
| `firmware` | `TelemetriaService::gravar()` | Se enviado e diferente do atual. O evento `boot` **não** o atualiza. |

Os três usam `toBase()->update()`: não alteram `updated_at` (estado de comunicação, não cadastro).

**Como estudar:** `app/Models/Lixeira.php` e `Dispositivo.php`, `Admin/LixeiraController.php`, `Admin/DispositivoController.php`, `tests/Feature/Admin/LixeirasAdminTest.php` e `DispositivosAdminTest.php`. **Para explicar:** por que a geometria trava e por que o token do dispositivo simulado nasce vazio.

---

## 8. Instalações

A **instalação** (`instalacoes`) registra "o dispositivo X ficou na lixeira Y, de tal data até tal data" e guarda a **calibração de peso** daquele par (`peso_offset`, `peso_escala`). As **leituras referenciam `instalacao_id`**, não a lixeira nem o dispositivo (**Decisão documentada**, `CLAUDE.md` §10).

**Por que existe (Justificativa técnica inferida):**

- Se a leitura gravasse "esta lixeira", trocar o ESP32 exigiria reatribuir histórico, e um novo ESP32 que mede de altura diferente misturaria calibrações. Se gravasse "este dispositivo", mudar o ESP32 de lixeira misturaria históricos.
- **Trocar o ESP32:** encerrar a instalação antiga (`encerrada_em`) e criar uma nova. O histórico das duas fica íntegro.
- **Calibração de peso** vale para o par sensor–lixeira, por isso mora aqui. **Hoje a tela de instalação não pede calibração** (decisão da equipe, 16/11/2026; `CLAUDE.md` §16): o MVP mede ocupação; o peso (célula de carga + HX711) é evolução futura. O POST de `/instalacoes` do frontend nunca envia `peso_offset`/`peso_escala`; o backend ainda os aceita (juntos ou nenhum) e trata a ausência como "módulo não instalado ou não calibrado" (`peso_kg = NULL`). Não há hoje nenhuma tela para informar ou corrigir calibração.

**Instalação ativa** = `encerrada_em IS NULL`. Dois **índices únicos parciais** do banco garantem no máximo **uma ativa por lixeira** (`uq_instalacoes_lixeira_ativa`) e **uma por dispositivo** (`uq_instalacoes_dispositivo_ativo`).

**`InstalacaoService::criar()`** (**Implementado**):

1. Dispositivo e lixeira da **mesma organização** (senão 422 em `lixeira_id`).
2. Transação com `FOR UPDATE` no dispositivo e, depois, na lixeira (a **mesma ordem** da telemetria, para não haver deadlock).
3. Dispositivo e lixeira precisam estar **ativos** (422).
4. Confere antes "já há instalação ativa?" para responder 409 com o motivo (`lixeira_com_instalacao_ativa`, `dispositivo_com_instalacao_ativa`); o índice único continua a **última barreira** (23505 → 409).
5. `iniciada_em` = **agora, pelo servidor** (não vem do cliente: um início no passado poderia sobrepor uma instalação já encerrada).

**`encerrar()`:** trava dispositivo, lixeira e a instalação; 409 se já encerrada; exige `encerrada_em > iniciada_em` (`chk_instalacoes_periodo`). **Consequência operacional** (comentário do código): depois de encerrar, o dispositivo recebe 409 `sem_instalacao_ativa` e as leituras que ainda estiverem na fila dele não têm onde entrar; encerre depois que ele descarregar. Instalação encerrada **não reabre** e nunca é excluída.

**Como estudar:** `app/Services/InstalacaoService.php`, `Admin/InstalacaoController.php`, `tests/Feature/Admin/InstalacoesAdminTest.php`. **Para explicar:** o que acontece quando um ESP32 é trocado e por que o histórico não se perde.

---

## 9. Telemetria: do ESP32 ao banco

Esta é a seção mais importante: o caminho de uma leitura. O contrato exato (campos, tabela de erros, decisões de protocolo) está em `docs/api/contrato-telemetria.md`; aqui está **como o código cumpre o contrato**.

### O que é um *middleware*, em uma frase

Uma camada que a requisição atravessa **antes** do controller; cada camada pode deixar passar ou encerrar na hora com uma resposta de erro. Pense em portas em fila: a requisição só chega à última se abrir todas as anteriores.

### O caminho de uma requisição de telemetria

```
POST /api/v1/telemetria
  Authorization: Bearer <id>.<segredo de 43 caracteres>
  Content-Type: application/json
  {"leituras":[{"boot_count":1,"sequencia":0,"medido_em":"...Z","distancia_mm":140,"rssi":-67}]}

  0. Roteamento (routes/api.php + bootstrap/app.php)
       │
       ▼
  1. middleware "dispositivo"  (AutenticarDispositivo)
       │   autentica o token e descobre a instalação ativa
       ▼
  2. middleware "throttle:dispositivo"  (limite de 10 por minuto)
       │
       ▼
  3. middleware "corpo.json"  (ExigirCorpoJson)
       │   confere tipo, tamanho e sintaxe do corpo
       ▼
  4. TelemetriaRequest  (Form Request)
       │   valida o envelope: leituras, firmware, uptime_envio_ms
       ▼
  5. TelemetriaController
       │   só entrega os dados ao Service e monta a resposta
       ▼
  6. TelemetriaService  (fase 1, fora de transação)
       │   valida cada item, resolve o tempo, calcula ocupação e peso
       ▼
  ┌─ UMA transação curta no PostgreSQL (TelemetriaService::gravar) ──────────┐
  │ 7. trava o dispositivo e a lixeira (SELECT ... FOR UPDATE)               │
  │      INSERT ... ON CONFLICT DO NOTHING RETURNING                         │
  │      atualiza rssi e firmware do dispositivo                             │
  │       │                                                                  │
  │       ▼                                                                  │
  │ 8. AlertaService  (depois do INSERT, na MESMA transação, num savepoint)  │
  │      abre e fecha alertas com as leituras aceitas                        │
  └───────────────────────────────────┬──────────────────────────────────────┘
                                      ▼
                                   COMMIT
```

Se qualquer etapa falhar, a requisição **para ali** e as seguintes não rodam. A exceção é a etapa 8: se a avaliação dos alertas falhar, as leituras já inseridas **são gravadas mesmo assim**. O firmware decide pelo **status HTTP** e por `erro.codigo`; a `mensagem` é só para humanos.

### Passo a passo: o que pode dar errado em cada etapa

#### 0. Roteamento

| Problema | HTTP | `erro.codigo` |
|---|---|---|
| Caminho não existe (`/api/v1/telemetri`) | 404 | `rota_nao_encontrada` |
| Método errado (`GET /api/v1/telemetria`) | 405 | `metodo_nao_permitido` (com `Allow`) |

O formato único vale aqui porque o `bootstrap/app.php` converte toda exceção de caminho `api/*`, mesmo sem `Accept: application/json`.

#### 1. `dispositivo` — `AutenticarDispositivo`

Detalhe na seção [`app/Http/Middleware/`](#apphttpmiddleware). Códigos: 401 `nao_autenticado`, 403 `dispositivo_inativo`, 409 `sem_instalacao_ativa`. Toda requisição com token correto de dispositivo **ativo** atualiza `ultimo_contato_em`, **inclusive a que termina em 409**; 401 e 403 não registram contato.

#### 2. `throttle:dispositivo`

10 requisições por minuto **por dispositivo**, em um único balde para `/dispositivo`, `/telemetria` e `/eventos`. Roda **depois** da autenticação de propósito: o balde é por `dispositivo_id`. 11ª requisição no mesmo minuto: 429 `limite_excedido` com `Retry-After`.

#### 3. `corpo.json` — `ExigirCorpoJson`

Só nos `POST`. Ordem: `Content-Type` ≠ `application/json` (parâmetros como `; charset=utf-8` são aceitos) → 415 `tipo_nao_suportado`; corpo > 16384 bytes → 413 `corpo_grande_demais` (16384 exatos passam); corpo vazio ou JSON malformado → 400 `json_invalido`. Existe porque o Laravel **não** reclama de JSON malformado: transforma em array vazio, e o erro viraria um 422 ("leituras obrigatório") em vez do 400 do contrato. Como vem depois do `dispositivo` e do throttle, um corpo ruim de dispositivo autenticado **ainda registra contato e consome o limite**.

#### 4. `TelemetriaRequest`

Valida só o **envelope**: `leituras` (obrigatório, lista de 1 a 50), `firmware` (opcional, 1 a 32 caracteres), `uptime_envio_ms` (opcional, inteiro ≥ 0). Falha: 422 `validacao_falhou` com `detalhes` por campo. Envelope inválido derruba a **requisição inteira**; os **itens** são validados no passo 6.

#### 5. `TelemetriaController`

Não decide nada: pega o dispositivo e a instalação que o middleware deixou na requisição, chama `TelemetriaService::processar()` e monta o JSON (`resumo`, `resultados`, `configuracao.intervalo_envio_s`, `recebido_em`).

#### 6. `TelemetriaService` — fase 1, fora de transação

Aqui a regra é diferente: **um item ruim não derruba o lote.** A resposta é **200** e cada item recebe um `status`:

| Situação do item | `status` | `erro.codigo` | O que o firmware faz |
|---|---|---|---|
| Gravado | `aceita` | — | remove da fila |
| Mesma chave `(instalação, boot_count, sequencia)` já existe | `duplicada` | — | remove da fila (**não é erro**) |
| Campo faltando, fora da faixa ou do tipo errado; `medido_em`/`uptime_ms` inconsistentes | `rejeitada` | `validacao_falhou` | remove da fila e registra o bug |
| Horário fora da janela de plausibilidade | `rejeitada` | `tempo_invalido` | remove da fila e registra o bug |
| O banco recusou a linha por causa dos dados (bug do backend) | `rejeitada` | `erro_persistencia` | remove da fila; o problema é nosso |

Só falhas que **não** vêm dos dados viram erro de requisição: queda de conexão ou *deadlock* dão **500** `erro_interno`, e o firmware reenvia o lote depois (seguro, por causa da idempotência).

Para cada item (`prepararItem()`): valida (`REGRAS_ITEM`, tipos estritos e todos os limites dos tipos `INTEGER`/`SMALLINT` do banco, para que nenhum valor aceito cause erro no `INSERT`); resolve o tempo (`RegraDeTempo`); confere a plausibilidade; calcula `ocupacao_pct` e `peso_kg`; descarta duplicatas **dentro do próprio lote** (a primeira ocorrência válida, na ordem de envio, vence); e ordena as candidatas por `medido_em` crescente (empate mantém a ordem de envio).

**Por que a fase 1 fica fora da transação:** o lock da fase 2 bloqueia até o `UPDATE ultimo_contato_em` de uma requisição concorrente do middleware; quanto menos tempo durar a transação, menos essa espera pesa.

#### 7. PostgreSQL — fase 2, uma transação curta (`TelemetriaService::gravar`)

1. `SELECT … FOR UPDATE` na linha do **dispositivo**; em seguida na da **lixeira**, sempre nessa ordem (dispositivo → lixeira, para não haver *deadlock*). Isso **serializa** requisições do mesmo dispositivo: se duas chegam juntas com as mesmas leituras, a segunda espera a primeira e as vê como `duplicada`.
2. Lê o maior `medido_em` já conhecido do dispositivo (**todas** as instalações dele).
3. **Um único** `INSERT … ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING RETURNING id, boot_count, sequencia` para o lote (`DB::table('leituras')->insertOrIgnoreReturning`). O que volta no `RETURNING` é `aceita`; o que não volta é `duplicada`.
4. Atualiza `dispositivos.rssi` só se a leitura aceita é estritamente mais recente que a mais recente já conhecida; e `firmware`, se enviado e diferente.
5. Chama o `AlertaService` (passo 8), num *savepoint*, e faz o commit.

**O fallback item a item.** Se o banco recusar o lote por causa dos **dados** (SQLSTATE de classe 22 ou 23, por exemplo um `CHECK`), isso é bug nosso: a validação deveria ter barrado. Devolver 500 faria o ESP32 reenviar o mesmo lote para sempre e a fila nunca esvaziaria. O Service registra um log `error` com as linhas e tenta item a item (cada um num savepoint): o problemático volta `rejeitada` com `erro_persistencia`, os demais são gravados. Erros que não vêm dos dados (conexão, deadlock) seguem como 500.

#### 8. `AlertaService`

Roda **depois do INSERT e dentro da mesma transação**, só com as leituras `aceita`. Decide se alguma leitura **abre ou fecha** um alerta de atenção ou crítico. Os alertas **não aparecem na resposta** do dispositivo. Detalhe na [seção 11](#11-alertas-histerese-e-coletas).

| Situação | O que acontece |
|---|---|
| UMA leitura ≥ limiar, sem alerta aberto desse tipo | abre o alerta (`INSERT` em `alertas`) |
| UMA leitura < limiar − histerese, com o alerta aberto | fecha (`UPDATE`, `motivo_resolucao = 'histerese'`) |
| Leitura com `medido_em` **não posterior** à fronteira (a maior leitura já gravada da lixeira ou a maior coleta) | é gravada, mas **não** abre nem fecha nada |
| A avaliação lança erro (bug nosso) | volta só até o **savepoint**: as leituras ficam gravadas, o erro vai para o log, a resposta continua 200; o lote seguinte recupera o estado |
| Deadlock ou queda de conexão (SQLSTATE 40 e 08) | invalida a transação inteira: 500, o firmware reenvia |

**Por que na mesma transação:** se rodasse depois do commit e falhasse, o reenvio voltaria `duplicada`, nunca reavaliaria, e a transição se perderia de vez. **Por que num savepoint:** um bug no `AlertaService` não pode parar toda a ingestão.

### Eventos: `POST /api/v1/eventos`

**Implementado** (Etapa 20; `EventoController`, `EventoRequest`, `EventoService`): eventos pontuais do dispositivo, **um por requisição**, no mesmo grupo de rotas (mesma autenticação, mesmo balde de 10/min, `corpo.json`). Tipos aceitos (CHECK `chk_eventos_tipo`): `boot`, `rfid_lido`, `aproximacao_pir`, `tampa_aberta`, `erro_sensor`, `wifi_reconectado`. O tempo vem em modo A (`ocorrido_em`) ou B (`uptime_ms`), pela **mesma `RegraDeTempo`** da telemetria. Resposta 201; horário fora da faixa: 422 `tempo_invalido`.

O que o `EventoService` **não** faz, por decisão (`docs/api/contrato-telemetria.md` §6): o evento `boot` **não** atualiza `dispositivos.firmware` (a telemetria é a única fonte); `rfid_lido` **só é registrado**, sem criar coleta (RFID fora do MVP; nada se perde, porque um backfill futuro pode criar as coletas a partir dos eventos); **não há idempotência** (eventos não têm chave única). **Limitação conhecida:** o simulador Python (removido na Etapa 32) nunca enviou `boot`/`erro_sensor`; hoje só o futuro firmware os enviará.

### O que acontece se o ESP32 ficar offline

**Implementado + Decisão documentada** (contrato de telemetria, `CLAUDE.md` §10.2 e §11.2):

1. **Antes do firmware reenviar:** o dispositivo mantém uma fila local (*store-and-forward*) das leituras que não conseguiu enviar. Cada leitura tem seu par `(boot_count, sequencia)`.
2. **No servidor:** `ultimo_contato_em` simplesmente deixa de ser atualizado. O dashboard deriva `offline` quando passam **mais de 3 × `intervalo_envio_s`** (45 min na lixeira padrão) sem contato ([seção 12](#12-conectividade-e-estado-da-lixeira)). **Não há coluna booleana** de online/offline.
3. **Quando volta:** o firmware descarrega a fila em lotes de até 50, cada leitura com seu `medido_em` antigo. O backend aceita (plausibilidade: até 30 dias para dispositivo real), grava com `ON CONFLICT DO NOTHING` (reenvio seguro), mas essas leituras **retroativas não abrem nem fecham alertas** se forem anteriores ao maior `medido_em` já gravado da lixeira. Uma fila descarregada depois de uma queda (toda posterior à fronteira) **avalia normalmente**.
4. **`dispositivos.rssi`** só é atualizado se a leitura for mais recente que a mais recente já conhecida: o store-and-forward não sobrescreve com valor velho.
5. **Limitação conhecida:** o alerta `dispositivo_silencioso` (nasce da **ausência** de leitura; exigiria um agendador) **não existe**. Uma lixeira que parou de falar mostra `offline` na conectividade, mas não abre alerta.

### Como estudar esta parte do código

1. `routes/api.php` (grupo de dispositivo) → `AutenticarDispositivo.php` → `ExigirCorpoJson.php`.
2. `TelemetriaController.php` e `TelemetriaRequest.php` (curtos).
3. `TelemetriaService.php` (502 linhas, comentado): comece por `processar()`, depois `prepararItem()`, depois `gravar()`.
4. `RegraDeTempo.php`.
5. Testes: `tests/Feature/Api/TelemetriaApiTest.php` (pela rota), `tests/Feature/TelemetriaServiceTest.php` (o Service direto, o maior arquivo de testes).
6. **Na API:** envie o mesmo lote duas vezes (com um token de desenvolvimento) e veja `aceita` e depois `duplicada`; consulte `leituras` e confira que `recebido_em` não mudou.
7. **Para explicar ao professor:** por que o lote não é derrubado por um item ruim; o que é idempotência; por que `ON CONFLICT DO NOTHING` e não *upsert*; por que o alerta roda na mesma transação.

---

## 10. Leituras, dados brutos e ocupação

### Bruto × derivado

| | Exemplos | Quem produz | Pode mudar? |
|---|---|---|---|
| **Bruto** | `distancia_mm`, `peso_raw`, `temperatura_c`, `rssi` | o sensor | **Nunca** é sobrescrito |
| **Derivado** | `ocupacao_pct`, `peso_kg` | o backend, por fórmula | pode ser recalculado |

O dispositivo envia **só o bruto**; o backend aplica a fórmula e grava os dois. Se o payload trouxer `ocupacao_pct` ou `peso_kg`, o backend **ignora**.

**Por que o ESP32 não calcula a ocupação** (**Justificativa técnica inferida**, coerente com `CLAUDE.md` §11.1 e §11.4):

- A fórmula depende da **geometria da lixeira** (`altura_util_mm`, `zona_morta_mm`), que é cadastro do backend e **pode ser corrigida**: hoje a REN-001 tem 260 mm, uma **estimativa** (a lixeira física ainda não chegou). Se o firmware calculasse, cada correção exigiria regravar firmware em campo.
- Com o `distancia_mm` bruto guardado, dá para **recalcular** o histórico se a regra mudar; sem ele, o histórico estaria perdido.
- Uma só implementação da fórmula (`Lixeira::ocupacaoPara`), testada sem banco, evita que o firmware e o backend divirjam.
- **Alternativa comum:** calcular no dispositivo e enviar só o percentual (menos tráfego e processamento no servidor). **Trade-off:** perde-se o dado bruto, a recalibração retroativa e a auditoria.

> **Limitação conhecida:** a geometria de uma lixeira com leituras **não** pode mudar (409 `geometria_com_leituras`), e **não existe recálculo do histórico**: mudar a geometria e recalcular exigiria decisão própria (`CLAUDE.md` §14).

### A fórmula da ocupação (`Lixeira::ocupacaoPara`)

```
ocupacao = (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100
```

A ordem importa: **arredonda primeiro** (meio-ponto sobe: 32,5 → 33) e **depois limita** a 0–100. Distância maior que a altura útil dá 0; distância dentro da zona morta dá 100. O `distancia_mm` bruto é gravado **intocado** em qualquer caso. A multiplicação por 100 vem **antes** da divisão, para que o meio-ponto seja exato e o `round()` não erre por resíduo de ponto flutuante. Não existe divisão por zero porque o banco garante `zona_morta_mm < altura_util_mm` (`chk_lixeiras_zona_morta`). A fórmula é **sujeita a ajuste após calibração com o hardware real** (`CLAUDE.md` §11.4).

### O exemplo do HC-SR04: distância → ocupação → estado → alerta

O sensor ultrassônico fica na tampa, apontado para baixo, e mede a **distância até a superfície do lixo**: quanto **menor** a distância, mais cheia a lixeira. Na REN-001 (`altura_util_mm = 260`, `zona_morta_mm = 20`):

| Passo | Quem | Valor |
|---|---|---|
| 1. Medição | ESP32 | `distancia_mm = 140`, `rssi = -67` (**bruto**) |
| 2. Envio | ESP32 → `POST /telemetria` | JSON com os brutos; **sem** ocupação |
| 3. Cálculo | `Lixeira::ocupacaoPara(140)` | `(260 − 140) ÷ (260 − 20) × 100 = 50` |
| 4. Gravação | `TelemetriaService` | `leituras`: `distancia_mm = 140` e `ocupacao_pct = 50` |
| 5. Alerta | `AlertaService` | 50 < 70: nada abre. Com `distancia_mm = 60`: `(260−60)/240×100 ≈ 83` ≥ 70, e se as **3 últimas leituras** estiverem ≥ 70, abre `nivel_atencao` |
| 6. Estado | `ConsultaLixeiras::estado()` (na leitura da API) | `normal` / `atencao` / `critico`, **derivado** dos alertas abertos |

| Entrada | Saída gravada em `leituras` |
|---|---|
| `distancia_mm: 140` | `distancia_mm = 140` e `ocupacao_pct = 50` |
| `rssi: -67` | `rssi = -67`; também vira `dispositivos.rssi` se for a medição mais recente conhecida |
| `medido_em: "…18:37:47Z"` | `medido_em = 18:37:47+00` |
| (não enviado) | `recebido_em` = relógio do servidor |

Reenviar o **mesmo** payload dá 200 com `status: "duplicada"`, e a linha no banco **continua sendo uma só, com o `recebido_em` original**. A resposta traz o `recebido_em` da requisição **nova** (o campo diz "quando recebi *este* envio").

### Peso (`Instalacao::pesoKgPara`)

```
peso_kg = (peso_raw − peso_offset) / peso_escala
```

`NULL` quando falta `peso_raw`, a calibração (módulo de peso não instalado ou não calibrado) ou quando o resultado passa de 999,999 (não cabe em `NUMERIC(6,3)`). Negativo (deriva do zero) vira 0. Ordem: calcular, arredondar a 3 casas (meio-ponto se afasta do zero), só então limites. Devolve **texto** com 3 casas para gravar o valor exato. `peso_raw` é gravado sempre. **Hoje o peso não é funcionalidade operacional do MVP** (nenhuma instalação nova pede calibração, [seção 8](#8-instalações)).

### Idempotência: `boot_count` e `sequencia`

**Idempotente** = repetir uma operação produz o mesmo resultado que fazê-la uma vez. Cenário que a exige:

> O ESP32 envia a leitura. O servidor grava. A resposta se perde no Wi-Fi. O ESP32 não sabe se deu certo e **reenvia**. Sem proteção, a leitura é gravada duas vezes.

Cada leitura tem um par que não se repete:

- `boot_count`: contador de inicializações, guardado na memória permanente (NVS) e incrementado a cada boot. Diz **em qual ligada** foi feita.
- `sequencia`: número da leitura dentro daquela ligada; reinicia em 0 a cada boot.

Sozinha, a `sequencia` repetiria depois de um reinício. O banco tem `UNIQUE (instalacao_id, boot_count, sequencia)` (`uq_leituras_idempotencia`). O reenvio cai nessa restrição e o backend usa `ON CONFLICT DO NOTHING`: a linha original é preservada, **inclusive o `recebido_em` do primeiro recebimento**. **Não** se usa *upsert* que atualize `recebido_em` (**Decisão documentada**, `CLAUDE.md` §11.2 e §14): apagaria a informação de quando a leitura realmente chegou.

**`boot_count` tem dois significados** (`CLAUDE.md` §11.2):

| `dispositivos.tipo` | O que `boot_count` é |
|---|---|
| `real` | Contagem de inicializações do ESP32 (NVS), +1 a cada boot. |
| `simulado` | Um **namespace de idempotência**, não uma contagem de boot. O histórico gerado pelo simulador Python (removido) usou `max(último + 1, segundos desde 2026-01-01)` por campanha; o simulador manual do dashboard usa o valor reservado `2.000.000.000`. |

**Consequência:** um futuro alerta de "dispositivo instável" derivado de aumentos de `boot_count` **não pode** tratar o aumento de um dispositivo `simulado` como reinício físico. Não decidido.

### O tempo da leitura

- **`medido_em`:** quando o dispositivo mediu. **`recebido_em`:** quando a API recebeu. Ambos `TIMESTAMPTZ`.
- **Modo A:** `medido_em` absoluto, ISO 8601 em UTC **com sufixo `Z`**, frações opcionais de 1 a 6 dígitos (outros offsets, inclusive `+00:00`, são recusados).
- **Modo B:** o dispositivo sem relógio manda `uptime_ms` (há quanto tempo ligado quando mediu) e `uptime_envio_ms` (no envelope); o backend calcula `medido_em = recebido_em − (uptime_envio_ms − uptime_ms)`. **Exatamente um** dos dois modos por item.
- **Plausibilidade** (`RegraDeTempo`, **Decisão documentada** `CLAUDE.md` §11.6), pelo **tipo no banco**, nunca pelo payload:

| Tipo | Limite retroativo | Limite futuro |
|---|---|---|
| `real` | 30 dias antes de `recebido_em` | 5 min após `recebido_em` |
| `simulado` | 2025-01-01T00:00:00Z | 5 min após `recebido_em` |

Limites **inclusivos**. Fora da faixa: `tempo_invalido`. **A estratégia de sincronização de relógio do ESP32 (NTP etc.) não está definida** e não deve ser inventada no backend (`CLAUDE.md` §11.3).

- **`recebido_em`** vem do relógio do PHP (`CarbonImmutable::now('UTC')`), tomado **uma vez** por requisição e usado na coluna, no modo B, na plausibilidade e na resposta.
- **Instantes como texto:** os tempos vão ao banco como texto ISO com `Z` e microssegundos (`2026-10-30T18:38:49.199644Z`), **nunca** como `Carbon`: um `Carbon` vira `Y-m-d H:i:s`, sem fuso e sem frações, o que reabriria o bug da Etapa 13 e faria leituras do mesmo segundo parecerem iguais (explicação na [seção 16](#16-banco-de-dados)).

**Como estudar:** `app/Models/Lixeira.php` (`ocupacaoPara`), `Instalacao.php` (`pesoKgPara`), `tests/Unit/CalculoLeituraTest.php`, `RegraDeTempo.php`, `tests/Feature/FusoHorarioTest.php`. **Para explicar:** faça a conta da ocupação à mão com dois valores e mostre a ordem arredondar → limitar.

---

## 11. Alertas, histerese e coletas

> **Implementado** (`AlertaService`; regras completas em `CLAUDE.md` §12.1). Cobre só `nivel_atencao` e `nivel_critico`. `temperatura_anomala` (sem definição de "anormal" e sem dado) e `dispositivo_silencioso` (nasce da ausência de leitura, exige agendador; `chk_alertas_motivo` não tem motivo para "o dispositivo voltou") **não existem** (**Futuro**).

### Histerese: por que o alerta abre em 90 % e fecha em 85 %

Imagine um alerta que abre em 90 % e fecha em 90 %. A lixeira está em 89 %, o sensor oscila ±2 e a leitura vai 89, 91, 89, 90, 88, 91… O alerta abriria e fecharia a cada leitura, enchendo o dashboard de notificações para **um único problema**.

**Histerese** é uma folga: a condição de **abrir** é diferente da de **fechar**. Na lixeira padrão (`limiar_critico = 90`, `histerese_pct = 5`):

| Transição | Condição |
|---|---|
| NORMAL → ATENÇÃO | ocupação ≥ 70 |
| ATENÇÃO → CRÍTICO | ocupação ≥ 90 |
| CRÍTICO → ATENÇÃO | ocupação **< 85** |
| ATENÇÃO → NORMAL | ocupação **< 65** |

Resultado: **um alerta por episódio**, não um por leitura. O índice único parcial `uq_alertas_aberto (lixeira_id, tipo) WHERE resolvido_em IS NULL` impede, **no banco**, dois alertas abertos do mesmo tipo na mesma lixeira.

### Uma leitura decide, a histerese protege (Etapa 34)

Até a Etapa 33 havia um **debounce**: eram necessárias 3 leituras seguidas do mesmo lado do limite para abrir e para fechar (`AlertaService::N = 3`). **Desde a Etapa 34 as novas transições usam UMA leitura válida**, para dispositivos reais e simulados. O debounce foi removido; a **histerese continua**. Os alertas gravados antes da mudança **não foram reprocessados** (`aberto_em` e `resolvido_em` deles são os da 3ª leitura).

Cada tipo é um **comparador independente**, com a sua histerese:

| Comparador | Abre com UMA leitura | Fecha com UMA leitura |
|---|---|---|
| Atenção | ≥ `limiar_atencao` (70) | < `limiar_atencao` − `histerese_pct` (65) |
| Crítico | ≥ `limiar_critico` (90) | < `limiar_critico` − `histerese_pct` (85) |

Entre o limite de fechamento e o de abertura (65 a 69 na atenção, 85 a 89 no crítico) a leitura **não muda nada**: o alerta aberto continua aberto e o fechado continua fechado. Por isso entre 65 e 69 o estado depende do caminho.

**O que cada transição produz** (limiares padrão; cada tipo é um episódio próprio):

| Transição | Atenção | Crítico |
|---|---|---|
| 50 → 75 | abre | — |
| 75 → 95 | continua | abre |
| 95 → 87 | continua | continua (87 ≥ 85) |
| 95 → 80 | continua | fecha |
| 80 → 60 | fecha | já fechado |
| 75 → 30 | fecha | — |
| 30 → 95 | abre (episódio **novo**) | abre (episódio **novo**) |

**Problemas que esta regra evita (e como):**

| Problema | Como é evitado |
|---|---|
| Alerta "piscando" por oscilação em torno do limiar | **Histerese**: fecha em valor diferente do de abrir |
| Alertas duplicados do mesmo episódio | Estado lido do banco e índice único parcial `uq_alertas_aberto` |
| Dado antigo reabrindo alerta encerrado (store-and-forward) | **Fronteira temporal** (abaixo): leituras retroativas não avaliam |
| Leitura medida antes de uma coleta recriando o alerta que a coleta encerrou | A **coleta** também entra na fronteira |
| Lote embaralhado avaliado na ordem errada | As aceitas são avaliadas em ordem crescente de `medido_em` |

**O que se perdeu com o debounce (custo assumido pela equipe):** UMA leitura ruim (eco espúrio do ultrassom) agora abre ou fecha alerta, e pode partir um episódio em dois. A simulação da Etapa 17 sobre 54.482 leituras sintéticas (19 lixeiras, 30 dias; `CLAUDE.md` §12.1) mediu, para a regra 1/1, 268 episódios de atenção contra 173 com a regra 3/3, e 41/22 reaberturas em até 4 leituras contra 0/0. Se o ESP32 real oscilar, a correção prevista é filtrar no firmware (mediana de várias leituras), não reintroduzir contagem no backend sem nova decisão.

**A fronteira temporal é obrigatória.** Com o debounce, a proteção contra leituras retroativas vinha de graça: o `AlertaService` lia as N − 1 últimas leituras e usava a mais recente como fronteira. Sem contadores, `limit(N − 1)` daria `limit(0)`, a fronteira ficaria `null` e dado antigo reabriria alertas. Por isso `AlertaService::fronteira()` calcula, numa consulta só, `GREATEST(maior medido_em de leitura fora do lote, maior ocorrida_em de coleta)` da lixeira (todas as instalações), e só avaliam as leituras com `medido_em` **estritamente posterior**. Testado por mutação em `tests/Feature/AlertaServiceTest.php` (sem a coleta, ou sem a fronteira, os testes de proteção falham).

**Consequências que surpreendem quem lê o dashboard:**

- **O estado da lixeira (NORMAL, ATENÇÃO, CRÍTICO) não é uma coluna.** É derivado dos alertas abertos: crítico aberto = CRÍTICO; só atenção aberta = ATENÇÃO; nenhum = NORMAL. Por isso um lote que falha ao avaliar se recupera no seguinte.
- **Aninhados sem código extra:** ≥ 90 também é ≥ 70; < 65 também é < 85; `chk_lixeiras_histerese_critico` garante que o fechamento do crítico fica acima da abertura da atenção. Um episódio completo gera 1 alerta de atenção, mais 1 crítico se passar do limiar crítico. Saltos (NORMAL → 95 %) abrem os dois; de 95 % para 3 % (ronda de coleta) fecham os dois.
- **`aberto_em` é o `medido_em` da leitura que abriu** (a 1ª a atingir o limiar; antes da Etapa 34, a 3ª, que confirmava). `created_at` do alerta é o instante em que o backend o gravou; num histórico enviado de uma vez, `aberto_em` pode estar semanas antes de `created_at`.
- **A fronteira é por `medido_em`**, entre as leituras da **lixeira** (todas as instalações dela), não por `sequencia` (recomeça a cada boot) nem por ordem de chegada. Uma troca de dispositivo não a zera.

### Como o `AlertaService` se divide

- **`transicoes()`** é uma função **pura**: recebe limiares, quais alertas estão abertos e as leituras novas, e devolve o que abrir e fechar. Sem contadores e sem banco. Testada em `tests/Unit/AlertaTransicoesTest.php`.
- **`avaliar()`** consulta e grava: calcula a **fronteira** (`fronteira()`: maior `medido_em` de leitura fora do lote e maior coleta da lixeira), descarta as retroativas, busca os alertas abertos, chama `transicoes()` e grava. Testado em `tests/Feature/AlertaServiceTest.php`.
- **`situacao()`** (Etapa 30, simplificada na Etapa 34): só leitura; devolve o estado derivado dos alertas abertos e, por nível, `aberto`, `limiar_abre` e `limiar_fecha`, para o simulador manual mostrar estados e limites. Não existe mais contagem de leituras.
- **Custo:** 3 consultas por **lote** (lock da lixeira, fronteira com leituras e coletas numa só, alertas abertos), não por leitura.
- **Gravação:** pelo query builder (instantes como texto ISO com `Z`); `created_at`/`updated_at` preenchidos no próprio código. `leitura_abertura_id` aponta para a leitura que abriu; `valor_disparo` é a ocupação dela. Um episódio que abre e fecha dentro do mesmo lote vira **um único INSERT** já resolvido.
- **Leituras retroativas e coletas:** só avaliam as aceitas com `medido_em` **posterior** à fronteira (que inclui a maior coleta); as anteriores ficam no histórico, mas não abrem nem fecham alerta, e nenhum alerta já gravado é reescrito. Limite conhecido: uma coleta com `ocorrida_em` futuro (até +5 min) faz as leituras até esse instante serem tratadas como retroativas.
- **Concorrência:** o lock da lixeira (depois do do dispositivo) serializa quem grava nela; o índice único `uq_alertas_aberto` é a última barreira. **Limitação conhecida:** não há teste automatizado de concorrência real (o PHPUnit usa uma conexão só). Há um script que prova a trava do **simulador manual** com processos reais: `scripts/validacao/simulacao_concorrencia.php`. **Pendente** (`CLAUDE.md` §15): um script equivalente para duas requisições de telemetria em paralelo.

### Reconhecer ≠ resolver

**Implementado** (`ReconhecerAlertaController`; **Decisão documentada** Etapa 20):

- `POST /alertas/{id}/reconhecer` só preenche `reconhecido_em = GREATEST(agora, aberto_em)`. O **primeiro** reconhecimento vence (repetir devolve 200 e mantém o primeiro). Alerta já resolvido: 409 `alerta_resolvido`.
- **Não existe resolução manual:** com a lixeira ainda cheia, as próximas leituras o reabririam. Um alerta só **fecha** por histerese (`AlertaService`) ou por coleta (`ColetaService`).
- O `GREATEST(agora, aberto_em)` existe porque `aberto_em` é o `medido_em` da leitura que confirmou e pode estar até 5 min no futuro (plausibilidade); sem ele, `chk_alertas_reconhecido` (`reconhecido_em >= aberto_em`) daria 500.
- **Mudança mínima no `AlertaService`** (Etapa 20): o UPDATE de resolução grava `resolvido_em = GREATEST(medido_em, reconhecido_em)`, porque uma fila retroativa descarregada depois de um reconhecimento violava `chk_alertas_ordem_ciclo`. Regressão em `tests/Feature/ReconhecimentoEResolucaoTest.php`. Nesse caso raro `resolvido_em` ≠ `medido_em` da leitura confirmadora.
- A linha do alerta é travada (`FOR UPDATE`): se a telemetria resolve o mesmo alerta ao mesmo tempo, um espera o outro.

### Coletas (`ColetaService`)

**Implementado** só a origem **`manual`** (`rfid` e `inferida` ficam fora: a primeira depende de RFID validado em hardware; a segunda, de um limiar de queda sustentada que ainda é palpite do simulador). Em uma transação, **com a linha da lixeira travada**:

1. **Deduplicação** (`CLAUDE.md` §11.5): se já existe coleta da mesma lixeira com `ocorrida_em` a até `JANELA_DEDUPLICACAO_S = 60` segundos, devolve a existente (200) e não grava outra (duplo clique, reenvio). É **heurística configurável**, não garantia: duas coletas legítimas na janela viram uma.
2. **Snapshot:** `ocupacao_antes` e `peso_antes_kg` vêm da última leitura da lixeira (todas as instalações) com `medido_em <= ocorrida_em`. **Sem leitura: 422 `sem_leitura`** (`ocupacao_antes` é NOT NULL e dado não se inventa). **Etapa 35:** `ocupacao_antes` é a ocupação **operacional** antes da coleta. Se já existe uma coleta anterior a esta e posterior à última medição (duas coletas sem leitura no meio), a medida (95 %) **não** é a ocupação antes: lixeira **simulada** grava `0` (e `peso_antes_kg` nulo); lixeira **real** é recusada com **422 `sem_medicao_apos_coleta`** (desconhecida; a coluna é NOT NULL). **Limitação provisória do MVP** (decisão da equipe): para registrar outra coleta numa lixeira real é preciso uma nova medição depois da anterior; permitir `ocupacao_antes` nulo (coleta física com o sensor offline) fica para depois e exigiria migration. Coletas já gravadas não são reinterpretadas.
3. Grava a coleta (`usuario_id` = quem registrou; `evento_id` e `tag_rfid_uid` nulos; origem `manual`).
4. **Resolve os alertas abertos** da lixeira até `ocorrida_em` com `motivo_resolucao = 'coleta'` (com o mesmo `GREATEST` por causa do reconhecimento).

`ocorrida_em` é opcional no corpo (padrão: agora); com valor, de 30 dias atrás a 5 min à frente. **A coleta não cria leitura nem toca `ultimo_contato_em`**: o que ela muda na tela é a **ocupação operacional**, calculada na saída (seção abaixo).

### Ocupação operacional (Etapa 35)

Quatro coisas diferentes: **(1) a última leitura do sensor** (`ultima_leitura`, imutável, com `distancia_mm`), **(2) a ocupação operacional** (`ocupacao_operacional`), **(3) o estado** (derivado dos alertas abertos, §12.1) e **(4) a conectividade** (derivada de `ultimo_contato_em`). A (2) é **derivada na saída**, como (3) e (4): sem coluna, sem migration, sem leitura nova e **sem consulta extra** (usa a última leitura e a última coleta que a listagem e o detalhe já carregam; a listagem segue com 7 consultas).

`ConsultaLixeiras::ocupacaoOperacional(ultima, ultimaColeta, origem)` (pura, testada sem banco em `tests/Unit/ConsultaLixeirasTest.php`): sem leitura → `sem_leitura`; sem coleta, ou coleta **não estritamente posterior** à medição (inclui o **empate**) → `medicao`; coleta **estritamente posterior** → `coleta_simulada` (valor **0**, derivado da coleta, **não é medição do HC-SR04**) se a lixeira é simulada, senão `anterior_a_coleta` (valor `null`, **não confirmada**, aguarda nova leitura). **Simulada = os dois dispositivos envolvidos são simulados** (o da última medição e o instalado agora): na dúvida, escolhe-se o lado que não inventa esvaziamento. A comparação é em **microssegundos**, no backend. O contrato está em `docs/api/contrato-consultas.md` §3.

**Por que derivado e não uma leitura de 0 %:** uma leitura sintética falsificaria o histórico, o gráfico e a conectividade (o dispositivo pareceria ter se comunicado). Por que não uma coluna: exigiria migration e deixaria de valer para as coletas já gravadas, que atendem à regra sem tocar nos dados. Cenários provados em `tests/Feature/Api/OcupacaoOperacionalTest.php`: simulada 95 → coleta → 0 → leitura de 40 → 40; real 95 → coleta → aguardando → leitura de 15 → 15; real com coleta ineficaz (95 de novo) reabre o crítico em episódio novo; coleta retroativa; leitura atrasada; empate; microssegundos; coleta 5 min à frente; duas coletas sem leitura; troca de dispositivo; conectividade e histórico preservados. A origem, o usuário e o snapshot **nunca** vêm do cliente (`prohibited`). **A análise "% resolvido por coleta" só vale para dados posteriores à Etapa 20.**

**Como estudar:** `AlertaService.php` (`transicoes` primeiro), `tests/Unit/AlertaTransicoesTest.php`, `tests/Feature/AlertaServiceTest.php`, `ColetaService.php`, `ReconhecerAlertaController.php`. **Na interface:** abra um alerta, reconheça, e veja que ele continua "aberto" mas "reconhecido". **Para explicar:** o exemplo 70/90/5 e o porquê de N = 3.

---

## 12. Conectividade e estado da lixeira

Duas dimensões **independentes**, ambas **derivadas** (sem coluna) em `ConsultaLixeiras` e apresentadas por `LixeiraJson`:

| Dimensão | Vem de | Valores | Regra |
|---|---|---|---|
| **Estado** (nível) | alertas abertos | `normal`, `atencao`, `critico` | `ConsultaLixeiras::estado()`: crítico aberto → `critico`; só atenção → `atencao`; senão `normal`. Só alertas de **nível** contam. |
| **Conectividade** | `dispositivos.ultimo_contato_em` + `lixeiras.intervalo_envio_s` | `online`, `offline`, `nunca_comunicou` | `ConsultaLixeiras::conectividade()`: `offline` quando `agora − ultimo_contato_em > FATOR_OFFLINE × intervalo_envio_s`. |
| **Origem** | tipo do dispositivo da instalação ativa | `real`, `simulado`, `sem_dispositivo` | `ConsultaLixeiras::origem()`: nunca `null` (falsy em JavaScript, some da tela sem aviso). |

**`FATOR_OFFLINE = 3`** (**Decisão documentada**, Etapa 19, `CLAUDE.md` §10.2): com 3, uma transmissão perdida (que o store-and-forward prevê) não derruba o dispositivo, e uma ausência real é detectada em menos de uma hora no padrão de 900 s (limite de 45 min). Com 2, uma só perda já marcaria offline. É uma **constante nomeada, a ajustar depois dos testes com o ESP32 real**. A borda é inclusiva (exatamente no limite ainda é `online`).

**Por que derivar e não armazenar** (**Decisão documentada**, `CLAUDE.md` §10.2 e §14): um booleano `online` ficaria desatualizado no instante em que o dispositivo para de falar (ninguém o atualizaria). O dado verdadeiro é "quando foi o último contato"; a conclusão é calculada **na hora da consulta**. **Alternativa comum:** um job agendado que marca offline (exigiria agendador e ainda teria atraso).

**Limitação conhecida (e relevante para o mapa de prioridades):** "online" vem de `ultimo_contato_em` (comunicação recente do dispositivo), **não** de `medido_em` (medição recente). Um dispositivo online cuja última medição é antiga aparece como `online`. **Decisão da equipe** (`CLAUDE.md` §16, Etapa 31): manter a classificação por conectividade; o frontend avisa que "online" não garante medição recente. Um critério de **frescor de `medido_em`** depende de definição futura no backend, de preferência **depois** dos testes com o ESP32 real, e nenhum limite fixo (como 24 h) deve ser usado até lá. A listagem `GET /lixeiras` também **não** traz `intervalo_envio_s` (só o detalhe traz).

**Combinação mais grave:** "em alerta + sem comunicação". Com os dispositivos calados, "nenhum alerta" **não** significa "tudo em ordem": é o estado da última leitura conhecida. O backend só fornece os dados; na listagem do frontend (Etapa 37) isso aparece como Offline + idade da leitura, sem banner vermelho.

**Como estudar:** `app/Services/ConsultaLixeiras.php` (regras puras no topo), `tests/Unit/ConsultaLixeirasTest.php`, `app/Http/Respostas/LixeiraJson.php`. **Para explicar:** por que "online" e "estado" são coisas diferentes e o que cada uma esconde.

---

## 13. Simulador manual e dispositivos simulados

### O simulador manual e o simulador Python removido

O RenVia teve dois simuladores. O **Python** (programa externo que enviava lotes pela API pública com token de dispositivo) foi removido na Etapa 32; a tabela abaixo fica como registro de por que o manual existe e de como as duas origens se distinguem nos dados.

| | Simulador **Python** (removido, Etapa 32) | Simulador **manual do dashboard** (Etapa 30, em uso) |
|---|---|---|
| O que é | Programa em Python que gera leituras sintéticas realistas (ciclos de enchimento, rondas de coleta) | Tela do dashboard em que o admin escolhe uma ocupação e envia **uma** leitura |
| Autenticação | Token Bearer `id.segredo` do dispositivo simulado | **Sessão** do admin (cookie), como qualquer usuário |
| Entrada no backend | `POST /api/v1/telemetria` (API **pública**, igual à do ESP32) | `POST /api/v1/simulacao/lixeiras/{id}/leituras` → `SimulacaoManual` → **`TelemetriaService::processar()`** |
| Quantas leituras | Lotes, campanhas, histórico de dias | **Uma** por envio (limite 20/min por usuário) |
| `boot_count` | `max(último + 1, segundos desde 2026-01-01)` por campanha (histórico já gravado no banco) | Reservado: `2.000.000.000` (`SimulacaoManual::BOOT_COUNT`); `sequencia = MAX + 1` sob lock |
| Documentação | No histórico do Git (removida) | `docs/api/contrato-simulacao.md` |

**O que os dois tinham em comum:** os dados passam pela **mesma validação, plausibilidade temporal, derivação, idempotência, lock e avaliação de alertas** do `TelemetriaService`. Não existe "atalho" que grave direto em `leituras` ou `alertas`: `SimulacaoManualTest` varre o código-fonte atrás de `DB::table('leituras'|'alertas')` fora do serviço (**Decisão documentada**, `CLAUDE.md` §13 e §14).

### Como o `SimulacaoManual` funciona

**Implementado** (`app/Services/SimulacaoManual.php`, `SimulacaoController`, `EnviarLeituraSimuladaRequest`):

- **Elegibilidade por dado, regra única:** lixeira da organização do admin + instalação **ativa** + `dispositivos.tipo = 'simulado'` + dispositivo ativo. Nunca por prefixo de código; dispositivo `real` **nunca** (nem a REN-001). Idade da lixeira, número de leituras, alertas ou coletas **não entram**. Uma lixeira nova com dispositivo simulado instalado aparece sozinha.
- **Sem habilitação por ambiente e sem lista de proteção** (**Decisão documentada**, `CLAUDE.md` §13): não há variável de `.env`, `config/renvia.php`, bloqueio nem confirmação por quantidade de histórico. A leitura é **sempre acrescentada**, nunca apaga, sobrescreve nem recalcula o histórico. Proteger um histórico que importa é **backup** (`pg_dump`) e a convenção de `boot_count`, não configuração.
- **O navegador não escolhe nada além da ocupação.** O corpo é só `{ "ocupacao_pct": 0..100 }`; `boot_count`, `sequencia`, horário, dispositivo, origem e `distancia_mm` são `prohibited` (422 explícito).
- **Conversão:** `Lixeira::distanciaPara()` (inversa de `ocupacaoPara`) escolhe a distância em mm. É exata se o curso útil (`altura_util − zona_morta`) for ≥ 100 mm; abaixo disso nem todo percentual existe, e a resposta traz `exata: false`. **Quem decide a ocupação gravada continua sendo `ocupacaoPara()`**.
- **Envio** (`enviar()`), na ordem: `resolver()` (lixeira pelo scope → 404 se de outra organização; instalação ativa; dispositivo simulado e ativo) → `distanciaPara()` → `registrarContato()` (como o middleware faria) → **transação**: `FOR UPDATE` no dispositivo; **reconfere** instalação e dispositivo sob a trava; recusa se `agora` não for estritamente posterior à leitura **ou à coleta** mais recente da lixeira (409 `leitura_anterior_a_mais_recente`: senão a leitura viraria "retroativa" e o `AlertaService` **não** a avaliaria, em silêncio); `sequencia = MAX(sequencia) + 1` no namespace; chama `TelemetriaService::processar()` em **modo B** com `uptime_ms = uptime_envio_ms = 1000` (atraso zero: `medido_em = recebido_em`); trata `duplicada` (409 `colisao_de_idempotencia`) e `rejeitada` (422/500); devolve a leitura gravada e o `AlertaService::progresso()`.
- **Respostas de erro** de negócio: `ErroDeSimulacao` (409 `sem_instalacao_ativa`, `lixeira_nao_simulada`, `dispositivo_inativo`, `leitura_anterior_a_mais_recente`, `colisao_de_idempotencia`; 422 `validacao_falhou`; 500 `erro_persistencia`).
- **`BOOT_COUNT` é uma convenção provisória** (`CLAUDE.md` §11.2): `boot_count >= 2.000.000.000` = leitura da simulação manual. Não colide com o histórico do Python removido (~27 milhões em 16/11/2026) nem com ESP32 real; distingue a origem **sem mudar o schema**. Se a análise passar a depender disso, a saída é uma coluna `origem`, começando pelo script SQL.
- **A ocupação pedida nunca é apresentada como estado:** o estado e a situação dos alertas vêm do backend (`alertas.estado`, mais `aberto`, `limiar_abre` e `limiar_fecha` de cada nível). Desde a Etapa 34 uma leitura válida abre ou fecha o alerta na hora.

**Alternativa comum e trade-off.** Um endpoint que gravasse direto no banco seria mais simples e rápido, mas **contornaria** a validação, a idempotência, o lock e os alertas, e produziria dados que o sistema real nunca produziria. Entrar pelo `TelemetriaService` mantém o simulador exercitando exatamente o caminho de produção, ao custo de precisar reproduzir o que o middleware fazia (`registrarContato`, instalação ativa) e de gerenciar o horário monotônico. (**Justificativa técnica inferida**.)

### Dispositivos simulados: como são criados

Lixeiras, dispositivos simulados e instalações são cadastrados pelas telas administrativas (Lixeiras, Dispositivos e Instalações); não há comando de provisionamento (o `renvia:provisionar-simulados` foi removido na Etapa 32). As lixeiras REN-002 a REN-020 existentes foram criadas por esse comando, com perfis hipotéticos (corredor 260/20 mm, sala de aula 380/20, refeitório 520/20), e continuam no banco. `php artisan renvia:limpar-simulados` apaga leituras de simulados. Ver [`app/Console/Commands/`](#appconsolecommands). As coordenadas de seed e a posição das lixeiras simuladas no mapa são cenário **hipotético de demonstração** (`CLAUDE.md` §15, pendências da Etapa 25); os registros continuam marcados `[SIMULADA]` na descrição.

**Como identificar uma lixeira simulada:** o campo `origem` da API (`simulado`), que vem de `dispositivos.tipo` da **instalação ativa**; no dashboard, o selo SIMULADO (tracejado) × REAL (sólido). Não se identifica por prefixo de código.

**Como estudar:** `SimulacaoManual.php` (comentário inicial e `enviar()`), `EnviarLeituraSimuladaRequest.php`, `tests/Feature/Simulacao/SimulacaoManualTest.php`, `tests/Unit/SimulacaoConversaoTest.php`, `scripts/validacao/simulacao_concorrencia.php`. **Para explicar:** por que o manual passa pelo `TelemetriaService` e o que aconteceu com o simulador Python (removido, Etapa 32).

---

## 14. Histórico e consultas do dashboard

As rotas de leitura (`docs/api/contrato-consultas.md`) são **só `GET`**. Três decisões merecem explicação.

### 1. Ordenar sempre por `medido_em`, nunca por `recebido_em` nem só por `id`

A regra de leituras **retroativas** permite gravar uma fila descarregada depois de uma queda de rede: chega agora, com `medido_em` de horas atrás, `recebido_em` recente e `id` maior. Ordenar pelo que chegou por último mostraria 95 % para uma lixeira que está em 40 %. O desempate é o `id` (a PK é única, então a ordem é determinística, inclusive na fronteira entre páginas). **Decisão documentada** (`CLAUDE.md` §13 e §14).

### 2. A "última leitura" de cada lixeira vem em lote, com `LATERAL`

É o problema de desempenho real da Etapa 19. As leituras referenciam a **instalação**, e uma lixeira pode ter mais de uma. A consulta (`ConsultaLixeiras::ultimasLeituras()`) pega, **por instalação**, a primeira linha de `idx_leituras_instalacao_medido` (`ORDER BY medido_em DESC, id DESC LIMIT 1`) e escolhe a melhor entre as instalações da lixeira com `DISTINCT ON`. Medido na Etapa 19 com 54.451 leituras e 20 lixeiras (`EXPLAIN ANALYZE`):

| Abordagem | Tempo | Buffers | Observação |
|---|---|---|---|
| **`LATERAL` + `DISTINCT ON` (a nossa)** | **0,7 ms** | **94** | Usa o índice; o trabalho **não cresce** com o histórico. |
| Subquery correlacionada por lixeira | 22,9 ms | 2.044 | **Não usa o índice**: degrada com o histórico. |
| `row_number()` sobre todas as leituras | 45,8 ms | 647 | Varre e ordena as 54 mil. |

Com isso a listagem de 20 lixeiras faz **7 consultas SQL** (mais 2 da autenticação; eram 6 até a Etapa 33, que acrescentou a das últimas coletas), a mesma quantidade com 3 ou com 20 lixeiras. Uma versão ingênua (uma consulta por lixeira para organização, instalação, dispositivo, leitura e alertas) faria 102 (o problema do **N+1**). O número é travado por teste (`LixeirasListagemTest`).

### 3. Gráficos, sem tabela nova

O rollup horário (`leituras_hora`) foi modelado e **descartado** na Etapa 6; não é reintroduzido (`CLAUDE.md` §6.2). O gráfico usa o próprio `GET /lixeiras/{id}/leituras` com `ordem=asc`, período curto e `por_pagina=500` (24 h = 96 pontos a cada 15 min cabem em 1 chamada). **Alternativa se um dia for preciso:** agregar no PostgreSQL sob demanda (`date_bin` + `avg/min/max`), sem migration; reconferir o plano com mais histórico.

### Outras regras das consultas (`contrato-consultas.md`)

- **422, nunca ajuste silencioso**, para paginação e período fora do limite (`por_pagina` máx. 100 em listas e 500 em leituras; período máx. 31 dias).
- **A saída trunca os instantes a milissegundos** (`...:00.000Z`); o banco guarda microssegundos. Decisão consciente (`Tempo.php`): é o que o `Date` do JavaScript lê com segurança. A **ordem** continua correta, porque quem ordena é o banco.
- **Mappers explícitos** (`LixeiraJson`, `LeituraJson`, `AlertaJson`): nenhum Model é serializado.
- **A listagem carrega `latitude`/`longitude`** (ajuste de 12/11/2026): o mapa lê os pontos da própria listagem em vez de pedir o detalhe de cada lixeira (2 requisições ao abrir, em vez de 22).
- **Pendência** (`CLAUDE.md` §15): `/alertas` com `situacao=resolvido` ou sem filtro faz *Seq Scan*; aceitável abaixo de alguns milhares de linhas. O gatilho para avaliar um índice (`aberto_em DESC` ou `(lixeira_id, aberto_em DESC)`) é `alertas` passar de alguns milhares de linhas; é mudança de schema, começa no script SQL.

### Quem decide as prioridades de coleta

**No frontend, não no backend.** O backend fornece os **dados**: `GET /alertas?situacao=aberto` (alertas abertos), `GET /lixeiras` (ocupação da última leitura, estado, conectividade, coordenadas). A **fila de prioridades** (uma lista só, da maior ocupação operacional para a menor, depois alerta mais antigo) é calculada em `frontend/src/features/mapa/prioridades.ts` (`montarFila`) e é **ordem de leitura**, não rota nem tempo estimado. O backend **não** tem endpoint de prioridade nem de roteamento (**Decisão documentada**, `CLAUDE.md` §14 e §16: sem serviço de roteamento; a ligação no mapa é uma linha reta indicativa). Ver `docs/arquitetura-frontend.md`.

**Como estudar:** `ListarLixeirasController.php`, `ConsultaLixeiras.php` (`ultimasLeituras`), `ListarLeiturasController.php`, `tests/Feature/Api/LixeirasListagemTest.php` e `LeiturasHistoricoTest.php`. **Para explicar:** o N+1 e por que ordenar por `medido_em`.

---

## 15. A API: rotas, erros e respostas

### Inventário das 50 rotas (`routes/api.php`)

O teste `ArquiteturaRotasTest::test_inventario_exato_das_rotas_da_api` falha com **qualquer rota nova ou removida** sem decisão. Prefixo `/api/v1`. "Org." = papéis organizacionais (admin e operador); o superadmin recebe 403 nelas. Contratos em `docs/api/contrato-*.md`.

| Grupo | Rotas | Quem | Middlewares próprios |
|---|---|---|---|
| **Pública** (2) | `GET /health`; `POST /auth/login` | qualquer um | login: `throttle:login` (e stateful) |
| **Dispositivo** (3) | `GET /dispositivo`; `POST /telemetria`; `POST /eventos` | dispositivo | `dispositivo`, `throttle:dispositivo`; nos `POST`, `corpo.json` |
| **Sessão sem `senha.definida`** (4) | `POST /auth/logout`; `GET /auth/me`; `PUT /auth/senha`; `PUT /auth/primeiro-acesso` | qualquer usuário autenticado | `auth:sanctum`, `usuario.ativo` |
| **Institucional** (9) | `GET`/`POST /organizacoes`; `GET`/`PATCH /organizacoes/{id}`; `POST /organizacoes/{id}/ativar` e `/desativar`; `POST`/`PATCH /organizacoes/{id}/administrador-inicial`; `POST /organizacoes/{id}/administrador-inicial/senha` | só superadmin | `senha.definida` |
| **Consultas** (4) | `GET /lixeiras`; `GET /lixeiras/{id}`; `GET /lixeiras/{id}/leituras`; `GET /alertas` | org. | `senha.definida`, `papel.organizacional` |
| **Alertas e coletas** (3) | `POST /alertas/{id}/reconhecer`; `GET`/`POST /lixeiras/{id}/coletas` | org. | idem |
| **Lixeiras (admin)** (4) | `POST /lixeiras`; `PATCH /lixeiras/{id}`; `POST /lixeiras/{id}/ativar` e `/desativar` | admin | idem |
| **Dispositivos** (7) | `GET /dispositivos`; `GET /dispositivos/{id}`; `POST /dispositivos`; `PATCH /dispositivos/{id}`; `POST .../ativar`, `.../desativar`, `.../token` (todas só admin) | admin | idem |
| **Simulador manual** (3) | `GET /simulacao/lixeiras`; `GET /simulacao/lixeiras/{id}`; `POST /simulacao/lixeiras/{id}/leituras` | admin | idem; o `POST` com `throttle:simulacao` |
| **Instalações** (4) | `GET /instalacoes/{id}`; `GET /lixeiras/{id}/instalacoes` (org.); `POST /instalacoes`; `POST /instalacoes/{id}/encerrar` (admin) | org. / admin | idem |
| **Usuários** (7) | `GET`/`POST /usuarios`; `GET`/`PATCH /usuarios/{id}`; `POST .../ativar`, `.../desativar`; `PUT /usuarios/{id}/senha` | admin | idem |

Todo `{id}` segue o padrão `[1-9][0-9]{0,17}` (evita ids absurdos chegarem ao banco). **Não há `DELETE`** em nenhuma rota (desativação lógica; `test_nenhuma_rota_da_api_aceita_delete`).

### O formato único de erro

Todo erro de `api/*` sai como `{"erro": {"codigo", "mensagem", "detalhes"}}` (`ErroApi`). **O cliente decide por status HTTP e por `erro.codigo`, nunca pelo texto da mensagem.** Os códigos mais importantes (lista completa nos contratos):

| Status | `erro.codigo` | Quando |
|---|---|---|
| 400 / 413 / 415 | `json_invalido` / `corpo_grande_demais` / `tipo_nao_suportado` | corpo do dispositivo (`corpo.json`) |
| 401 | `nao_autenticado` | sem token do dispositivo ou sem sessão de usuário (mensagens diferentes) |
| 401 | `credenciais_invalidas` | login recusado (resposta idêntica para todas as causas) |
| 403 | `acesso_negado` | papel sem permissão, Policy, superadmin em rota operacional, origem não stateful no login |
| 403 | `dispositivo_inativo` | dispositivo desativado |
| 403 | `senha_pendente` | conta que ainda não definiu a senha pessoal |
| 404 | `recurso_nao_encontrado` | id inexistente **ou de outra organização** (idênticos) |
| 404 / 405 | `rota_nao_encontrada` / `metodo_nao_permitido` | roteamento |
| 409 | `sem_instalacao_ativa`, `ultimo_admin`, `geometria_com_leituras`, `alerta_resolvido`, `primeiro_acesso_concluido`, `administrador_ja_designado`, `administracao_ativada`, `organizacao_inativa`, `lixeira_com_instalacao_ativa`, `dispositivo_com_instalacao_ativa`, `instalacao_encerrada`, `lixeira_nao_simulada`, `leitura_anterior_a_mais_recente`, `colisao_de_idempotencia` | conflito com o estado atual |
| 419 | `csrf_invalido` | CSRF ausente ou inválido nas rotas de usuário |
| 422 | `validacao_falhou` | formato inválido (com `detalhes` por campo); `sem_leitura` e `tempo_invalido` também são 422 |
| 429 | `limite_excedido` | rate limiting (com `Retry-After`) |
| 500 / 503 | `erro_interno` / `indisponivel` | nunca expõe stack trace nem mensagem interna, nem com `APP_DEBUG=true` |

**Ordem das checagens** (a que decide qual erro o cliente vê primeiro): ver a tabela da [seção 5](#5-autorização-e-isolamento-por-organização).

### Respostas: mappers de campos explícitos

Nenhum controller devolve `$model->toArray()` nem `response()->json($model)`. Cada resposta sai de uma função em `app/Http/Respostas/` com a lista de campos escrita à mão (`LixeiraJson::resumo`, `LixeiraJson::detalhe`, `LeituraJson`, `AlertaJson`, `UsuarioJson`, `DispositivoJson`, `InstalacaoJson`, `ColetaJson`). **Por quê:** `token_hash`, `password` e `tag_rfid_uid` não têm como sair, mesmo que o schema ganhe colunas novas ou que alguém esqueça um `$hidden`. **Segredos de uso único** (token de dispositivo, senha temporária) saem **só** na resposta que os gerou, com `Cache-Control: no-store, private`.

### Paginação e instantes

`PaginacaoJson` monta o bloco `paginacao`. Instantes de saída: `Tempo::iso()` (UTC, `Z`, milissegundos). Instantes de entrada em consultas: ISO 8601 em UTC com `Z`, fração opcional de 3 dígitos.

**Como estudar:** `routes/api.php` + `ArquiteturaRotasTest.php` (o inventário), `ErroApi.php` (`deExcecao`), `bootstrap/app.php` (`withExceptions`), `tests/Feature/Api/ErrosApiTest.php`. **Na API:** chame uma rota inexistente e uma com método errado e veja o mesmo formato de erro. **Para explicar:** por que um formato único (o firmware tem pouca memória e um caminho de código só).

---

## 16. Banco de dados

### Por que PostgreSQL (e relacional)

**Decisão documentada** (`CLAUDE.md` §6): PostgreSQL é o SGBD **oficial**; não se mantém compatibilidade com MySQL nem SQLite, e **os testes rodam em PostgreSQL** (`renvia_test`), não em SQLite.

**Justificativa técnica inferida:** o domínio é naturalmente relacional (organização → lixeira → instalação → leitura; alerta e coleta ligados à lixeira), e a integridade importa: o RenVia depende de **CHECKs**, **índices únicos parciais** (`WHERE encerrada_em IS NULL`), **`INSERT … ON CONFLICT … RETURNING`**, **`SELECT … FOR UPDATE`**, `LATERAL`/`DISTINCT ON`, `TIMESTAMPTZ` e `jsonb`. Parte disso o SQLite não tem ou tem diferente; testar em outro SGBD daria falsa confiança. **Alternativa comum:** um banco de séries temporais (InfluxDB, TimescaleDB) ou NoSQL de documentos para telemetria. **Trade-off:** melhor para volumes enormes de pontos, mas perde-se a integridade referencial e as constraints entre cadastro e leituras, e o volume do MVP (dezenas de lixeiras, uma leitura a cada 15 min) não justifica a complexidade (**Justificativa técnica inferida**; `CLAUDE.md` §5: "escopo executável > excesso de funcionalidades").

### Os scripts SQL são a fonte de verdade

`RenVia/database/` tem **9 scripts PostgreSQL** (`01_organizacoes.sql` a `09_coletas.sql`). As **migrations** do Laravel são traduções **fiéis**. **Qualquer mudança de schema começa no script SQL** e só depois é refletida na migration; a validação de schema deve terminar passando (`CLAUDE.md` §6.1, §6.5). **Alternativa comum:** deixar as migrations como fonte e gerar o SQL. **Trade-off:** o SQL revisado à mão preserva comentários, CHECKs e nomes de constraint exatos, que o Schema Builder não expressa.

### As 9 tabelas

| Tabela | Guarda | Constraints e índices que carregam regra |
|---|---|---|
| `organizacoes` | Raiz do isolamento | `cnpj CHAR(18)` único e formatado (`chk_organizacoes_cnpj_formato`) |
| `usuarios` | Usuários e papéis | `uq_usuarios_email`; `chk_usuarios_papel`; `chk_usuarios_papel_organizacao` (superadmin sem organização, demais com); `senha_definida_em` (Etapa 24) |
| `lixeiras` | Ponto de descarte e sua configuração | `uq_lixeiras_org_codigo`; `chk_lixeiras_zona_morta`, `_ordem_limiares`, `_histerese_atencao`, `_histerese_critico`... |
| `dispositivos` | ESP32 real ou simulado | `chk_dispositivos_tipo`; `uq_dispositivos_org_codigo`; `token_hash`; `idx_dispositivos_ultimo_contato` |
| `instalacoes` | Vínculo dispositivo–lixeira ao longo do tempo | `chk_instalacoes_periodo`, `chk_instalacoes_escala`; **índices únicos parciais** `uq_instalacoes_lixeira_ativa`, `uq_instalacoes_dispositivo_ativo` |
| `leituras` | Medições (imutáveis, sem `created_at`/`updated_at`) | `uq_leituras_idempotencia (instalacao_id, boot_count, sequencia)`; `chk_leituras_ocupacao`, `_peso`...; `idx_leituras_instalacao_medido` |
| `alertas` | Episódios de alerta | `uq_alertas_aberto (lixeira_id, tipo) WHERE resolvido_em IS NULL`; `chk_alertas_reconhecido`, `_resolvido`, `_ordem_ciclo`, `_motivo_coerente`; `idx_alertas_abertos` |
| `eventos` | Eventos pontuais do dispositivo (imutáveis) | `chk_eventos_tipo`; payload `jsonb` objeto |
| `coletas` | Esvaziamentos | `chk_coletas_origem`, `_manual_com_usuario`, `_rfid_dados`, `_inferida_sem_usuario`; `uq_coletas_evento` |

**Não existem** (e não devem ser criadas sem decisão): `leituras_hora`; coluna `status` em `leituras`; coluna `firmware` em `leituras`; coluna de estado (NORMAL/ATENÇÃO/CRÍTICO); coluna booleana online/offline; `personal_access_tokens`; `ON DELETE CASCADE` em qualquer FK (`CLAUDE.md` §14).

**Os CHECKs e índices parciais como defesa em camadas.** A aplicação valida primeiro (para dar mensagem em português e evitar 500); o banco é a **última linha de defesa**: nem um bug de aplicação consegue gravar uma ocupação de 120 % ou dois alertas abertos do mesmo tipo. **Trade-off:** duplicação consciente de regra entre PHP e SQL (por exemplo `Lixeira::errosDeConfiguracao()` espelha os CHECKs), mantida por testes.

### Migrations, convenções e validação

**10 migrations** em `backend/database/migrations/`: nove tabelas (`2026_10_05_000001` a `..._000009`; o prefixo comum faz a ordem alfabética coincidir com a das FKs) e `2026_11_10_000001_add_senha_definida_em_to_usuarios_table.php` (Etapa 24: `usuarios.senha_definida_em TIMESTAMPTZ NULL`, com backfill `= created_at` nas contas existentes, por migration **nova** em vez de editar a 000002, para o banco de desenvolvimento receber a coluna com `php artisan migrate` comum, sem `fresh`).

**Por que `DB::statement()` em vários pontos:** o Schema Builder (`$table->string()`) não expressa `CHECK`, índices **parciais** (cláusula `WHERE`) nem a renomeação da PK para `pk_<tabela>`.

Convenções de tradução (cada uma corrige uma diferença real que a validação detectou; lista completa em `CLAUDE.md` §6.5): FKs sempre `foreign('col', 'fk_...')->references('id')->on('t')->restrictOnDelete()` (nunca `foreignId()->constrained()`); datas `timestampTz('created_at')->default(DB::raw('now()'))` (nunca `timestamps()`); todo default numérico por `DB::raw('N')` (senão o PostgreSQL guardaria `'70'::smallint`); `down()` só faz `Schema::dropIfExists`. As migrations padrão do Laravel (users, cache, jobs) foram removidas de propósito.

**Validação de schema** (`backend/scripts/validacao/validar_schema.sh`): recria `renvia_ref` a partir dos scripts SQL, migra `renvia_test` e compara colunas, constraints e índices com `diff`. **A única diferença aceita é a tabela `migrations`.** Toda alteração de schema termina com essa validação passando. **Regra prática:** nunca rode `php artisan migrate:fresh` direto (se o `.env` apontar para `renvia`, apaga o banco de desenvolvimento); use `scripts/validacao/migrar_teste.php`, que só roda se o banco conectado for `renvia_test`.

### Fuso horário e instantes como texto

- **O bug:** o Laravel envia datas ao PostgreSQL como `Y-m-d H:i:s`, **sem fuso**; a sessão do banco (fuso do `postgresql.conf` da máquina, herdado do Windows) lia esse valor UTC como hora local, e o instante gravado ficava deslocado (3 h no futuro em `America/Sao_Paulo`). Escrita e comparações eram afetadas; leituras não.
- **A correção:** `'timezone' => 'UTC'` **fixo, sem `env()`**, na conexão `pgsql` (`config/database.php`): o conector executa `set time zone 'UTC'` a cada conexão. É **versionada no projeto**, não configuração de servidor, porque cada integrante tem o fuso da própria máquina (**Decisão documentada**, `CLAUDE.md` §6.6). Não alterar sem nova decisão.
- **Instantes como texto ISO com `Z`:** `Y-m-d H:i:s` também **descarta frações de segundo**. Para leituras, alertas, coletas, eventos e instalações, os Services gravam `medido_em`, `recebido_em`, `aberto_em` etc. como **texto** `Y-m-d\TH:i:s.u\Z` (`TelemetriaService::FORMATO_BANCO`) e o PostgreSQL interpreta o offset da própria string. As demais tabelas (via Eloquent) ainda truncam no segundo.
- **Dica ao conferir no `psql`:** a **sua** sessão pode mostrar `America/Sao_Paulo`; `15:38-03` e `18:38 UTC` são o mesmo instante. Use `select col at time zone 'UTC' from ...`.
- **Timestamps de auditoria:** `created_at`/`updated_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`. **Não há triggers** de `updated_at` (`CLAUDE.md` §6.3): depois da criação quem o mantém é o Eloquent; um `UPDATE` direto precisa atualizá-lo explicitamente (os Services que gravam por `DB::table()` fazem isso). `leituras` e `eventos` não têm esses campos (imutáveis).

### Seeders

`php artisan db:seed` roda `DatabaseSeeder`, que chama **cinco** seeders na ordem das FKs. Todos **idempotentes** (chave natural).

| Seeder | Cria | Detalhe |
|---|---|---|
| `OrganizacaoSeeder` | Organização FHO | CNPJ `11.111.111/0001-91`: **sintético** (nem da FHO nem de empresa real) |
| `UsuarioSeeder` | `superadmin@`, `admin@`, `operador@renvia.invalid` | Senhas de `SEED_*_PASSWORD` no `.env`; **não existe senha padrão no código**. As contas nascem com `senha_definida_em` preenchida (logam sem troca obrigatória). O superadmin tem `organizacao_id = NULL`. |
| `LixeiraSeeder` | Lixeira `REN-001` | Latitude/longitude `0,0` = sentinela; `altura_util_mm = 260` e `zona_morta_mm = 20` são **estimativas** (a lixeira física ainda não chegou) |
| `DispositivoSeeder` | Dispositivo real `ESP32-001` | Imprime o token **uma única vez** e o grava em `storage/app/private/seed-tokens.txt` (ignorado pelo Git); se já existe, **não** recria o token |
| `InstalacaoSeeder` | Instalação ESP32-001 → REN-001 | Valida organização igual; sem calibração de peso |

### Como estudar esta parte

1. `database/03_lixeiras.sql` e `database/06_leituras.sql` (comentados, com os CHECKs).
2. A migration correspondente em `backend/database/migrations/`.
3. `scripts/validacao/validar_schema.sh` (o que compara).
4. `tests/Feature/FusoHorarioTest.php`.
5. **Para explicar ao professor:** o que cada CHECK impede; por que índice único **parcial**; por que o fuso é fixo na conexão.

---

## 17. Testes e scripts de verificação

### Testes automatizados (PHPUnit)

`php artisan test`. **PHPUnit, não Pest.** Duas pastas, com um critério prático: `tests/Unit/` testa uma peça isolada, sem banco e sem HTTP (rápido); `tests/Feature/` testa uma funcionalidade inteira, com o Laravel de pé e o **banco real** (requisições HTTP de mentira e conferência de resposta e banco). Contagem estática: cerca de **530** métodos de teste.

**Os testes rodam no PostgreSQL, em `renvia_test`**, nunca em `renvia` e nunca em SQLite. O `phpunit.xml` força `DB_CONNECTION=pgsql` e `DB_DATABASE=renvia_test` com `force="true"`, impedindo que o teste toque no banco de desenvolvimento mesmo que o `.env` aponte para ele. Credenciais continuam vindo do `.env` (o `phpunit.xml` é versionado). `SESSION_DRIVER=array` nos testes.

| Arquivo | Cobre |
|---|---|
| **Unit** | |
| `Unit/CalculoLeituraTest.php` | As fórmulas `ocupacaoPara` e `pesoKgPara`, com Models em memória (meio-ponto, limites, zona morta, calibração ausente). Nada é gravado. |
| `Unit/AlertaTransicoesTest.php` | `Lixeira::limiaresDeNivel()` e `AlertaService::transicoes()` sem banco: fronteiras de abertura e fechamento, UMA leitura decide, as transições de referência (50→75, 75→95, 95→87, 95→80, 80→60, 75→30, 30→95), faixa de histerese, saltos, episódio no mesmo lote, limiares configuráveis. |
| `Unit/ConsultaLixeirasTest.php` | `conectividade()` (borda e fator nomeado), `estado()`, `origem()`. |
| `Unit/SimulacaoConversaoTest.php` | Conversão ocupação → distância e passo mínimo. |
| `Unit/SenhaTemporariaTest.php` | Formato, alfabeto sem ambíguos, ausência de repetição. |
| **Dispositivo e telemetria** | |
| `Feature/Api/AutenticacaoDispositivoTest.php` | O middleware: 200, `Bearer` sem diferenciar maiúsculas, `ultimo_contato_em` sem mexer em `updated_at`, e cada 401/403/409 (as três causas de 401 idênticas). |
| `Feature/Api/TelemetriaApiTest.php` | O endpoint pela rota: estrutura, lote parcial, 400/413/415/422/429 e a **ordem dos middlewares**. |
| `Feature/TelemetriaServiceTest.php` | A regra de negócio chamando o Service direto: validação por item, idempotência, derivados, tempo (modos A/B, limites), `rssi`/`firmware`, fallback item a item. O maior arquivo de testes. |
| `Feature/Api/EventosApiTest.php` | `POST /eventos` (relógio congelado, dispositivo real com instalação ativa). |
| *(removidos na Etapa 34.1)* | A ferramenta temporária de reconciliação de alertas e os seus testes foram removidos depois de aplicada (só o alerta 264 foi regularizado, motivo `manual`); ver `CLAUDE.md` §15, item 34.1. |
| `Feature/AlertaServiceTest.php` | Alertas gravados de verdade, entrando pelo `TelemetriaService`: instantes exatos, uma leitura abrindo e fechando, histerese, sem duplicar, fronteira temporal (retroativas, lote fora de ordem, troca de dispositivo, **coleta na fronteira**: leitura anterior à coleta não recria o alerta, posterior abre alerta novo), duplicadas/rejeitadas que não avaliam, índice único, falha da avaliação (leituras gravadas, log, recuperação). |
| `Feature/ReconhecimentoEResolucaoTest.php` | Interação reconhecimento × resolução por histerese contra `chk_alertas_ordem_ciclo`. |
| `Feature/FusoHorarioTest.php` | Regressão do bug de fuso: sessão em UTC, Eloquent contra `clock_timestamp()`, binding Carbon, round-trip. |
| **Consultas do dashboard** | |
| `Feature/Api/LixeirasListagemTest.php` | `GET /lixeiras`: formato, origem, estado, conectividade, retroativa que não vira a última, empate de `medido_em`, troca de ESP32, filtros, paginação, **trava de N+1** (6 consultas com 3 ou 20 lixeiras). |
| `Feature/Api/LixeiraDetalheTest.php` | Detalhe: geometria, limiares, instalações, calibração que não sai, 404 idêntico. |
| `Feature/Api/LeiturasHistoricoTest.php` | Histórico: ordem por `medido_em`, retroativa, empate com paginação, período `[de, ate)`, 422. |
| `Feature/Api/AlertasListagemTest.php` | Alertas: abertos e resolvidos, filtros, lista vazia com 200. |
| `Feature/Api/TelemetriaAlimentaConsultasTest.php` | Ponta a ponta: o dispositivo envia pela API e o dashboard enxerga. |
| `Feature/Api/NenhumaCredencialVazaTest.php` | Varre o JSON bruto das rotas de consulta atrás de chaves e valores sensíveis. |
| **Operação** | |
| `Feature/Api/ColetasTest.php`, `Feature/Api/ReconhecerAlertaTest.php` | Coleta manual (deduplicação, `sem_leitura`, alertas resolvidos por `coleta`) e reconhecimento. |
| `Feature/Simulacao/SimulacaoManualTest.php`, `SimulacaoHistoricoELimiteTest.php` | Simulador manual: sem habilitação por ambiente, só admin, decisão pelo tipo do dispositivo, sequência e horário monotônicos, debounce real, limite de 20/min, histórico não bloqueia. |
| **Autenticação e isolamento** | |
| `Feature/Auth/LoginTest.php` | Login, logout, `/auth/me`: falhas idênticas, 429 no 6º erro, sessão com cookie, desativação no meio da sessão, armadilhas de 500. |
| `Feature/Auth/IsolamentoOrganizacaoTest.php`, `IsolamentoIndiretoTest.php` | Usuário de A não acessa B nem sabendo o id; superadmin 403; `visivelPara` das tabelas indiretas; armadilha do `IS NULL`. |
| `Feature/Auth/SuperadminInstitucionalTest.php` | O superadmin contra **todas** as rotas operacionais e de usuários: 403 idêntico e banco intacto. |
| `Feature/Auth/PrimeiroAcessoTest.php`, `PrimeiroAcessoSemTemporariaTest.php` | Senha temporária, `senha_pendente` em **toda** rota de usuário, liberação na mesma sessão, `PUT /auth/primeiro-acesso`. |
| `Feature/Auth/RedefinirSenhaTest.php`, `RegressaoDispositivoTest.php`, `SeedersDeDemonstracaoTest.php` | Regras de papel da redefinição; telemetria sem cookie mesmo com `Origin` do frontend; contas dos seeders. |
| `Feature/ArquiteturaRotasTest.php` | Regras de arquitetura: toda rota é de dispositivo, pública listada ou protegida; stateful fora do grupo `api`; `personal_access_tokens` não existe; broker de senha `null`; sem rotas `_teste` nem `DELETE`; **inventário exato das 50 rotas**. |
| **Administração** | |
| `Feature/Admin/*` (8 arquivos) | `LixeirasAdminTest`, `DispositivosAdminTest`, `InstalacoesAdminTest`, `UsuariosAdminTest`, `OrganizacoesAdminTest`, `AdministradorInicialTest`, `MultiplosSuperadminsTest`, `NenhumaCredencialVazaAdminTest`. |
| `Feature/Console/*` (2 arquivos) | `LimparSimuladosTest`, `RecuperarAcessoAdminTest`. (O `ProvisionarSimuladosTest` saiu junto com o comando, na Etapa 32.) |
| **Apoio (não são testes)** | |
| `Feature/PreparaTelemetria.php`, `PreparaConsultas.php`, `PreparaDuasOrganizacoes.php`, `Api/VerificaErroApi.php` | *Traits* de montagem de cenário (relógio congelado com `travelTo`, instalações, duas organizações e helpers de sessão `login`, `novaRequisicao`, `outroNavegador`, `usarCookieDeSessaoDe`) e a asserção `assertErroApi()` sobre o JSON **bruto** (o `assertJson` aceitaria `"detalhes": []`). |
| `Feature/ExampleTest.php`, `Unit/ExampleTest.php` | Sobras do scaffold. |

**Por que os testes de datas comparam com um literal ISO com `Z` interpretado pelo próprio PostgreSQL:** se escrita e leitura estiverem deslocadas igualmente, elas "se encontram" e um teste ingênuo passa mesmo com o bug. Uma referência independente é o que pega o erro.

**Particularidades de teste de sessão:** o PHPUnit **desliga o CSRF** e o guard guarda o usuário entre requisições do mesmo teste; `getJson()`/`putJson()` do Laravel não enviam cookies sem `withCredentials()`, e o `Store` da sessão é reaproveitado. Os helpers de `PreparaDuasOrganizacoes` tratam isso (corrigido na Etapa 24). O CSRF real é verificado pelo script de fumaça.

**Lacunas conhecidas:** não há teste automatizado de **concorrência real** para o lock da telemetria, nem para a regra do último admin (o PHPUnit usa uma conexão só). O script `simulacao_concorrencia.php` cobre só a trava do simulador manual. Script manual de telemetria em paralelo: **pendente** (`CLAUDE.md` §15).

### Scripts em `backend/scripts/`

Pastas **nossas**, fora das convenções do Laravel.

| Arquivo | O que faz | Banco |
|---|---|---|
| `validacao/validar_schema.sh` | Compara o schema das migrations com o dos scripts SQL (`PASSOU`/`FALHOU`) | `renvia_ref`, `renvia_test` |
| `validacao/migrar_teste.php` | Trava de segurança: só roda `migrate:fresh` se o banco conectado for `renvia_test` (confere `current_database()`) | `renvia_test` |
| `validacao/extrair_schema.sql` | Consulta determinística (colunas, constraints, índices) usada pelo `diff` | — |
| `validacao/seed_teste.php` | Roda e verifica os seeders **só** em `renvia_test` | `renvia_test` |
| `validacao/verificar_backfill_senha.php` | Etapa 24: verifica o backfill de `senha_definida_em` sobre registros preexistentes | `renvia_test` |
| `validacao/simulacao_concorrencia.php` | N processos PHP reais enviando pelo `SimulacaoManual` ao mesmo tempo; confere sequências distintas e contíguas, horário crescente, contagem exata; apaga o que cria | `renvia_test` |
| `fumaca/fumaca_sanctum.sh` (+ `roteador.php`, `preparar.php`, `forcar_renvia_test.php`) | Servidor real forçado em `renvia_test` + `curl`: CORS, cookies, CSRF, login, primeiro acesso (24 verificações no cabeçalho do script). **Rodar depois de mexer em sessão, CORS, CSRF, stateful ou rotas de usuário.** | `renvia_test` |
| `alertas/exportar_leituras_alertas.php` + `reconstruir_alertas.py` | Só leitura: exporta leituras e alertas dos simulados e reconstrói os episódios esperados pela regra do `CLAUDE.md` §12.1 para comparar com os gravados. Confere a implementação **contra a especificação**; **não** é um oráculo independente (é uma segunda implementação da mesma regra) e só vale para histórico enviado numa passada cronológica | `renvia` (leitura) |

**Como estudar:** comece por `tests/Feature/Api/TelemetriaApiTest.php` (leitura de ponta a ponta), depois `Unit/AlertaTransicoesTest.php` (a regra mais didática), depois `ArquiteturaRotasTest.php`. **Para explicar:** por que os testes rodam em PostgreSQL, e o que cada tipo de teste prova (unidade × funcionalidade × fumaça).

---

## 18. Fluxos passo a passo

Cada fluxo cita os arquivos reais, na ordem em que o código é executado.

### 18.1 Telemetria: do ESP32 às leituras e aos alertas

Explicado em detalhe na [seção 9](#9-telemetria-do-esp32-ao-banco). Em ordem de arquivos:

1. `routes/api.php`: `POST /api/v1/telemetria` no grupo `['dispositivo', 'throttle:dispositivo']` + `corpo.json`.
2. `app/Http/Middleware/AutenticarDispositivo.php`: token → dispositivo → ativo → `registrarContato()` → instalação ativa → `$request->attributes`.
3. `AppServiceProvider` (limitador `dispositivo`, 10/min) e `ExigirCorpoJson` (415/413/400).
4. `app/Http/Requests/Api/V1/TelemetriaRequest.php`: envelope (422).
5. `app/Http/Controllers/Api/V1/TelemetriaController.php`: chama `TelemetriaService::processar()`.
6. `app/Services/TelemetriaService.php` fase 1: `prepararItem()` → `REGRAS_ITEM`, `RegraDeTempo`, `Lixeira::ocupacaoPara()`, `Instalacao::pesoKgPara()`.
7. `TelemetriaService::gravar()`: transação; `FOR UPDATE` dispositivo → lixeira; `INSERT … ON CONFLICT DO NOTHING RETURNING`; `rssi`/`firmware`.
8. `app/Services/AlertaService.php::avaliar()` (savepoint): `transicoes()` → `INSERT`/`UPDATE` em `alertas`.
9. Commit; `TelemetriaController` monta o JSON (`resumo`, `resultados`, `configuracao`, `recebido_em`).

### 18.2 Login de usuário (dashboard)

1. React: `GET /sanctum/csrf-cookie` (rota do Sanctum) → cookies `XSRF-TOKEN` e de sessão (`frontend/src/api/cliente.ts`).
2. React: `POST /api/v1/auth/login` com `X-XSRF-TOKEN`.
3. `routes/api.php`: `EnsureFrontendRequestsAreStateful` (liga sessão e CSRF se a origem está em `SANCTUM_STATEFUL_DOMAINS`) → `throttle:login`.
4. `Auth/LoginRequest`: formato do e-mail e da senha (422).
5. `Auth/LoginController`: sem sessão → 403; `Auth::guard('web')->attemptWhen(..., fn ($u) => $u->temAcessoAtivo())`; falha → 401 `credenciais_invalidas` (resposta idêntica); sucesso → `session()->regenerate()`.
6. Resposta 200 com `UsuarioJson::de()` (inclui `papel`, `organizacao`, `precisa_trocar_senha`).
7. Próximas requisições: `auth:sanctum` → `GarantirAcessoAtivo` → `ExigirSenhaDefinida` → `ExigirPapelOrganizacional` → controller.
8. Logout: `Auth/LogoutController` invalida a sessão e troca o token CSRF.

### 18.3 Consulta do dashboard: `GET /api/v1/lixeiras`

1. Middlewares de usuário (como acima), incluindo `papel.organizacional` (superadmin → 403).
2. `Requests/Api/V1/ListarLixeirasRequest.php`: paginação e filtros (`estado`, `origem`, `ativo`); valor fora do limite → 422.
3. `Controllers/Api/V1/ListarLixeirasController.php`: `Lixeira::visivelPara($request->user())` (só a organização do usuário), filtros por subconsultas `EXISTS`, `paginate()`.
4. Com **os ids da página** (que já passaram pelo scope): `ConsultaLixeiras::instalacoes()`, `ultimasLeituras()` (`LATERAL` + `DISTINCT ON`), `alertasAbertos()` e `ultimasColetas()` (Etapa 33): **4 consultas em lote**.
5. `Respostas/LixeiraJson::resumo()` por lixeira: deriva `estado` (`ConsultaLixeiras::estado`), `origem` e conectividade; monta só campos explícitos.
6. `PaginacaoJson::de()`; resposta 200. Total: **7 consultas SQL** (travado por `LixeirasListagemTest`).

### 18.4 Coleta manual: `POST /api/v1/lixeiras/{id}/coletas`

1. Middlewares de usuário; a rota fica no bloco `papel.organizacional`.
2. `Requests/Api/V1/RegistrarColetaRequest.php`: `ocorrida_em` opcional na faixa de 30 dias atrás a 5 min à frente; campos de origem/usuário/snapshot `prohibited`.
3. `Controllers/Api/V1/ColetaController::registrar()`: `Lixeira::visivelPara(...)->findOrFail($id)` (404 se de outra organização) → `Gate::authorize('registrarColeta', $lixeira)` (`LixeiraPolicy`).
4. `Services/ColetaService::registrarManual()`: transação; `FOR UPDATE` na lixeira; deduplicação (60 s) → snapshot da última leitura (`sem_leitura` → 422) → `INSERT` em `coletas` → `UPDATE alertas` dos abertos até `ocorrida_em` com `motivo_resolucao = 'coleta'`.
5. `ColetaController`: **201** (coleta nova) ou **200** (já existia na janela); resposta por `ColetaJson`.

### 18.5 Simulação manual: `POST /api/v1/simulacao/lixeiras/{id}/leituras`

1. Middlewares de usuário; bloco `papel.organizacional`; `throttle:simulacao` (20/min por usuário).
2. `Simulacao/EnviarLeituraSimuladaRequest`: `authorize()` só admin (403 antes de validar); corpo só `{ocupacao_pct}` (0–100, inteiro estrito); 16 campos `prohibited`.
3. `Controllers/Api/V1/SimulacaoController::enviar()` → `SimulacaoManual::enviar()` (`ErroDeSimulacao` vira resposta de erro).
4. `SimulacaoManual::resolver()`: `Lixeira::visivelPara` (404) → instalação ativa (409 `sem_instalacao_ativa`) → dispositivo `simulado` (409 `lixeira_nao_simulada`) e ativo (409 `dispositivo_inativo`).
5. `Lixeira::distanciaPara()` converte a ocupação em distância (mm); `Dispositivo::registrarContato()`.
6. Transação: `FOR UPDATE` no dispositivo → reconfere → exige `agora` > leitura mais recente da lixeira (409) → `sequencia = MAX + 1` em `boot_count = 2.000.000.000`.
7. `TelemetriaService::processar()` em modo B (`uptime_ms = uptime_envio_ms = 1000`): **o mesmo caminho do passo 6 em diante do fluxo 18.1** (validação, plausibilidade, derivados, idempotência, locks, `AlertaService`).
8. Resposta 201: a leitura gravada (`ocupacao_pedida`, `ocupacao_gravada`, `exata`, `distancia_mm`) e `AlertaService::situacao()` (estado e limites dos alertas, já com o efeito da leitura enviada).

### 18.6 Primeiro acesso

**Criar a conta (por outra pessoa):**

1. Admin da organização: `POST /usuarios` → `CriarUsuarioRequest` (sem senha, `papel ∈ {admin, operador}`) → `Admin/UsuarioController::criar()` → `GestaoDeUsuarios::criarComSenhaTemporaria()` (gera a senha por `SenhaTemporaria`, `senha_definida_em = NULL`) → resposta 201 com `senha_temporaria` **uma vez**, `Cache-Control: no-store`.
2. Ou o superadmin designa o administrador inicial: `POST /organizacoes/{id}/administrador-inicial` → `AdministradorInicialController` → `AdministracaoInicial::designar()` (lock na organização; só se nunca recebeu admin).
3. A pessoa que cadastra entrega a senha temporária ao titular **fora do sistema** (limitação aceita: ela a conhece até a primeira troca).

**Concluir o primeiro acesso:**

4. O titular faz **login** com a senha temporária (fluxo 18.2). O login funciona e `/auth/me` traz `precisa_trocar_senha: true`.
5. Qualquer rota fora de `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` e `/auth/logout` responde **403 `senha_pendente`** (`ExigirSenhaDefinida`). O React leva o usuário a `/primeiro-acesso`.
6. `PUT /auth/primeiro-acesso` com só `password` e `password_confirmation` (CSRF necessário): `PrimeiroAcessoRequest::authorize()` devolve 409 se a conta não está pendente; validação (mín. 8 caracteres, confirmação, **diferente da temporária**); `PrimeiroAcessoController` → `GestaoDeUsuarios::concluirPrimeiroAcesso()`: transação, `FOR UPDATE` na linha do usuário, confere de novo que `senha_definida_em` é `NULL` (duas abas não concluem as duas) → `definirPropriaSenha()` grava o hash e `senha_definida_em = agora`.
7. Resposta 204. A sessão atual continua e já tem acesso; as **outras** sessões da conta caem (`AuthenticateSession`).

Depois disso, trocar a senha é `PUT /auth/senha` (exige a atual). Quem sai sem concluir volta ao login com a **mesma** temporária (nada foi gasto). **Recuperação excepcional** (nenhum admin consegue entrar): `php artisan renvia:recuperar-acesso-admin` (só sobre admin existente, com motivo e confirmação).

### Como estudar os fluxos

Abra o fluxo no código com o DevTools (aba Rede) aberto no React: faça login, abra a lista de lixeiras e envie uma leitura no simulador manual; compare cada requisição com os passos acima. **Para explicar:** escolha um fluxo e conte, arquivo por arquivo, onde cada decisão é tomada.

---

## 19. Decisões arquiteturais e justificativas técnicas

Para cada decisão: **rótulo** (documentada pela equipe, com a fonte, ou justificativa técnica inferida), **alternativa comum** e **principal trade-off**.

### 19.1 Laravel: regras no backend; Controller → Request → Service

- **Rótulo:** a stack (Laravel + PostgreSQL) é **decisão documentada** (`CLAUDE.md` §4); a divisão em Controller/Form Request/Service é padrão do projeto, descrito nos comentários do código (**justificativa técnica inferida** para o porquê).
- **O que é:** toda **regra de negócio** (validação de leituras, cálculo de ocupação, alertas, isolamento, permissões) mora no backend. O frontend apenas apresenta. O Form Request valida o formato; o controller delega; o Service decide.
- **Por quê:** quem controla o frontend (um usuário com `curl`) controla o que ele envia; só o backend pode **impor** a regra. E regra dentro de Service é testável sem HTTP e reaproveitável (o `TelemetriaService` serve à rota do dispositivo e ao simulador manual).
- **Alternativa comum:** colocar a lógica nos controllers ("controllers gordos") ou nos Models. **Trade-off:** menos arquivos e menos indireção, mas regra espalhada, difícil de testar e de reaproveitar. O custo da nossa escolha é navegar por mais arquivos; **a equipe está aprendendo Laravel**, e `CLAUDE.md` §5 pede soluções simples e explicadas em vez de abstrações elegantes: por isso os Services são classes diretas, sem interfaces nem repositórios.

### 19.2 Laravel Sanctum: sessão-cookie para o dashboard × token Bearer próprio para dispositivos

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §9 e §9.1; `docs/api/contrato-usuarios.md`).
- **O que é:** usuários do dashboard usam **Sanctum em modo SPA** (sessão por cookie `HttpOnly` + CSRF); dispositivos (ESP32) usam um **token Bearer próprio** `id.segredo`, com **só o hash bcrypt** no banco, conferido por um middleware nosso. O Sanctum **não** é usado em modo token e **não** autentica dispositivos.
- **Por quê (justificativa técnica inferida):** o cookie `HttpOnly` não é legível por JavaScript (um XSS não rouba a sessão, ao contrário de um token em `localStorage`); a sessão pode ser encerrada no servidor; e o navegador é um cliente natural para cookie + CSRF. Já o ESP32 não tem navegador nem cookie: um token estático por dispositivo, revogável por rotação, é o natural. Dois mecanismos separados evitam tratar o hardware como usuário.
- **Alternativas comuns:** (a) tokens do Sanctum para o dashboard (JWT ou *personal access token*): exige guardar o token no navegador e a tabela `personal_access_tokens`; (b) um só mecanismo para tudo. **Trade-off da nossa escolha:** dois fluxos para manter e testar (`RegressaoDispositivoTest` prova que um não vaza no outro), e a **armadilha localhost × 127.0.0.1** do cookie `SameSite=Lax`; em troca, sem tokens guardados no navegador.
- **Cuidado ao afirmar:** *não* é verdade que "tudo é Bearer" nem que "tudo é cookie".

### 19.3 PostgreSQL

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §6); a justificativa abaixo é **inferida**.
- **Por quê:** domínio relacional; integridade garantida pelo banco (CHECKs, FKs `RESTRICT`, índices únicos **parciais**); `INSERT … ON CONFLICT … RETURNING`, `SELECT … FOR UPDATE`, `LATERAL`; `TIMESTAMPTZ`; histórico de leituras e agregações para o dashboard na mesma base.
- **Alternativa comum:** MySQL, SQLite ou um banco de séries temporais. **Trade-off:** o PostgreSQL é mais pesado de instalar que o SQLite e mais "exigente" para a equipe; em troca, as regras de integridade viram constraints que **nenhum bug de aplicação consegue violar**. Os testes rodam no mesmo SGBD de produção para não dar falsa confiança.

### 19.4 Scripts SQL como fonte de verdade; migrations como tradução fiel

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §6.1). **Por quê:** o SQL revisado à mão preserva comentários e nomes de constraint exatos; a validação de schema compara os dois. **Alternativa:** migrations como fonte. **Trade-off:** duas representações para manter (mitigado por `validar_schema.sh`).

### 19.5 Lixeira × dispositivo × instalação

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §10). **Por quê:** o ESP32 é hardware trocável e a lixeira é permanente; a instalação guarda **quando** cada par existiu e **a calibração de peso** daquele par; leituras apontam para a instalação, então trocar o ESP32 não toca no histórico. **Hoje a tela de instalação não pede calibração de peso** (peso é evolução futura).
- **Alternativa comum:** `leituras.lixeira_id` direto. **Trade-off:** mais simples, mas trocar o hardware misturaria históricos e calibrações. O custo da nossa escolha é um `JOIN` a mais e a regra "uma instalação ativa por lixeira e por dispositivo" (garantida por índices parciais).

### 19.6 Telemetria: bruto no ESP32, derivado no Laravel

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §11.1 e §11.4). **Por quê:** o ESP32 envia só o que **mediu**; a ocupação depende da geometria (cadastro, corrigível) e a fórmula é uma só (`Lixeira::ocupacaoPara`). Com o bruto guardado, dá para recalcular. **Alternativa:** o ESP32 enviar o percentual. **Trade-off:** menos processamento no servidor, mas perde auditoria e recalibração. Exemplo: `distancia_mm = 140` → `(260 − 140) ÷ (260 − 20) × 100 = 50 %` → 50 < 70 (sem alerta); `distancia_mm = 60` → 83 %; com UMA leitura ≥ 70 (desde a Etapa 34), abre `nivel_atencao`. **Limitação:** a fórmula ainda é sujeita a ajuste com o hardware real.

### 19.7 Idempotência por `(instalação, boot_count, sequencia)`

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §11.2; contrato de telemetria §8). **Por quê:** a rede reenvia; `ON CONFLICT DO NOTHING` preserva o primeiro `recebido_em`. **Alternativa:** *upsert* que atualiza a linha. **Trade-off:** o *upsert* perderia o instante real de recebimento. **Limitação:** o `boot_count` do simulador é um *namespace*, não uma contagem de boot (um futuro alerta de instabilidade não pode confundi-lo com reinício).

### 19.8 Alertas: limiares, histerese e uma leitura (antes, debounce)

- **Rótulo:** limiares 70/90/5 e estados: **decisão documentada** (`CLAUDE.md` §12); **UMA leitura abre e UMA fecha**: **decisão da equipe na Etapa 34** (até a Etapa 33 era debounce N = 3, com a simulação que o embasava em `CLAUDE.md` §12.1, mantida como histórico). **Por quê:** simplicidade para entender e demonstrar (a lixeira enche, uma leitura abre o alerta; uma leitura abaixo da histerese fecha). A histerese evita o alerta "piscando"; o custo é que uma leitura ruim isolada agora abre ou fecha alerta. **Reconhecer ≠ resolver:** o reconhecimento só diz "alguém viu"; resolver manualmente seria reabrir na leitura seguinte com a lixeira ainda cheia. **Estado derivado dos alertas** (sem coluna): uma fonte de verdade só.
- **Alternativa comum:** alerta por leitura acima do limiar, sem histerese. **Trade-off:** simples, mas gera dezenas de alertas por episódio. O custo da nossa escolha é a **sensibilidade a uma leitura ruim isolada** (sem debounce) e a necessidade da **fronteira temporal** para o dado antigo não reabrir alertas. **Limitação:** nenhum alerta de "dispositivo silencioso" (exige agendador).

### 19.9 Multiorganização: scope local, 404, Policy; superadmin institucional

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §7 e §8). **Por quê:** ver [seção 5](#5-autorização-e-isolamento-por-organização). Scope **local** (não global) porque a ingestão roda sem usuário e `DB::table()` não herda scope global. **404** para outra organização para não revelar que o id existe. **Policy** como segunda camada. **Superadmin institucional** por **privilégio mínimo**: ele cadastra organizações e designa o primeiro administrador; **não** vê dado operacional nem usuários internos (três camadas, cada uma suficiente).
- **Alternativas comuns:** Global Scope (mais automático, mas atinge a ingestão); biblioteca de multi-tenancy (proibida pelo projeto); superadmin que vê tudo (mais simples para suporte, mas concentra poder e risco de privacidade). **Trade-off:** o scope explícito pode ser esquecido (mitigado por Policy, `ArquiteturaRotasTest` e o teste "outra organização → 404" por endpoint); sem superadmin "todo-poderoso", o suporte a uma organização que perdeu todos os admins exige o comando de recuperação excepcional no servidor.

### 19.10 Simulação: real × simulado; simulador manual pela sessão

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §10.1 e §13, Etapas 16 e 30). **Por quê:** a simulação não tem arquitetura paralela: o simulador manual entra pelo mesmo `TelemetriaService` do ESP32, então exercita o caminho real, com sessão de admin em vez de token, e **nunca** com dispositivo `real`. **Alternativa:** escrever direto no banco. **Trade-off:** a leitura simulada passa pelas mesmas travas (mais lenta e com regras de horário monotônico), mas os dados são indistinguíveis de uma leitura real quanto às regras. **Limitação:** a origem manual só se distingue pelo `boot_count >= 2.000.000.000` (convenção provisória).

### 19.11 Formato único de erro

- **Rótulo:** **decisão documentada** (contrato de telemetria §4.1). **Por quê:** o firmware tem **um** caminho de tratamento de erro (status + `erro.codigo`). **Alternativa:** deixar os formatos nativos do Laravel. **Trade-off:** o `ErroApi` precisa converter todas as exceções (e foi preciso tratar 404/405, que ocorrem antes dos middlewares).

### 19.12 Locks pessimistas (`FOR UPDATE`) e transações curtas

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §10.3, §12.1), com a ordem fixa dispositivo → lixeira. **Por quê:** serializar quem grava na mesma lixeira/dispositivo (o rssi, o estado dos alertas e a "última leitura" dependem do que já foi gravado). **Alternativa:** controle otimista ou nenhum lock. **Trade-off:** o lock pode causar espera; mitigado deixando a validação **fora** da transação. **Limitação:** sem teste de concorrência real automatizado.

### 19.13 Instantes como texto e fuso fixo em UTC

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §6.6). **Por quê:** o formato `Y-m-d H:i:s` do Laravel perde fuso e frações; o texto ISO com `Z` não. **Alternativa:** confiar no fuso do servidor. **Trade-off:** os Services gravam por `DB::table()` em vez do Eloquent para controlar o formato.

### 19.14 Online/offline e estado derivados, não armazenados

- **Rótulo:** **decisão documentada** (`CLAUDE.md` §10.2 e §14). **Por quê:** um booleano ficaria desatualizado no instante em que o dispositivo cala. **Alternativa:** job agendado. **Trade-off:** cálculo a cada consulta (barato) em troca de nenhum estado para sincronizar.

### 19.15 Senha temporária gerada pelo sistema e redefinição administrativa

- **Rótulo:** **decisão documentada** (Etapa 24; `CLAUDE.md` §8). **Por quê:** quem cadastra não escolhe a senha de outra pessoa; o broker de e-mail foi desligado. **Alternativa:** convite por e-mail com link. **Trade-off:** quem cadastra **conhece** a temporária até a primeira troca (**limitação aceita**; evolução: convite por canal verificado).

### 19.16 Arquitetura em camadas: vantagens para manutenção e testes

Cada camada tem **um motivo para mudar**: a URL muda em `routes/`, a regra de permissão em Policies, a regra de negócio em Services, o formato JSON em Respostas, o schema em SQL/migrations. Os testes se encaixam por camada: `Unit` para funções puras (sem banco), `Feature` pelo Service (sem HTTP) e pela rota (com HTTP). **Custo:** mais arquivos e indireção do que um projeto de uma só camada, aceitável para um projeto acadêmico de várias regras de negócio (**justificativa técnica inferida**).

---

## 20. Glossário de arquivos

Só arquivos reais (caminhos relativos a `RenVia/backend/`, salvo indicação).

| Arquivo | Responsabilidade | Quando estudar |
|---|---|---|
| `routes/api.php` | Mapa de toda a API (50 rotas) e dos middlewares de cada grupo | **Primeiro.** Para saber o que existe e quem pode |
| `bootstrap/app.php` | Aliases de middleware, ordem de prioridade, conversão de exceções | Para entender erros e o throttle depois da autenticação |
| `app/Providers/AppServiceProvider.php` | Limitadores (`dispositivo`, `login`, `simulacao`), precisão de data, Sanctum só por sessão | Para as linhas "não remover" |
| `app/Http/Middleware/AutenticarDispositivo.php` | Autenticação do ESP32/simulador | Para a autenticação de dispositivo |
| `app/Http/Middleware/GarantirAcessoAtivo.php` | Usuário/organização ainda ativos a cada requisição | Para entender desativação com sessão aberta |
| `app/Http/Middleware/ExigirSenhaDefinida.php` | Barra a conta com senha pendente (primeiro acesso) | Para o fluxo de primeiro acesso |
| `app/Http/Middleware/ExigirPapelOrganizacional.php` | Barra o superadmin em rotas operacionais | Para o superadmin institucional |
| `app/Http/Middleware/ExigirCorpoJson.php` | 415/413/400 do corpo | Para entender por que JSON malformado dá 400 |
| `app/Services/TelemetriaService.php` | Ingestão de leituras | **O mais importante** do backend |
| `app/Services/AlertaService.php` | Histerese, fronteira temporal e uma leitura; `transicoes()` pura | Para a regra de alertas |
| `app/Services/RegraDeTempo.php` | Modos A/B e plausibilidade temporal | Para `medido_em` e `tempo_invalido` |
| `app/Services/ColetaService.php` | Coleta manual, deduplicação, resolução de alertas | Para o fluxo de coleta |
| `app/Services/EventoService.php` | Registro de eventos do dispositivo | Para `POST /eventos` |
| `app/Services/ConsultaLixeiras.php` | Consultas em lote, estado, origem, conectividade | Para o desempenho e as regras derivadas |
| `app/Services/SimulacaoManual.php` | Simulador manual do dashboard | Para a simulação |
| `app/Services/GestaoDeUsuarios.php` | Último admin, senhas temporárias, primeiro acesso | Para usuários e senhas |
| `app/Services/AdministracaoInicial.php` | Administrador inicial da organização | Para o onboarding de organização |
| `app/Services/InstalacaoService.php` | Criar/encerrar instalação com locks | Para o vínculo dispositivo–lixeira |
| `app/Services/CredencialDeDispositivo.php` | Gera o token `id.segredo` e o hash | Para a emissão de credencial |
| `app/Services/SenhaTemporaria.php` | Senha temporária por CSPRNG | Para o tamanho/alfabeto da senha |
| `app/Models/Lixeira.php` | `ocupacaoPara`, `distanciaPara`, `limiaresDeNivel` | Para as fórmulas |
| `app/Models/Instalacao.php` | `pesoKgPara`, escopo `ativa` | Para o peso e a instalação ativa |
| `app/Models/Usuario.php` | Autenticação, `temAcessoAtivo`, `precisaTrocarSenha` | Para o usuário |
| `app/Models/Dispositivo.php` | `registrarContato`, `$hidden` do hash | Para o contato do dispositivo |
| `app/Models/Concerns/IsoladoPorOrganizacao.php` | Scope `visivelPara` (por `organizacao_id`) | **Para o isolamento** |
| `app/Models/Concerns/IsoladoPorLixeira.php` | `visivelPara` por delegação | Para tabelas indiretas |
| `app/Policies/UsuarioPolicy.php` | Quem administra/redefine quem | Para permissões de usuário |
| `app/Policies/LixeiraPolicy.php` | Ver/coletar/administrar lixeira | Para permissões operacionais |
| `app/Policies/OrganizacaoPolicy.php` | Só superadmin | Para o cadastro institucional |
| `app/Http/Controllers/Api/V1/TelemetriaController.php` | Delegação da telemetria | Para ver um controller "fino" |
| `app/Http/Controllers/Api/V1/Auth/LoginController.php` | Login por sessão | Para o login |
| `app/Http/Controllers/Api/V1/Auth/PrimeiroAcessoController.php` | Conclui o primeiro acesso | Para o primeiro acesso |
| `app/Http/Controllers/Api/V1/ListarLixeirasController.php` | Lista do dashboard em 7 consultas | Para o N+1 evitado |
| `app/Http/Controllers/Api/V1/ColetaController.php` | Coleta manual e histórico | Para o fluxo de coleta |
| `app/Http/Controllers/Api/V1/ReconhecerAlertaController.php` | Reconhecer alerta | Para reconhecer × resolver |
| `app/Http/Controllers/Api/V1/SimulacaoController.php` | Rotas do simulador manual | Para a simulação |
| `app/Http/Controllers/Api/V1/Admin/*.php` | Administração (lixeiras, dispositivos, instalações, usuários, organizações) | Para o cadastro |
| `app/Http/Requests/Api/V1/TelemetriaRequest.php` | Envelope da telemetria | Para a validação em duas fases |
| `app/Http/Requests/Api/V1/Admin/CadastroRequest.php` | Base dos cadastros (papel antes da validação) | Para o 403 antes do 422 |
| `app/Http/Requests/Api/V1/Simulacao/EnviarLeituraSimuladaRequest.php` | Corpo do simulador (só ocupação) | Para os campos `prohibited` |
| `app/Http/Respostas/ErroApi.php` | Formato único de erro | Para entender qualquer erro da API |
| `app/Http/Respostas/LixeiraJson.php` | Mapper da lixeira; deriva estado e conectividade | Para a resposta da lista |
| `app/Http/Respostas/Tempo.php` | Instantes de saída e de entrada em consultas | Para datas |
| `app/Rules/Cnpj.php` | Formato do CNPJ (sem dígitos verificadores) | Para a decisão do CNPJ |
| `app/Exceptions/ErroDeSimulacao.php` | Recusa de negócio do simulador | Para erros do simulador |
| `app/Console/Commands/RecuperarAcessoAdmin.php` | Recuperação excepcional de admin | Para o caso "ninguém entra" |
| `config/sanctum.php`, `config/cors.php`, `config/auth.php`, `config/session.php`, `config/database.php` | Sanctum SPA, CORS, guard e broker, sessão em arquivo, fuso UTC | Para sessão e fuso |
| `database/migrations/` | 10 migrations (9 tabelas + `senha_definida_em`) | Para o schema no Laravel |
| `database/seeders/DatabaseSeeder.php` | Chama os 5 seeders | Para os dados iniciais |
| `tests/Feature/ArquiteturaRotasTest.php` | Inventário das rotas e regras de arquitetura | Para entender o que está travado |
| `tests/Feature/TelemetriaServiceTest.php` | Regra da telemetria | Para os casos-limite da ingestão |
| `tests/Unit/AlertaTransicoesTest.php` | Alertas sem banco | A regra mais didática |
| `scripts/validacao/validar_schema.sh` | Compara migrations × scripts SQL | Para alterar o schema |
| `scripts/fumaca/fumaca_sanctum.sh` | CSRF e cookies com servidor real | Para mexer em sessão |
| `../database/*.sql` (raiz) | Os 9 scripts SQL, fonte de verdade | Para o schema |
| `../CLAUDE.md` (raiz) | Contexto e decisões do projeto | Para saber **por que** |
| `../docs/api/contrato-*.md` | Contratos das rotas | Para o formato exato da API |

---

## 21. Glossário técnico

Cada termo: definição simples e **onde aparece no código**.

| Termo | Definição simples | Onde aparece |
|---|---|---|
| **API REST** | Interface em que programas conversam por HTTP, com recursos em URLs (`/lixeiras/1`) e verbos (GET lê, POST cria, PATCH altera) e dados em JSON | `routes/api.php` (50 rotas em `/api/v1`) |
| **Endpoint** | Uma URL + um método HTTP que faz uma coisa | Cada linha `Route::get/post/...` de `routes/api.php` |
| **Controller** | Recebe a requisição, delega e devolve a resposta; não decide regra de negócio | `app/Http/Controllers/Api/V1/TelemetriaController.php` |
| **Model** | Classe que representa uma tabela e suas relações (Eloquent) | `app/Models/Lixeira.php` |
| **Service** | Classe com a regra de negócio, sem depender de HTTP | `app/Services/TelemetriaService.php` |
| **Form Request** | Classe que valida (e às vezes autoriza pelo papel) uma requisição antes do controller | `app/Http/Requests/Api/V1/TelemetriaRequest.php` |
| **Middleware** | Camada que a requisição atravessa antes do controller; deixa passar ou barra | `app/Http/Middleware/AutenticarDispositivo.php` |
| **Policy** | Regra "este usuário pode fazer esta ação neste registro?" | `app/Policies/UsuarioPolicy.php` |
| **Scope** | Atalho de consulta reutilizável; `visivelPara` limita ao que o usuário pode ver | `app/Models/Concerns/IsoladoPorOrganizacao.php` |
| **Migration** | Arquivo PHP que descreve uma mudança no banco, versionada | `database/migrations/2026_10_05_000003_create_lixeiras_table.php` |
| **Seeder** | Popula o banco com dados iniciais | `database/seeders/UsuarioSeeder.php` |
| **Token** | Texto secreto que prova a identidade de um dispositivo | `Bearer <id>.<segredo>` em `AutenticarDispositivo.php`; emitido por `CredencialDeDispositivo.php` |
| **Hash** | Resumo de um segredo que não se reverte; permite conferir sem guardar o segredo | `dispositivos.token_hash` (bcrypt); cast `hashed` em `Usuario.php` |
| **Sessão** | Estado do usuário logado guardado no servidor, ligado a um cookie | `config/session.php` (arquivos em `storage/framework/sessions/`) |
| **CSRF** | Ataque em que outro site usa o cookie do usuário; defesa: cabeçalho `X-XSRF-TOKEN` | `config/sanctum.php` (`PreventRequestForgery`); `fumaca_sanctum.sh` |
| **Autenticação** | Provar **quem** é (login, token) | `LoginController.php`, `AutenticarDispositivo.php` |
| **Autorização** | Decidir **o que** quem já se provou pode fazer | `app/Policies/`, `CadastroRequest.php`, `ExigirPapelOrganizacional.php` |
| **Organização e isolamento** | Cada organização só vê seus dados (multi-tenancy) | `IsoladoPorOrganizacao.php`; `usuarios`/`lixeiras`/`dispositivos` têm `organizacao_id` |
| **Telemetria** | Dados medidos enviados pelo dispositivo | `POST /telemetria`; `TelemetriaService.php` |
| **Leitura bruta** | O que o sensor mediu (`distancia_mm`, `peso_raw`, `temperatura_c`, `rssi`), nunca sobrescrito | tabela `leituras`; `TelemetriaService::REGRAS_ITEM` |
| **Dado derivado** | Calculado pelo backend a partir do bruto (`ocupacao_pct`, `peso_kg`) | `Lixeira::ocupacaoPara`, `Instalacao::pesoKgPara` |
| **Idempotência** | Repetir a operação dá o mesmo resultado que fazê-la uma vez | `uq_leituras_idempotencia`; `insertOrIgnoreReturning` em `TelemetriaService::inserirLinhas` |
| **Histerese** | Folga entre os limites de abrir e de fechar um alerta | `Lixeira::limiaresDeNivel()` (`abre` × `fecha`) |
| **Debounce** | Exigir N leituras seguidas antes de mudar de estado. **Removido na Etapa 34** (era `AlertaService::N = 3`). | `CLAUDE.md` §12.1 (histórico) |
| **Rate limiting** | Limite de requisições por tempo e por chave | `AppServiceProvider.php` (`dispositivo`, `login`, `simulacao`) |
| **Transaction** | Conjunto de comandos SQL que vale tudo ou nada | `DB::transaction` em `TelemetriaService::gravar` |
| **Lock** | Trava de linha enquanto uma transação decide (`SELECT … FOR UPDATE`) | `Dispositivo::whereKey(...)->lockForUpdate()` em `TelemetriaService.php` |
| **Savepoint** | Ponto de retorno dentro de uma transação: se falhar, volta só até ele | Avaliação de alertas em `TelemetriaService::avaliarAlertas()` |
| **Store-and-forward** | O dispositivo guarda leituras que não conseguiu enviar e as manda depois | Retroativas em `AlertaService::avaliar()` (fronteira) |
| **Online/offline** | Conectividade derivada do último contato, **não** coluna | `ConsultaLixeiras::conectividade()` e `FATOR_OFFLINE` |
| **N+1** | Fazer 1 consulta por item em vez de 1 por lote | Evitado em `ConsultaLixeiras.php` (`LixeirasListagemTest` trava em 7 consultas) |
| **CHECK / índice parcial** | Regra do banco sobre uma linha / índice só das linhas que cumprem uma condição | `database/07_alertas.sql` (`uq_alertas_aberto`) |
| **CORS** | Regra do navegador sobre requisições entre origens | `config/cors.php` |

---

## 22. Perguntas que o professor pode fazer

**1. Por que Sanctum?**
O Sanctum é o pacote oficial do Laravel para autenticar uma SPA do mesmo domínio por **sessão e cookie** (com CSRF). Para o dashboard isso é mais seguro que guardar um token no navegador: o cookie é `HttpOnly` e o servidor pode encerrar a sessão. **Mas** não o usamos para dispositivos nem no modo token: o ESP32 usa um token próprio `id.segredo` com hash no banco, conferido por `AutenticarDispositivo`. Provas: `config/sanctum.php`, `AppServiceProvider` (busca de token desligada), `ArquiteturaRotasTest`.

**2. Qual a diferença entre autenticação e autorização?**
Autenticação responde "quem é você?" (login por sessão, token do dispositivo); autorização responde "o que você pode fazer?" (papel, Policy, scope por organização). No RenVia, um operador autenticado ainda recebe 403 ao tentar criar uma lixeira, e um admin da organização A recebe 404 ao pedir uma lixeira da B. Arquivos: `LoginController`/`AutenticarDispositivo` (autenticação); `app/Policies/` e `IsoladoPorOrganizacao` (autorização).

**3. Por que PostgreSQL?**
Porque o domínio é relacional e a integridade importa: CHECKs, chaves estrangeiras `RESTRICT`, índices únicos **parciais** (no máximo uma instalação ativa por lixeira, um alerta aberto por tipo), `ON CONFLICT … RETURNING` para a idempotência, `FOR UPDATE` para as travas, `LATERAL` para consultas rápidas. Os testes rodam no mesmo SGBD. Decisão em `CLAUDE.md` §6; a justificativa é técnica.

**4. Por que o ESP32 não calcula a ocupação?**
Porque a fórmula depende da geometria da lixeira, que é cadastro do backend e pode ser corrigida (hoje a altura da REN-001 é uma estimativa). O ESP32 envia só o bruto (`distancia_mm`); o Laravel calcula (`Lixeira::ocupacaoPara`) e grava os dois. Assim dá para recalcular o histórico e há uma única implementação da fórmula. Limitação: a fórmula ainda será ajustada com o hardware real.

**5. O que acontece se o ESP32 ficar offline?**
O `ultimo_contato_em` para de ser atualizado, e o dashboard passa a mostrar `offline` quando passam mais de 3 × `intervalo_envio_s` (45 min na lixeira padrão). O firmware guarda as leituras e as reenvia depois, em lotes; o backend aceita (até 30 dias para dispositivo real) e não duplica, graças à idempotência. Leituras retroativas não abrem nem fecham alertas. Limitação: não existe alerta de "dispositivo silencioso".

**6. Como evitamos alertas falsos?**
Com **histerese** (o alerta abre em 90 % e só fecha abaixo de 85 %) e, desde a Etapa 34, **uma leitura** basta para abrir ou fechar (não há mais debounce de 3 leituras). Uma **fronteira temporal** (maior leitura e maior coleta já conhecidas) impede que leitura antiga reabra alerta encerrado, e um índice único parcial impede dois alertas abertos do mesmo tipo. Custo: uma leitura ruim isolada passa a abrir ou fechar alerta. Arquivos: `AlertaService::transicoes()` e `fronteira()`.

**7. Como sabemos se uma lixeira é simulada?**
Pelo dado: `dispositivos.tipo` do dispositivo da **instalação ativa** (`real` ou `simulado`), exposto como `origem` pela API (`ConsultaLixeiras::origem`). Nunca por prefixo de código. O dashboard distingue pela forma (selo sólido × tracejado). Leituras do simulador manual ainda se distinguem pelo `boot_count >= 2.000.000.000` (convenção provisória).

**8. O que aconteceu com o simulador Python?**
Foi um programa externo que gerou o histórico simulado de teste e o enviava pela **API pública** com o token do dispositivo simulado (`POST /telemetria`). Foi substituído pelo simulador web, uma tela do dashboard em que o **admin** envia **uma** leitura com a ocupação escolhida, autenticado por **sessão**, pela rota `/simulacao/...`, e o programa Python foi removido (Etapa 32). Os dados que ele gerou continuam no banco, identificados como de dispositivos `simulado`. Os dois caminhos acabam no mesmo `TelemetriaService`, então passam pelas mesmas validações, idempotência e alertas.

**9. Como a plataforma identifica as prioridades de coleta?**
Quem monta a fila é o **frontend** (`frontend/src/features/mapa/prioridades.ts`), com dados que o backend fornece: alertas abertos (`GET /alertas`) e, por lixeira, ocupação da última leitura, estado e conectividade (`GET /lixeiras`). A fila é uma lista só, ordenada por maior ocupação operacional. O backend não tem endpoint de prioridade nem de rota. Limitação: "online" vem do último contato, não de medição recente.

**10. Por que lixeira, dispositivo e instalação são entidades separadas?**
Porque o ESP32 é trocável e a lixeira é permanente. A instalação registra o vínculo no tempo e guarda a calibração de peso; as leituras apontam para a instalação, então trocar o hardware não mistura nem perde o histórico. Índices parciais garantem uma instalação ativa por lixeira e por dispositivo.

**11. O que é idempotência e como vocês a garantem?**
Reenviar a mesma leitura não pode gravá-la duas vezes. Cada leitura tem `(instalacao, boot_count, sequencia)` único; o `INSERT … ON CONFLICT DO NOTHING` ignora a repetição e o item volta `duplicada`, preservando o `recebido_em` original. O reenvio é seguro porque o firmware reenvia após timeout.

**12. Como impedem que uma organização veja dados de outra?**
O `organizacao_id` nunca vem do frontend: é derivado do usuário logado. Toda consulta de usuário usa o scope `visivelPara` e a Policy; um registro de outra organização não aparece e dá 404, igual a id inexistente. Há testes "outra organização por ID → 404" por endpoint e um teste de arquitetura que trava o inventário das rotas.

**13. Por que 404 e não 403 quando o recurso é de outra organização?**
Para não revelar que o id existe em outra organização: a resposta é idêntica à de um id inexistente. 403 fica para quando o recurso é visível, mas o papel não pode fazer a ação.

**14. Por que o token do dispositivo é guardado como hash? E se ele vazar?**
Para que um vazamento do banco não entregue as credenciais: o banco tem só o bcrypt do segredo. O token em claro aparece uma única vez, ao emitir. Se um token vazar, o admin **rotaciona** (`POST /dispositivos/{id}/token`) e o anterior deixa de valer na hora.

**15. Por que o superadmin não vê as lixeiras?**
Privilégio mínimo (Etapa 24): ele cadastra organizações e designa o primeiro administrador; os dados operacionais e as contas internas pertencem a cada organização. São três camadas, cada uma suficiente: middleware (403), scopes vazios e Policies. Trade-off: para recuperar uma organização sem admin é preciso o comando `renvia:recuperar-acesso-admin` no servidor.

**16. O que é CSRF e onde ele se aplica?**
É o ataque em que um site malicioso aproveita o cookie de sessão do usuário para disparar uma requisição que altera estado. A defesa é exigir o cabeçalho `X-XSRF-TOKEN`. Aplica-se às rotas de **usuário** que alteram estado; **não** às rotas de dispositivo (sem cookie). O PHPUnit desliga o CSRF, então ele é verificado pelo script `fumaca_sanctum.sh`.

**17. Por que ordenam as leituras por `medido_em` e não por `recebido_em`?**
Porque leituras retroativas (fila descarregada após uma queda) chegam agora com `medido_em` antigo. Ordenar por chegada mostraria um valor antigo como "o último". O desempate é o `id`.

**18. O que acontece se duas requisições chegarem ao mesmo tempo?**
A ingestão trava a linha do dispositivo e da lixeira (`SELECT … FOR UPDATE`, nessa ordem) numa transação curta; a segunda espera a primeira e vê as leituras como `duplicada`. Limitação: não há teste de concorrência real automatizado para a telemetria; há um script de concorrência real só para o simulador manual.

**19. Por que os testes rodam em PostgreSQL e não em SQLite?**
Porque o sistema depende de recursos do PostgreSQL (índices parciais, `ON CONFLICT … RETURNING`, `FOR UPDATE`, `jsonb`, `TIMESTAMPTZ`); testar em SQLite daria falsa confiança. O `phpunit.xml` força `renvia_test` para nunca tocar no banco de desenvolvimento.

**20. Qual a diferença entre histerese e debounce (e por que só temos histerese)?**
Histerese: limites **diferentes** para abrir e fechar (90 abre, 85 fecha). Debounce: exigir **N leituras seguidas** do mesmo lado do limite. A histerese resolve a oscilação em torno do limiar; o debounce resolveria a leitura isolada errada. Até a Etapa 33 usávamos as duas (N = 3); desde a Etapa 34 **só a histerese**, por decisão da equipe (simplicidade de demonstração), assumindo o custo de uma leitura ruim isolada agora mexer no alerta.

**21. O frontend esconde botões. Isso basta como segurança?**
Não. Qualquer pessoa pode chamar a API diretamente. A segurança é imposta no backend: middleware de papel, Form Request, scope por organização e Policy. O frontend é só apresentação.

**22. O que acontece se a avaliação de alertas falhar?**
Roda num *savepoint* dentro da mesma transação do `INSERT`: se falhar, as leituras já inseridas são gravadas, o erro vai para o log e a resposta ao dispositivo continua 200; o próximo lote recupera o estado (ele é derivado do banco). Limitação: um episódio que abriu e fechou dentro do lote que falhou se perde. Deadlock e queda de conexão derrubam a transação inteira (500) e o firmware reenvia.

**23. Como a senha temporária é protegida?**
É gerada pelo sistema com `random_int` (CSPRNG), tem ~93 bits de entropia, só o hash vai ao banco, o texto claro sai uma única vez na resposta (`Cache-Control: no-store`), e a conta fica "pendente": `senha.definida` bloqueia toda rota até a primeira troca. Limitação aceita: quem cadastra a conhece até a troca.

**24. Quais as principais limitações do backend hoje?**
Sem alertas `dispositivo_silencioso` e `temperatura_anomala`; sem coletas RFID/inferida; fórmula da ocupação e `FATOR_OFFLINE` a ajustar com o ESP32 real; estratégia de relógio do ESP32 indefinida; dispositivos de uma organização desativada continuam enviando; sem teste de concorrência real da telemetria; rate limit por IP em falhas de autenticação do dispositivo não implementado; peso não é funcionalidade operacional do MVP. Todas registradas em `CLAUDE.md`.

---

## 23. Coisas que surpreendem

Resumo de armadilhas que já apareceram:

1. **O limite de 10 requisições/minuto é por dispositivo e vale para todas as rotas de dispositivo** (`/dispositivo`, `/telemetria`, `/eventos`). Ao testar à mão com `curl`, cada `GET /dispositivo` consome o mesmo balde. Passou de 10 no mesmo minuto: 429 com `Retry-After`. Token errado **não** consome o balde.
2. **Reenvio devolve `recebido_em` novo, mas o banco guarda o original.** A resposta de uma `duplicada` traz o instante da requisição atual; a linha em `leituras` mantém o `recebido_em` do primeiro recebimento.
3. **O `psql` mostra horas no seu fuso local, e o Laravel grava em UTC.** `15:38-03` e `18:38 UTC` são o mesmo instante. Use `select col at time zone 'UTC' from ...`.
4. **`updated_at` não muda em `ultimo_contato_em`, `rssi` e `firmware`.** É proposital (estado de comunicação, não cadastro) e acontece porque usamos `toBase()->update()`. Se usar `save()`, passa a mudar.
5. **Não há trigger de `updated_at`.** Quem o mantém é o Eloquent; um `UPDATE` direto no SQL precisa atualizá-lo (os Services que gravam por `DB::table()` o preenchem na mão).
6. **O token do dispositivo real só existe em claro na resposta de criar ou rotacionar** (e na saída do seeder). O banco guarda o hash. Perdeu? Rotacione. **Dispositivo simulado nasce sem token utilizável**; o token só é emitido quando o admin pede a rotação.
7. **Há duas pastas `database/`:** `RenVia/database/` (scripts SQL) e `RenVia/backend/database/` (migrations e seeders). Não confundir nem juntar.
8. **O `/api/v1/health` não toca no banco:** responde 200 mesmo com o PostgreSQL parado. Diz se a **API** está de pé, não se o sistema funciona.
9. **O alerta nasce na primeira leitura que atinge o limiar (desde a Etapa 34).** A lixeira lê 90 % às 10:00 e o alerta crítico abre na hora, com `aberto_em` de 10:00; fecha na primeira leitura abaixo de 85 %. Alertas anteriores à Etapa 34 mantêm o critério antigo (3 leituras seguidas), sem reprocessamento.
10. **`aberto_em` pode ser muito anterior a `created_at`.** `aberto_em` usa o `medido_em` da leitura; `created_at` é o instante em que o backend gravou. Num histórico enviado de uma vez, a diferença chega a semanas.
11. **Leitura retroativa não abre nem fecha alerta.** Uma leitura com `medido_em` anterior ao maior já gravado da lixeira entra no histórico mas não é avaliada. O histórico simulado só gera alertas certos se enviado **do mais antigo ao mais recente, numa passada única**.
12. **`duplicada` num lote do simulador não é defeito:** se a resposta demora mais que o timeout do cliente, ele reenvia e recebe `duplicada` (README do simulador).
13. **Um bug na avaliação dos alertas não derruba a ingestão.** O erro vai para o log (`storage/logs`) com nível `error`, e a resposta é 200. Para saber se algo falhou em silêncio, olhe o log.
14. **`localhost` e `127.0.0.1` são sites diferentes para o cookie.** Login 403, 419, ou 200 seguido de 401 no `/auth/me` costumam ser isso, não bug de código. Use o mesmo nome de host nos dois lados.
15. **Nos testes o CSRF não é verificado, e cookies e cabeçalhos persistem entre requisições.** Por isso os testes de sessão usam `novaRequisicao()` e `outroNavegador()`, e o CSRF real é conferido pelo script de fumaça.
16. **`composer require "pacote:^X"` pelo `composer.bat` perde o `^`** (escape do `cmd.exe`); chame o `composer.phar` direto pelo PHP (`CLAUDE.md` §9.1).
17. **O superadmin recebe 403 em tudo o que é operacional, e lista vazia nunca é a resposta.** Foi feito de propósito: uma lista vazia pareceria "não há dados".
18. **Conta com senha temporária faz login, mas qualquer rota (exceto 4) responde 403 `senha_pendente`.** O 401 e o 403 vêm em ordem fixa: `auth:sanctum` → `usuario.ativo` → `senha.definida` → `papel.organizacional`.
19. **Reconhecer não resolve.** O alerta reconhecido continua aberto; só fecha por histerese ou por coleta.
20. **"Online" não quer dizer "medição recente".** Vem de `ultimo_contato_em`, não de `medido_em`.
21. **A lixeira de outra organização dá 404, e não 403,** e o 404 é idêntico ao de id inexistente.
22. **O simulador manual não aceita `boot_count`, horário nem dispositivo do navegador** (422 `prohibited`): tudo é decidido pelo servidor, e a ocupação gravada pode diferir da pedida (`exata: false`) em lixeiras de curso útil pequeno.
23. **A geometria da lixeira trava quando há leituras** (409 `geometria_com_leituras`): corrigir a altura de uma lixeira com histórico não é possível pela API, e não existe recálculo do histórico.

---

## 24. Observações encontradas durante a documentação

Divergências, achados e pendências, factuais e **sem alteração de código**. (Revisão da Etapa 31, 2026-11-19.)

### Divergências entre comentários/CLAUDE.md e o código

1. **Comentário desatualizado em `routes/api.php` (linha ~109):** diz que o simulador manual é "Desabilitado por padrão (`config/renvia.php`)". Não existe `config/renvia.php`, e a decisão vigente (`CLAUDE.md` §13) é que o simulador **não** tem habilitação por ambiente; `SimulacaoManualTest::test_o_simulador_nao_depende_de_variavel_de_ativacao_nem_de_configuracao` trava isso. O mesmo texto ("desabilitado por padrão") está num comentário de `tests/Feature/ArquiteturaRotasTest.php` (inventário, bloco da Etapa 30).
2. **`ExigirSenhaDefinida` (docblock) e `Usuario::precisaTrocarSenha()` (docblock)** listam só `/auth/me`, `/auth/senha` e `/auth/logout` como rotas liberadas; desde a Etapa 27 `PUT /auth/primeiro-acesso` também é liberada (o **código das rotas** está correto). A mensagem de `ErroApi::senhaPendente()` cita só `PUT /api/v1/auth/senha`.
3. **`ListarLixeirasController` (docblock)** diz que o scope "decide pelo papel (superadmin vê todas ...)": desde a Etapa 24 o superadmin recebe 403 antes (middleware) e o scope devolve vazio.
4. **`ReconhecerAlertaController` (docblock)** diz que "operador, admin e superadmin podem reconhecer": `AlertaPolicy::reconhecer` nega ao superadmin e a rota exige `papel.organizacional`.
5. **`Admin/LixeiraController::criar()` (comentário)** diz que "organizacao_id vem do request só para o superadmin": `CadastroRequest::regraDeOrganizacaoNaCriacao()` é `prohibited` para todos; a organização é sempre a do admin logado.
6. **`Auth/LoginController` (docblock)** menciona "o axios faz isso sozinho"; o frontend usa `fetch` (`frontend/src/api/cliente.ts`), sem axios.
7. **`CLAUDE.md`:** §9.1 fala em "17 verificações" da fumaça e §15 (Etapa 27) em "24"; o cabeçalho de `fumaca_sanctum.sh` diz 24. **`CLAUDE.md` §13** usa "qualquer papel" para rotas como `GET /dispositivos` e `POST /alertas/{id}/reconhecer`, entendendo-se papéis organizacionais (admin e operador): o superadmin recebe 403.
8. **`Lixeira.php`:** o docblock de `limiaresDeNivel()` aparece **acima** da constante `PADROES` e de `errosDeConfiguracao()`, e não do método que descreve (cosmético).
9. **`AppServiceProvider`:** o comentário do limitador `login` aparece antes do bloco do `simulacao` (ordem de comentários embaralhada; cosmético).

### Duplicações e nomes

10. **Quatro métodos `salvar()` quase idênticos** (savepoint + `UniqueConstraintViolationException` → `ValidationException`): `GestaoDeUsuarios::salvar` (público), e privados em `Admin/DispositivoController`, `Admin/LixeiraController` e `Admin/OrganizacaoController`.
11. **Limites de tempo duplicados:** o piso `2025-01-01T00:00:00Z` está em `RegraDeTempo::LIMITE_RETROATIVO_SIMULADO` (a cópia que existia em `ProvisionarSimulados::PISO_TEMPO` saiu com o comando, na Etapa 32); os limites de 30 dias e 5 minutos estão em `RegraDeTempo` (privados) e em `RegistrarColetaRequest` (constantes próprias).
12. **Dois `DispositivoController`** (`Api/V1/DispositivoController`, o diagnóstico do dispositivo, e `Api/V1/Admin/DispositivoController`, a administração): nomes iguais em namespaces diferentes; o `routes/api.php` os distingue pelo alias `Admin\`.
13. **Requests de listagem fora do padrão de pasta:** `Admin/ListarDispositivosRequest` e `Admin/ListarUsuariosRequest` estendem `ListarPaginadoRequest` (não `CadastroRequest`), então **não** barram por papel; quem barra é a Policy no controller.

### Pendências e limitações conhecidas (não resolvidas)

14. Organização desativada **não** barra a telemetria dos dispositivos dela (`AutenticarDispositivo` só confere `dispositivos.ativo`).
15. Não há teste automatizado de concorrência real da telemetria nem da regra do último admin; o script manual de telemetria em paralelo está **pendente**.
16. Rate limit por IP em falhas de autenticação do dispositivo e mitigação do tempo do bcrypt não implementados.
17. `FATOR_OFFLINE`, fórmula da ocupação, janela de deduplicação de coleta (60 s) e `AlertaService::N` são **constantes a ajustar** depois dos testes com o ESP32 real.
18. A listagem `GET /lixeiras` não traz `intervalo_envio_s`; a classificação "online" por conectividade não garante medição recente (critério de frescor de `medido_em` é pendência de backend, não definida).
19. `/alertas` sem filtro de situação faz *Seq Scan*; avaliar índice quando `alertas` passar de alguns milhares de linhas (mudança de schema, começa no SQL).
20. `routes/web.php` e `routes/console.php` são do scaffold, sem uso do projeto; `routes/web.php` ainda define a rota `/` que devolve a view `welcome`.

### Itens deste documento que não foram conferidos por execução

- Contagem de **~530 métodos de teste** é estática (`grep`); nenhuma suíte foi executada nesta revisão.
- O **nome do cookie de sessão** (`renvia-session`, citado em `CLAUDE.md`) deriva de `APP_NAME` (`config/session.php`); o `.env` não foi lido.
- O comportamento do `EnsureFrontendRequestsAreStateful` e do `AuthenticateSession` (pacote Sanctum, em `vendor/`) é descrito pelos comentários do projeto, por `config/sanctum.php` e pelos testes; o código do pacote não foi relido.
- Os números de desempenho da seção 14 (0,7 ms; 22,9 ms; 45,8 ms) e a simulação do debounce (seção 11, hoje só histórico) são **dados registrados** nas Etapas 17 e 19; não foram remedidos (o banco `renvia` não foi acessado).
- O exemplo "5,4 dias em atenção" da versão anterior deste documento foi **removido**: dependia de dados do banco `renvia` regenerados em 2026-11-02, e o banco foi repovoado depois pela carga de demonstração de 2026-11-16 (`CLAUDE.md` §15, Etapa 30); não é verificável sem consultar o banco.
