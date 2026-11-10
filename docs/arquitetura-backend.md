# RenVia — Arquitetura do backend

Guia para quem vai trabalhar no backend (`RenVia/backend/`) e não acompanhou a construção. Pressupõe pouca familiaridade com Laravel.

**Como ler:** a seção 1 mostra o caminho de uma requisição, do ESP32 até o PostgreSQL. É a mais importante: se você ler só uma, leia essa. A seção 2 explica os conceitos do domínio. A seção 3 percorre as pastas, uma a uma.

**Este documento não repete o que já está escrito em outro lugar.** Ele remete a:

- `docs/api/contrato-telemetria.md` (chamado de **contrato**): o formato exato da API, a tabela de erros e as decisões de protocolo.
- `CLAUDE.md`: as regras do projeto e as decisões já tomadas.
- `database/*.sql` (na raiz do repositório): os scripts SQL, fonte de verdade da modelagem.

**Estado do documento.** Escrito na Etapa 15 e atualizado nas Etapas 17 (alertas de nível e comandos dos dispositivos simulados) e 18 (autenticação de usuários e isolamento por organização). Rotas de dispositivo: `GET /api/v1/health`, `GET /api/v1/dispositivo` e `POST /api/v1/telemetria`. Rotas de usuário: login, logout, `/auth/me`, troca da própria senha e redefinição administrativa de senha (`docs/api/contrato-usuarios.md`). Existem os alertas de nível (`nivel_atencao` e `nivel_critico`), gerados dentro da ingestão de telemetria. Não existem ainda eventos, coletas, os alertas `temperatura_anomala` e `dispositivo_silencioso`, nem as consultas para o dashboard (Etapa 19). Onde um conceito é descrito mas ainda não existe no código, o texto avisa.

**Fora do backend:** a pasta `RenVia/simulador/` (Python, sem dependências) gera leituras sintéticas e as envia por esta mesma API, como o ESP32 enviará. Tem README próprio e não é descrita aqui; o que interessa a quem lê este documento é que ela usa a API pública, sem acesso ao banco, e que o backend tem dois comandos para prepará-la (seção [`app/Console/Commands/`](#appconsolecommands)).

---

## Sumário

1. [O caminho de uma requisição](#1-o-caminho-de-uma-requisição)
2. [Conceitos do RenVia](#2-conceitos-do-renvia)
3. [Pasta por pasta](#3-pasta-por-pasta)
   - [`app/Models/`](#appmodels)
   - [`app/Http/Controllers/`](#apphttpcontrollers)
   - [`app/Http/Middleware/`](#apphttpmiddleware)
   - [`app/Http/Requests/`](#apphttprequests)
   - [`app/Http/Respostas/`](#apphttprespostas)
   - [`app/Policies/`](#apppolicies)
   - [`app/Services/`](#appservices)
   - [`app/Console/Commands/`](#appconsolecommands)
   - [`app/Providers/`](#appproviders)
   - [`bootstrap/app.php`](#bootstrapappphp)
   - [`routes/`](#routes)
   - [`config/`](#config)
   - [`database/migrations/`](#databasemigrations)
   - [`database/seeders/`](#databaseseeders)
   - [`tests/`](#tests)
   - [`backend/scripts/validacao/`](#backendscriptsvalidacao)
   - [`backend/scripts/alertas/`](#backendscriptsalertas)
4. [Coisas que surpreendem](#4-coisas-que-surpreendem)

---

## 1. O caminho de uma requisição

### O que é um *middleware*, em uma frase

Um middleware é uma camada que a requisição atravessa **antes** de chegar ao controller. Cada camada pode deixar a requisição passar ou encerrá-la na hora com uma resposta de erro. Pense em portas em fila: a requisição só chega à última se abrir todas as anteriores.

### O que acontece quando o ESP32 manda uma leitura

```
POST /api/v1/telemetria
  Authorization: Bearer 1.<segredo de 43 caracteres>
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

Se qualquer etapa falhar, a requisição **para ali** e as seguintes não rodam. A exceção é a etapa 8: se a avaliação dos alertas falhar, as leituras já inseridas **são gravadas mesmo assim** (ver o passo 8). Todo erro sai no mesmo formato JSON (seção [`app/Http/Respostas/`](#apphttprespostas)):

```json
{"erro": {"codigo": "nao_autenticado", "mensagem": "Token ausente ou inválido.", "detalhes": {}}}
```

O firmware decide pelo **status HTTP** e por `erro.codigo`. A `mensagem` é só para humanos.

### Passo a passo: o que pode dar errado em cada etapa

#### 0. Roteamento

Antes de qualquer middleware o Laravel procura uma rota que combine com o método e o caminho.

| Problema | HTTP | `erro.codigo` |
|---|---|---|
| Caminho não existe (`/api/v1/telemetri`) | 404 | `rota_nao_encontrada` |
| Método errado (`GET /api/v1/telemetria`) | 405 | `metodo_nao_permitido` (com cabeçalho `Allow`) |

O formato único vale também aqui, porque o `bootstrap/app.php` converte toda exceção de caminho `api/*`, mesmo sem `Accept: application/json`.

#### 1. `dispositivo` — `AutenticarDispositivo`

Lê `Authorization: Bearer <id>.<segredo>`, busca o dispositivo pela chave primária, confere o segredo com bcrypt (`Hash::check`), checa se está ativo, registra o contato e procura a instalação ativa. O contrato descreve o algoritmo em §2.4.

| Problema | HTTP | `erro.codigo` |
|---|---|---|
| Cabeçalho ausente, fora do formato, id inexistente **ou** segredo errado | 401 | `nao_autenticado` (as quatro causas dão resposta idêntica, para não revelar se o id existe) |
| Token correto, mas `dispositivos.ativo = false` | 403 | `dispositivo_inativo` |
| Token correto e ativo, mas sem instalação ativa em nenhuma lixeira | 409 | `sem_instalacao_ativa` |

Efeito colateral: toda requisição com token correto de dispositivo **ativo** atualiza `dispositivos.ultimo_contato_em`, **inclusive a que termina em 409**. O 401 e o 403 não registram contato. Se a requisição passar, ela carrega o dispositivo e a instalação para as etapas seguintes.

#### 2. `throttle:dispositivo` — limite de requisições

10 requisições por minuto **por dispositivo**, em um único balde para todas as rotas de dispositivo (`/dispositivo` e `/telemetria` dividem o mesmo limite).

| Problema | HTTP | `erro.codigo` |
|---|---|---|
| 11ª requisição dentro do mesmo minuto | 429 | `limite_excedido` (com `Retry-After`) |

O throttle roda **depois** da autenticação de propósito: o balde é por `dispositivo_id`, e esse id só é conhecido depois do passo 1. Requisição com token errado, portanto, **não** consome o limite do dispositivo. Os cabeçalhos `X-RateLimit-Limit` e `X-RateLimit-Remaining` aparecem nas respostas.

#### 3. `corpo.json` — `ExigirCorpoJson`

Só nos `POST`. Confere o corpo **antes** de qualquer interpretação, nesta ordem:

| Problema | HTTP | `erro.codigo` |
|---|---|---|
| `Content-Type` diferente de `application/json` (parâmetros como `; charset=utf-8` são aceitos) | 415 | `tipo_nao_suportado` |
| Corpo com mais de 16384 bytes (16384 exatos ainda passam) | 413 | `corpo_grande_demais` |
| Corpo vazio ou JSON malformado | 400 | `json_invalido` |

Existe como middleware porque o Laravel **não** reclama de JSON malformado: ele transforma em array vazio, e o erro viraria um 422 ("leituras obrigatório") em vez do 400 que o contrato pede. Como fica depois do `dispositivo` e do `throttle`, um corpo ruim de dispositivo autenticado **ainda registra contato e consome o limite**.

#### 4. `TelemetriaRequest` — validação do envelope

Valida só a "embalagem" da requisição: `leituras` (obrigatório, lista de 1 a 50), `firmware` (opcional, texto de 1 a 32 caracteres) e `uptime_envio_ms` (opcional, inteiro ≥ 0).

| Problema | HTTP | `erro.codigo` |
|---|---|---|
| `leituras` ausente, fora de 1–50, ou objeto no lugar de lista; `firmware` ou `uptime_envio_ms` inválidos | 422 | `validacao_falhou`, com `detalhes` por campo |

Envelope inválido derruba a **requisição inteira**: nada é gravado. Os **itens** de `leituras` não são validados aqui (ver passo 6).

#### 5. `TelemetriaController`

Não decide nada. Pega a instalação e o dispositivo que o middleware deixou na requisição, chama `TelemetriaService::processar()`, e monta o JSON de resposta (`resumo`, `resultados`, `configuracao.intervalo_envio_s`, `recebido_em`). Não tem erro próprio.

#### 6. `TelemetriaService` — o coração do endpoint

Aqui a regra é diferente: **um item ruim não derruba o lote.** A resposta é **200** e cada item recebe um `status`.

| Situação do item | `status` | `erro.codigo` | O que o firmware faz |
|---|---|---|---|
| Gravado | `aceita` | — | remove da fila |
| Mesma chave `(instalação, boot_count, sequencia)` já existe | `duplicada` | — | remove da fila (**não é erro**) |
| Campo faltando, fora da faixa ou do tipo errado; `medido_em`/`uptime_ms` inconsistentes | `rejeitada` | `validacao_falhou` | remove da fila e registra o bug |
| Horário da medição fora da janela de plausibilidade | `rejeitada` | `tempo_invalido` | remove da fila e registra o bug |
| O banco recusou a linha por causa dos dados (bug do backend) | `rejeitada` | `erro_persistencia` | remove da fila; o problema é nosso |

Só falhas que **não** vêm dos dados viram erro de requisição: queda de conexão ou *deadlock* com o PostgreSQL dão **500** `erro_interno`, e o firmware reenvia o lote depois (seguro, por causa da idempotência).

#### 7. PostgreSQL

Dentro de uma transação curta: trava a linha do dispositivo e, logo depois, a da lixeira (`SELECT … FOR UPDATE`, sempre nessa ordem), descobre o maior `medido_em` já conhecido, insere o lote em um único `INSERT … ON CONFLICT DO NOTHING RETURNING` e, se for o caso, atualiza `rssi` e `firmware` do dispositivo. O que voltou no `RETURNING` é `aceita`; o que não voltou é `duplicada`.

#### 8. `AlertaService` — alertas de nível

Roda **depois do INSERT e dentro da mesma transação**, só com as leituras `aceita` (uma `duplicada` ou `rejeitada` nunca reavalia). Decide se alguma leitura **abre ou fecha** um alerta de atenção ou crítico. Os alertas **não aparecem na resposta**: a resposta continua sendo a do passo 6.

| Situação | O que acontece |
|---|---|
| 3 leituras seguidas ≥ limiar, sem alerta aberto desse tipo | abre o alerta (`INSERT` em `alertas`) |
| 3 leituras seguidas < limiar − histerese, com o alerta aberto | fecha o alerta (`UPDATE`, `motivo_resolucao = 'histerese'`) |
| Leitura com `medido_em` **anterior** ao maior já gravado da lixeira (lote retroativo) | é gravada, mas **não** abre nem fecha nada, e nenhum alerta já gravado é reescrito |
| A avaliação lança erro (bug nosso) | volta só até o **savepoint**: as leituras ficam gravadas, o erro vai para o log e a resposta continua 200. O lote seguinte recupera o estado sozinho |
| Deadlock ou queda de conexão (SQLSTATE classes 40 e 08) | invalida a transação inteira: 500 `erro_interno`, o firmware reenvia |

**Por que na mesma transação:** se a avaliação rodasse depois do commit e falhasse, o reenvio do lote voltaria `duplicada`, nunca reavaliaria, e a transição se perderia de vez. **Por que num savepoint:** um bug no `AlertaService` não pode parar toda a ingestão de leituras. O conceito está na seção [Histerese e debounce](#histerese-e-debounce-por-que-o-alerta-abre-em-90--e-fecha-em-85-).

### O que acontece com cada dado, de ponta a ponta

Exemplo real, verificado na Etapa 15 contra o banco `renvia`. A lixeira REN-001 tem `altura_util_mm = 260` e `zona_morta_mm = 20`.

| Entrada | Saída gravada em `leituras` |
|---|---|
| `distancia_mm: 140` | `distancia_mm = 140` (bruto, intocado) e `ocupacao_pct = 50` (derivado: (260 − 140) ÷ (260 − 20) × 100) |
| `rssi: -67` | `rssi = -67`; também vira `dispositivos.rssi` (é a medição mais recente conhecida) |
| `medido_em: "…18:37:47Z"` | `medido_em = 18:37:47+00` |
| (não enviado) | `recebido_em` = relógio do servidor, no instante em que a requisição chegou |

Se o **mesmo** payload for reenviado, a resposta é 200 com `status: "duplicada"` e a linha no banco **continua sendo uma só, com o `recebido_em` original**. A resposta, porém, traz o `recebido_em` da requisição **nova**: o campo da resposta diz "quando recebi *este* envio", não "quando a leitura foi gravada".

### E quando é o React que chama (Etapa 18)

O usuário do dashboard não usa token: usa **sessão por cookie** (Sanctum em modo SPA). O caminho é outro grupo de rotas, e os dois grupos não se misturam: o token do ESP32 não vale numa rota de usuário, e a sessão de um usuário não vale numa rota de dispositivo.

```
GET  /sanctum/csrf-cookie      → cookie XSRF-TOKEN (uma vez, antes do login)
POST /api/v1/auth/login        (cabeçalhos: Origin do frontend, X-XSRF-TOKEN)
       │
  1. EnsureFrontendRequestsAreStateful (Sanctum)
       │   origem em SANCTUM_STATEFUL_DOMAINS? liga cookies, sessão e CSRF
       ▼
  2. throttle:login   (5 por minuto por e-mail + IP)
       ▼
  3. LoginRequest → LoginController
           confere senha + usuário/organização ativos; abre a sessão (cookie renvia-session)

GET /api/v1/auth/me (e toda outra rota de usuário)
  1. EnsureFrontendRequestsAreStateful → 2. auth:sanctum (há sessão?) → 3. usuario.ativo → controller
```

Detalhes, erros e a armadilha **localhost × 127.0.0.1**: `docs/api/contrato-usuarios.md` e `CLAUDE.md` §9.1.

---

## 2. Conceitos do RenVia

### Lixeira ≠ dispositivo, e o que `instalacoes` resolve

A **lixeira** é o objeto físico que fica no campus. Ela existe há anos e continua existindo. O **dispositivo** é o ESP32 com o sensor: hardware que quebra, queima, é trocado.

Se a leitura gravasse "esta lixeira" diretamente, trocar o ESP32 seria um problema: o histórico precisaria ser reatribuído? E se o novo ESP32 mede de uma altura diferente? Se gravasse "este dispositivo", mudar o ESP32 de lixeira misturaria históricos.

`instalacoes` é a tabela que registra **"o dispositivo X ficou na lixeira Y, de tal data até tal data"**. Ela também guarda a **calibração de peso** daquele par (`peso_offset`, `peso_escala`), porque a calibração vale para aquele sensor naquela lixeira. As leituras apontam para `instalacao_id`, não para a lixeira nem para o dispositivo. Daí:

- Trocar o ESP32 de uma lixeira: encerrar a instalação antiga (`encerrada_em`) e criar uma nova. O histórico das duas fica íntegro.
- **Instalação ativa** = `encerrada_em IS NULL`. Dois índices únicos parciais garantem no máximo **uma** ativa por lixeira e **uma** por dispositivo.
- Quando o ESP32 se autentica, o middleware descobre a lixeira dele pela instalação ativa. É por isso que o payload **nunca** carrega `lixeira_id` nem `organizacao_id`.

Detalhes: `CLAUDE.md` §10 e contrato §3.

### Idempotência: por que existem `boot_count` e `sequencia`

**Idempotente** significa que repetir uma operação produz o mesmo resultado que fazê-la uma vez. Para a telemetria isso é essencial, por causa deste cenário:

> O ESP32 envia a leitura. O servidor grava. A resposta se perde no Wi-Fi. O ESP32 não sabe se deu certo e **reenvia**. Sem proteção, a leitura é gravada duas vezes.

O ESP32 identifica cada leitura com um par que não se repete:

- `boot_count`: contador de inicializações, guardado na memória permanente (NVS) e incrementado a cada boot. Diz **em qual ligada** a leitura foi feita.
- `sequencia`: número da leitura dentro daquela ligada. Reinicia em 0 a cada boot.

Sozinha, a `sequencia` repetiria depois de um reinício (a leitura 0 do boot 3 e a leitura 0 do boot 4 seriam "iguais"). O par `(boot_count, sequencia)`, junto com a instalação, é único: o banco tem `UNIQUE (instalacao_id, boot_count, sequencia)`.

O reenvio cai nessa restrição. Em vez de erro, o backend usa `ON CONFLICT DO NOTHING`: a linha original é preservada, **inclusive o `recebido_em` do primeiro recebimento**, e o item volta como `duplicada`. Um `upsert` que atualizasse `recebido_em` apagaria a informação de quando a leitura realmente chegou, e por isso é proibido (`CLAUDE.md` §11.2 e §14). Detalhes: contrato §8.

### Dado bruto vs. derivado

| | Exemplos | Quem produz | Pode mudar? |
|---|---|---|---|
| **Bruto** | `distancia_mm`, `peso_raw`, `temperatura_c`, `rssi` | o sensor | **Nunca** é sobrescrito |
| **Derivado** | `ocupacao_pct`, `peso_kg` | o backend, por fórmula | pode ser recalculado |

O dispositivo envia **só o bruto**. O backend aplica a fórmula e grava os dois. Por quê guardar o bruto se o derivado já está pronto?

> Hoje a REN-001 tem `altura_util_mm = 260`, que é uma **estimativa**: a lixeira ainda nem chegou. Quando alguém medir a altura real e corrigir esse valor, o `ocupacao_pct` de todas as leituras anteriores fica errado. Com o `distancia_mm` guardado, dá para recalcular tudo. Sem ele, o histórico estaria perdido.

Se o payload trouxer `ocupacao_pct` ou `peso_kg`, o backend **ignora**. As fórmulas moram em dois métodos de Model (seção [`app/Models/`](#appmodels)). Detalhes: `CLAUDE.md` §11.4 e contrato §9.

### Multi-tenancy: o que `organizacao_id` faz

Várias organizações (universidades, prefeituras) usariam o mesmo sistema, e **nenhuma pode ver os dados da outra**. `organizacoes` é a raiz desse isolamento, e `organizacao_id` existe em apenas três tabelas: `usuarios`, `lixeiras` e `dispositivos`. As outras chegam à organização por relacionamento (uma `leitura` → `instalacao` → `lixeira` → `organizacao_id`).

Regras (`CLAUDE.md` §7):

- Para `admin` e `operador`, a organização vem do **usuário autenticado**, nunca de um campo enviado pelo frontend.
- O filtro por organização deve ficar em **um lugar só** (um *scope* ou *service*), não repetido em cada controller.
- O banco **não** impede ligar um dispositivo de uma organização a uma lixeira de outra (um `CHECK` não consulta outra tabela). Quem criar uma instalação **deve** validar isso na aplicação, ou há vazamento entre organizações. Hoje só o `InstalacaoSeeder` e o comando `renvia:provisionar-simulados` fazem essa validação, porque ainda não há tela nem API para criar instalações.

**Como foi implementado (Etapa 18):** um *scope* **local**, chamado explicitamente: `Lixeira::visivelPara($usuario)->findOrFail($id)`. O nome vem do trait `IsoladoPorOrganizacao` (seção [`app/Models/`](#appmodels)). Por que não um *Global Scope*, que filtraria sozinho toda consulta:

- teria de ler o usuário logado dentro do Model, e a ingestão de telemetria roda **sem** usuário logado (o ESP32 não é usuário);
- não cobriria as consultas feitas com `DB::table()`, que o `TelemetriaService` e o `AlertaService` usam: daria uma falsa sensação de proteção.

O risco do scope explícito é alguém esquecer de chamá-lo. Há três barreiras: a **Policy** de cada ação (seção [`app/Policies/`](#apppolicies)), que nega mesmo sem o scope; o teste `ArquiteturaRotasTest`, que falha se alguma rota de usuário ficar sem autenticação; e a regra de que todo endpoint novo tem um teste "recurso de outra organização por ID → 404".

**Tabelas indiretas (Etapa 19):** `instalacoes` e `alertas` (que têm `lixeira_id`) e `leituras` (que chega por `instalacoes`) recebem o mesmo `visivelPara`, pelo trait `IsoladoPorLixeira` e por um scope em `Leitura`. Eles **delegam** a `Lixeira::visivelPara()`: a regra do papel continua em um lugar só. Uso: `Alerta::visivelPara($request->user())->where(...)->paginate()`. **Regra:** consultas com `DB::table()` ou SQL cru (como as do `ConsultaLixeiras`) não herdam scope nenhum, então só podem receber ids que saíram de uma consulta que **já** passou por `visivelPara()`, nunca ids vindos do request.

**O superadmin institucional (Etapa 24).** O superadmin deixou de ter acesso global: ele administra só o cadastro das organizações e designa o administrador inicial de cada uma (`AdministracaoInicial`). Três camadas, cada uma suficiente sozinha:

1. **Middleware de rota `papel.organizacional`** (`ExigirPapelOrganizacional`): 403 `acesso_negado` ao superadmin em toda rota operacional e de usuários, antes de qualquer busca (mesma resposta para id existente, inexistente ou de qualquer organização). O `ArquiteturaRotasTest` exige o middleware em toda rota de usuário fora da lista institucional.
2. **Scopes:** `visivelPara(superadmin)` devolve **vazio** (`WHERE false`), sem lançar exceção; os indiretos herdam isso pela delegação. O scope de usuários não é caminho para o superadmin ver contas internas.
3. **Policies:** nenhuma dá privilégio operacional ou de usuários ao superadmin.

Admin e operador não mudaram: o isolamento entre organizações continua com 404 idêntico a inexistente.

> **A armadilha do `IS NULL`.** O `organizacao_id` NULL do superadmin não quer dizer "vê os registros sem organização" (e, desde a Etapa 24, também não quer dizer "vê todas"). Um `where('organizacao_id', $usuario->organizacao_id)` com esse NULL vira, no Eloquent, `organizacao_id IS NULL`: em lixeiras volta vazio sem erro, e em usuários devolve **exatamente os superadmins**. A tela pareceria funcionar, com os dados errados. Por isso o scope decide pelo **papel**, nunca por `organizacao_id` ser nulo (`CLAUDE.md` §7).

### Consultas do dashboard: ordenar por `medido_em`, última leitura em lote e gráficos

As rotas de leitura da Etapa 19 (`docs/api/contrato-consultas.md`) têm três decisões que valem explicar.

**1. Ordenar sempre por `medido_em`, nunca por `recebido_em` nem só por `id`.** A regra (c) da Etapa 17 permite gravar leituras **retroativas**: uma fila descarregada depois de uma queda de rede chega agora com `medido_em` de horas atrás, `recebido_em` recente e `id` maior. Ordenar pelo que chegou por último mostraria 95 % para uma lixeira que está em 40 %. O desempate é o `id` (a PK é única, então a ordem é determinística, inclusive na fronteira entre páginas).

**2. A "última leitura" de cada lixeira vem em lote, com `LATERAL`.** É o problema de desempenho real da etapa. As leituras referenciam a instalação, não a lixeira, e uma lixeira pode ter mais de uma instalação. A consulta (`ConsultaLixeiras::ultimasLeituras()`) pega, **por instalação**, a primeira linha de `idx_leituras_instalacao_medido` (`ORDER BY medido_em DESC, id DESC LIMIT 1`) e escolhe a melhor entre as instalações da lixeira com `DISTINCT ON`. Medido com 54.451 leituras e 20 lixeiras (`EXPLAIN ANALYZE`):

| Abordagem | Tempo | Buffers | Observação |
|---|---|---|---|
| **`LATERAL` + `DISTINCT ON` (a nossa)** | **0,7 ms** | **94** | Usa `idx_leituras_instalacao_medido`; o trabalho **não cresce** com o histórico. |
| Subquery correlacionada por lixeira | 22,9 ms | 2.044 | **Não usa o índice**: lê ~2.700 leituras por lixeira e ordena. Degrada com o histórico. |
| `row_number()` sobre todas as leituras | 45,8 ms | 647 | Varre e ordena as 54 mil. |

Com isso a listagem de 20 lixeiras faz **6 consultas** (mais 2 da autenticação), a mesma quantidade com 3 ou com 20 lixeiras. A versão ingênua (uma consulta por lixeira para organização, instalação, dispositivo, leitura e alertas) faria 102. O número é travado por teste (`LixeirasListagemTest`).

**3. Gráficos, sem tabela nova.** O rollup horário (`leituras_hora`) foi modelado e descartado na Etapa 6; não é reintroduzido. Duas alternativas foram medidas:

- **A (a adotada):** o próprio `GET /lixeiras/{id}/leituras` com `ordem=asc`, período curto e `por_pagina=500`. Zero endpoint e zero SQL novos. 24 h (96 pontos a cada 15 min) cabem em 1 chamada; 7 dias em 2.
- **B (se for preciso um gráfico de 30 dias em 1 chamada):** agregar no PostgreSQL sob demanda, por exemplo `SELECT date_bin('1 hour', medido_em, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS bloco, avg(ocupacao_pct), min(ocupacao_pct), max(ocupacao_pct) FROM leituras WHERE instalacao_id IN (…) AND medido_em >= … AND medido_em < … GROUP BY 1 ORDER BY 1`. Medido: 2,9 ms para 30 dias de uma instalação (712 pontos). Seria um endpoint novo, sem migration. Reconferir o plano com mais histórico: neste tamanho o planejador usou o índice de idempotência e filtrou por data.

### Histerese e debounce: por que o alerta abre em 90 % e fecha em 85 %

> **Implementado na Etapa 17** (`AlertaService`; regras completas em `CLAUDE.md` §12.1). Cobre só `nivel_atencao` e `nivel_critico`. `temperatura_anomala` e `dispositivo_silencioso` ainda não existem.

Imagine um alerta que abre em 90 % e fecha em 90 %. A lixeira está em 89 %, o sensor oscila ±2 e a leitura vai 89, 91, 89, 90, 88, 91… O alerta abriria e fecharia a cada leitura, enchendo o dashboard de notificações para **um único problema**.

**Histerese** é uma folga: a condição para **abrir** é diferente da condição para **fechar**. Na lixeira padrão (`limiar_critico = 90`, `histerese_pct = 5`):

| Transição | Condição |
|---|---|
| NORMAL → ATENÇÃO | ocupação ≥ 70 |
| ATENÇÃO → CRÍTICO | ocupação ≥ 90 |
| CRÍTICO → ATENÇÃO | ocupação **< 85** |
| ATENÇÃO → NORMAL | ocupação **< 65** |

Depois de abrir em 90, a oscilação entre 86 e 91 não fecha nem reabre nada: o alerta só se encerra quando a ocupação cai de fato abaixo de 85. O resultado é **um alerta por episódio**, não um por leitura. O índice único parcial `(lixeira_id, tipo) WHERE resolvido_em IS NULL` impede, no banco, dois alertas abertos do mesmo tipo na mesma lixeira. Detalhes: `CLAUDE.md` §12.

#### O debounce: histerese sozinha não basta

A histerese resolve a oscilação **em torno** do limiar. Ela não resolve **uma leitura isolada errada**: um único eco desviado do sensor para baixo, no meio de um alerta, fecharia o alerta, e a leitura seguinte o reabriria, partindo um episódio em dois. Por isso a regra tem uma segunda camada, o **debounce** (do inglês, "antirressalto"): é preciso **3 leituras seguidas** do mesmo lado do limite, tanto para abrir quanto para fechar (`AlertaService::N = 3`).

Cada tipo de alerta é um **comparador independente**, com a sua histerese e o seu contador:

| Comparador | Abre com 3 leituras seguidas | Fecha com 3 leituras seguidas |
|---|---|---|
| Atenção | ≥ `limiar_atencao` (70) | < `limiar_atencao` − `histerese_pct` (65) |
| Crítico | ≥ `limiar_critico` (90) | < `limiar_critico` − `histerese_pct` (85) |

Consequências que surpreendem quem lê o dashboard:

- **O estado da lixeira (NORMAL, ATENÇÃO, CRÍTICO) não é uma coluna.** É derivado dos alertas abertos: crítico aberto = CRÍTICO; só atenção aberta = ATENÇÃO; nenhum = NORMAL. Os contadores do debounce também não são guardados: vêm das últimas leituras da lixeira.
- **Os dois tipos são aninhados sem código extra:** uma lixeira que passa de 90 % abre o crítico e já tinha aberto a atenção. Um episódio de enchimento completo gera 1 alerta de atenção, mais 1 crítico se chegar ao limiar crítico.
- **Há um atraso de propósito.** O debounce conta leituras, não tempo: o alerta nasce na 3ª leitura, cerca de (3 − 1) × `intervalo_envio_s` depois de a ocupação cruzar o limiar (30 min na lixeira padrão, de 900 s).
- **`aberto_em` é o `medido_em` da 3ª leitura**, a que confirmou, não o da primeira. E `created_at` do alerta é o instante em que o backend o gravou. Num histórico enviado de uma vez (como o do simulador) o alerta tem `aberto_em` semanas **antes** de `created_at`, e isso é o esperado.
- **Consecutivas** são contadas por `medido_em` entre as leituras da **lixeira** (todas as instalações dela), não pela ordem de chegada nem por `sequencia`. Uma troca de dispositivo não zera o debounce.

Por que 3 e não 1 ou 2: foi simulado sobre as leituras sintéticas de 19 lixeiras em 30 dias (tabela em `CLAUDE.md` §12.1). Sem debounce saíam 268 alertas de atenção, e 41 deles eram reabertos em até 4 leituras. Com 3 para abrir e 3 para fechar, 173 e nenhuma reabertura.

#### Um exemplo real: 5,4 dias em atenção

Os números abaixo vêm do histórico sintético de 30 dias, regenerado em 2026-11-02 (244 alertas: 166 de atenção, 78 críticos, todos já fechados). O episódio de atenção **mais longo** é o da lixeira simulada REN-012: abriu em 2026-10-16 às 00:29 UTC e fechou em 2026-10-21 às 10:14 UTC, **129,75 horas, aproximadamente 5,4 dias consecutivos em estado de atenção**. Dentro dele houve um alerta crítico de 114,5 h (aberto em 2026-10-16 às 15:45 UTC e fechado no mesmo instante).

A causa foi **confirmada**, não suposta: o simulador não grava o nível verdadeiro em arquivo, então o `mundo.py` foi executado com a mesma semente (`renvia-sim|REN-012|1`) e o mesmo período. As rondas de coleta de sexta (16/10) e de segunda (19/10), às 06:30 locais, foram **puladas** pelo modelo (a chance de pular uma ronda é de 10 %, um palpite do simulador; duas seguidas na mesma lixeira são raras, mas há 19 lixeiras e um mês de rondas). Entre a abertura e a ronda de quarta (21/10) o nível verdadeiro ficou entre 70,7 % e 100 %. A ronda de quarta esvaziou a lixeira, e o alerta fechou cerca de 45 min depois, quando a 3ª leitura abaixo de 65 % confirmou.

Serve como exemplo concreto de **permanência prolongada em condição operacional indesejada**. É dado sintético: ilustra como a lógica se comporta, não estima uma operação real.

---

## 3. Pasta por pasta

Os caminhos abaixo são relativos a `RenVia/backend/`.

### `app/Models/`

**O que é.** Um *Model* é uma classe PHP que representa **uma tabela** do banco. O Laravel usa o **Eloquent**, um mapeador que transforma linhas em objetos: `Lixeira::find(1)` devolve um objeto `Lixeira` com `$lixeira->codigo`, e `$lixeira->instalacoes` devolve as instalações dela, sem escrever SQL. Cada Model declara:

- `$table`: o nome da tabela. Sem isso o Laravel deduz o nome pelo plural em inglês e erraria em português (`Instalacao` viraria `instalacaos`); por isso declaramos o nome nos nove Models;
- `$fillable`: as colunas que podem ser gravadas em massa (`Lixeira::create([...])`), como proteção contra gravar campo que não devia;
- `casts()`: como converter o valor lido (por exemplo, `'ativo' => 'boolean'`, `'aberto_em' => 'datetime'`);
- **relacionamentos**: métodos que dizem como esta tabela se liga às outras.

**O que nós colocamos.** Um Model por tabela, nove no total, **traduzindo os scripts SQL** de `RenVia/database/`.

| Model | Relacionamentos | Notas |
|---|---|---|
| `Organizacao` | tem muitos `usuarios`, `lixeiras`, `dispositivos` | raiz do multi-tenancy |
| `Usuario` | pertence a `organizacao`; tem muitas `coletas` | estende `Authenticatable` (login por sessão); `password` com cast `hashed` e escondido (`$hidden`); "lembrar-me" desligado (`$rememberTokenName = ''`: a tabela não tem `remember_token`); `temAcessoAtivo()` = usuário ativo e, se não for superadmin, organização ativa. **Nunca** `fill($request->all())`: `papel` e `organizacao_id` estão no `$fillable` |
| `Lixeira` | pertence a `organizacao`; tem muitas `instalacoes`, `alertas`, `coletas` | tem `ocupacaoPara()` e `limiaresDeNivel()` (abaixo) |
| `Dispositivo` | pertence a `organizacao`; tem muitas `instalacoes` | `token_hash` em `$hidden`: nunca sai em JSON; online/offline **não é coluna** (deriva de `ultimo_contato_em`) |
| `Instalacao` | pertence a `dispositivo` e `lixeira`; tem muitas `leituras` e `eventos` | tem `pesoKgPara()` (abaixo) e o escopo `ativa()` |
| `Leitura` | pertence a `instalacao`; tem muitos `alertas` (os que ela abriu) | `$timestamps = false`: registro imutável |
| `Alerta` | pertence a `lixeira` e a `leituraAbertura` (a leitura que o abriu) | escopo `aberto()` = `resolvido_em IS NULL` |
| `Evento` | pertence a `instalacao`; tem **um** `coleta` (`hasOne`, porque `coletas.evento_id` é UNIQUE) | `$timestamps = false`; `payload` com cast `array` |
| `Coleta` | pertence a `lixeira`, `usuario`, `evento` | `usuario` e `evento` podem ser `NULL` (coleta manual ou inferida) |

**Pontos de atenção:**

- **Escopos** (`scopeAtiva`, `scopeAberto`): atalhos de consulta. `Instalacao::ativa()->get()` equivale a `WHERE encerrada_em IS NULL`. Aparecem nos Models como `scopeXxx` e são chamados sem o prefixo.
- **`$timestamps = false` em `Leitura` e `Evento`:** o Eloquent costuma gerir `created_at` e `updated_at`. Essas duas tabelas não têm as colunas (nunca são alteradas), então o Model precisa avisar.
- **Nomes de coluna em português** (`codigo`, `ocupacao_pct`, `encerrada_em`). A exceção é `Usuario`, cuja coluna do nome é `name`, e não `nome`.

#### O isolamento por organização: `Concerns/IsoladoPorOrganizacao.php`

Um *trait* (bloco de código que várias classes reaproveitam) usado por `Usuario`, `Lixeira` e `Dispositivo`, as três tabelas que têm `organizacao_id`. Ele dá a esses Models o scope `visivelPara($usuario)`:

| Quem é `$usuario` | Resultado |
|---|---|
| superadmin | **nenhum registro** (`WHERE false`, Etapa 24); antes: todas as organizações |
| admin ou operador | `WHERE organizacao_id = <a dele>` |
| admin ou operador **sem** organização (impossível pelo CHECK do banco) | `LogicException`: falha alto em vez de filtrar por NULL |

A decisão é pelo **papel** (seção [Multi-tenancy](#multi-tenancy-o-que-organizacao_id-faz)). As tabelas que chegam à organização por relacionamento (leituras, alertas) ganham o equivalente na Etapa 19, junto com as rotas que as consultam.

#### Os métodos de cálculo

São funções puras (dependem só dos próprios dados do Model, não consultam o banco). `ocupacaoPara()` e `pesoKgPara()` são testadas sem banco em `tests/Unit/CalculoLeituraTest.php`; `limiaresDeNivel()`, em `tests/Unit/AlertaTransicoesTest.php`.

**`Lixeira::ocupacaoPara(int $distanciaMm): int`**

```
ocupacao = (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100
```

A ordem importa: **arredonda primeiro** (meio-ponto sobe: 32,5 → 33) e **depois limita** a 0–100. Se a distância passa da altura útil (lixeira "vazia demais" ou sensor apontando para fora), dá 0. Se entra na zona morta, dá 100. O `distancia_mm` bruto é gravado intocado em qualquer caso. A multiplicação por 100 vem **antes** da divisão, para que o meio-ponto seja exato e o `round()` não erre por resíduo de ponto flutuante. Não existe divisão por zero porque o banco garante `zona_morta_mm < altura_util_mm` (`chk_lixeiras_zona_morta`). Regra: `CLAUDE.md` §11.4, contrato §9.1.

**`Instalacao::pesoKgPara(?int $pesoRaw): ?string`**

```
peso_kg = (peso_raw − peso_offset) / peso_escala
```

Devolve `NULL` quando falta o `peso_raw` ou a calibração (módulo de peso não instalado ou não calibrado) ou quando o resultado passa de 999,999 (não cabe em `NUMERIC(6,3)`). Resultado negativo (deriva do zero) vira 0. Ordem: calcular, arredondar para 3 casas, só então aplicar os limites. Devolve **texto** com 3 casas para gravar o valor exato, sem representação binária de `float`. Regra: `CLAUDE.md` §11.4, contrato §9.2.

**`Lixeira::limiaresDeNivel(): array`**

Devolve, para os dois tipos de alerta de nível, a severidade e os dois limites daquela lixeira: `abre` é o limiar e `fecha` é o limiar menos `histerese_pct`.

```php
['nivel_atencao' => ['severidade' => 'atencao', 'abre' => 70, 'fecha' => 65],
 'nivel_critico' => ['severidade' => 'critico', 'abre' => 90, 'fecha' => 85]]
```

Os valores vêm **sempre** das colunas da lixeira (`limiar_atencao`, `limiar_critico`, `histerese_pct`), nunca fixos no código. É o que o `AlertaService` consulta.

---

### `app/Http/Controllers/`

**O que é.** O controller é o ponto onde a rota "entrega" a requisição. A função dele é **receber a requisição, chamar quem sabe fazer o trabalho e devolver a resposta**. Não deve conter regra de negócio: se um controller fica com dezenas de linhas de lógica, ela provavelmente pertence a um Service.

Nossos controllers são **invocáveis** (têm um único método `__invoke`): cada um atende exatamente uma rota, e a rota fica `Route::get('/health', HealthController::class)`, sem nome de método.

**O que nós colocamos.** Tudo em `app/Http/Controllers/Api/V1/` (a pasta `V1` acompanha a versão `/api/v1` do contrato):

| Arquivo | Rota | O que faz |
|---|---|---|
| `HealthController.php` | `GET /api/v1/health` | Responde `{"status":"ok"}`. Público, não consulta o banco. Serve só para saber se a API está de pé. |
| `DispositivoController.php` | `GET /api/v1/dispositivo` | Diagnóstico para quem monta o hardware: responde "o token funciona **e** este dispositivo está vinculado à lixeira REN-001". Devolve só o que o middleware já descobriu; não consulta nada novo. |
| `TelemetriaController.php` | `POST /api/v1/telemetria` | Delega tudo ao `TelemetriaService` e monta o JSON de resposta. Responde 200 mesmo que algum item seja `duplicada` ou `rejeitada` (contrato §5.5). |

Rotas de **usuário** (Etapa 18), também invocáveis:

| Arquivo | Rota | O que faz |
|---|---|---|
| `Auth/LoginController.php` | `POST /api/v1/auth/login` | Confere senha e acesso ativo (`attemptWhen`, em tempo constante) e abre a sessão. Toda falha dá a mesma resposta. Sem sessão (origem fora de `SANCTUM_STATEFUL_DOMAINS`) responde 403 com aviso, em vez de um login "sem cookie". |
| `Auth/LogoutController.php` | `POST /api/v1/auth/logout` | Encerra a sessão e troca o token CSRF. |
| `Auth/UsuarioAtualController.php` | `GET /api/v1/auth/me` | Devolve o usuário logado (papel e organização). |
| `Auth/AlterarPropriaSenhaController.php` | `PUT /api/v1/auth/senha` | Troca a própria senha (exige a atual). |
| `RedefinirSenhaController.php` | `PUT /api/v1/usuarios/{id}/senha` | Redefinição administrativa. Busca o alvo com o scope (outra organização = 404), autoriza pela Policy (403) e grava só a senha. **Sem route-model binding de propósito**: o binding buscaria o usuário sem o scope. |

Rotas de **consulta do dashboard** (Etapa 19), só `GET`, no mesmo grupo `auth:sanctum` + `usuario.ativo`:

| Arquivo | Rota | O que faz |
|---|---|---|
| `ListarLixeirasController.php` | `GET /api/v1/lixeiras` | A primeira tela: lixeiras com origem (real/simulado), dispositivo, conectividade, última leitura e estado. Filtros `estado`, `origem` e `ativo`. 6 consultas, qualquer que seja o tamanho da página. |
| `MostrarLixeiraController.php` | `GET /api/v1/lixeiras/{id}` | Detalhe: cadastro, geometria, limiares, instalações, última leitura e alertas abertos. Scope (404) e Policy (403), como o `RedefinirSenhaController`. |
| `ListarLeiturasController.php` | `GET /api/v1/lixeiras/{id}/leituras` | Histórico paginado de **todas** as instalações da lixeira, com o dispositivo certo em cada leitura. Período `[de, ate)` de no máximo 31 dias. |
| `ListarAlertasController.php` | `GET /api/v1/alertas` | Episódios abertos e resolvidos, com filtros. Com nenhum aberto, `situacao=aberto` responde 200 e lista vazia. |

O `Controller.php` (classe-base, vazia) vem do Laravel.

Os controllers pegam o dispositivo e a instalação com `$request->attributes->get('dispositivo')` e `->get('instalacao')`, **não** com `$request->user()`: o ESP32 não é um usuário (`CLAUDE.md` §9).

---

### `app/Http/Middleware/`

**O que é.** Veja a explicação na [seção 1](#o-que-é-um-middleware-em-uma-frase). Um middleware recebe a requisição, faz alguma coisa e **ou** chama `$next($request)` (deixa passar) **ou** devolve uma resposta direta (barra). Os middlewares são registrados com um apelido em `bootstrap/app.php` e depois citados nas rotas.

**O que nós colocamos.** Três arquivos. Os middlewares do Sanctum (`EnsureFrontendRequestsAreStateful`, `auth:sanctum`) vêm do pacote; não estão nesta pasta.

#### `AutenticarDispositivo.php` (apelido `dispositivo`)

Implementa a autenticação do ESP32/simulador (contrato §2). Em ordem:

1. Confere o formato `Bearer <id>.<segredo>`. O id é inteiro positivo e o segredo tem exatamente 43 caracteres base64url. Recusar outros formatos aqui evita rodar bcrypt (lento de propósito) sobre lixo.
2. Busca o dispositivo **pela chave primária**: bcrypt não é pesquisável, então varrer a tabela testando senha em cada linha seria inviável. É o motivo de o token ser `<id>.<segredo>` e não só um segredo.
3. `Hash::check()` do segredo contra `token_hash`. O banco guarda **só o hash**, nunca o token em claro.
4. Se `ativo = false` → 403.
5. Atualiza `ultimo_contato_em` com o `now()` do **PostgreSQL**. Usa `toBase()->update(...)` em vez de `save()`, porque `save()` também alteraria `updated_at`, e "o dispositivo falou comigo" não é uma alteração de cadastro.
6. Procura a instalação ativa; se não houver → 409.
7. Deixa dispositivo e instalação na requisição para o controller.

**Limitação documentada:** id inexistente responde mais rápido que segredo errado (sem bcrypt), então o tempo de resposta revela se o id existe. Não foi mitigado de propósito (comentário no arquivo e contrato §2.4); o id não é segredo.

#### `ExigirCorpoJson.php` (apelido `corpo.json`)

Barra corpo inadequado (415, 413, 400). A razão de existir como middleware está na [seção 1, passo 3](#3-corpojson--exigircorpojson): o Laravel engole JSON malformado em silêncio. Mede o tamanho do **corpo recebido**, não o cabeçalho `Content-Length`, que pode faltar ou mentir.

#### `GarantirAcessoAtivo.php` (apelido `usuario.ativo`, Etapa 18)

Roda depois de `auth:sanctum` em toda rota de usuário. Confere, **a cada requisição**, se o usuário ainda está ativo e, se não for superadmin, se a organização dele também está. Se não estiver, encerra a sessão e responde 401. Existe porque o login só confere isso no momento do login, e as sessões em arquivo não podem ser listadas por usuário para derrubá-las de fora. Falha fechado: numa rota sem usuário autenticado, responde 401 em vez de deixar passar.

#### A ordem dos middlewares importa (e tem uma armadilha)

Rotas de usuário: `EnsureFrontendRequestsAreStateful` → `auth:sanctum` → `usuario.ativo` (no login, `throttle:login` no lugar dos dois últimos). O stateful fica **só** nesse grupo, nunca em todo o grupo `api` (o `statefulApi()` do Laravel): senão a telemetria passaria a ter sessão e CSRF.

Rotas de dispositivo: a ordem na rota é `dispositivo` → `throttle:dispositivo` → `corpo.json`. O `bootstrap/app.php` tem uma linha extra (`prependToPriorityList`) que **não deve ser removida**: sem ela o Laravel reordena o throttle para *antes* da autenticação (ele mantém uma lista interna de prioridade), e o limite por dispositivo deixaria de funcionar, porque o dispositivo ainda não seria conhecido. Há testes que cobrem isso (`test_throttle_roda_depois_da_autenticacao`).

---

### `app/Http/Requests/`

**O que é.** Um *Form Request* é uma classe só para **validar** uma requisição. O controller declara que recebe um `TelemetriaRequest` e o Laravel executa a validação **antes** de chamar o controller; se falhar, o controller nem roda.

**Por que separado.** Validar dentro do controller o enche de regras e mistura duas responsabilidades. A classe própria permite ler as regras de uma vez e reutilizá-las.

**O que nós colocamos.** `Api/V1/TelemetriaRequest.php`, que valida **só o envelope** (`leituras`, `firmware`, `uptime_envio_ms`). Os itens não são validados aqui, e isso é uma decisão: se o Form Request validasse os itens, um único item ruim viraria um 422 que descarta o lote inteiro, e o firmware perderia leituras boas. A validação por item fica no `TelemetriaService`, que devolve `rejeitada` só para o item problemático.

Duas coisas para notar:

- `messages()` e `attributes()` vêm do `TelemetriaService`, para que as mensagens em português sejam as mesmas no envelope e nos itens. (O idioma padrão do projeto é inglês.)
- Quando a validação falha, o Laravel lança uma `ValidationException`. Ela não vira a resposta padrão do Laravel: o `ErroApi` a converte para o formato do contrato (422 `validacao_falhou`).

Rotas de usuário (Etapa 18): `Api/V1/Auth/LoginRequest.php`, `Api/V1/Auth/AlterarPropriaSenhaRequest.php` e `Api/V1/RedefinirSenhaRequest.php`. Nos dois de senha, `papel` e `organizacao_id` são **`prohibited`**: mandar qualquer um dá 422, em vez de ser ignorado em silêncio. `authorize()` é `true` nos três: **quem pode** fazer a ação é decidido no controller, pelo scope e pela Policy, porque depende do usuário-alvo, que só é buscado lá.

---

### `app/Http/Respostas/`

**O que é.** **Esta pasta é nossa, não do Laravel.** Guarda o que formata respostas da API.

**O que nós colocamos.** `ErroApi.php`: o único lugar que sabe montar um erro.

**Por que existe o formato único.** Sem ele, cada parte do Laravel devolveria erro de um jeito: validação num formato (`{"message": ..., "errors": ...}`), 404 em outro, erro de servidor em HTML. O firmware do ESP32 tem pouca memória e precisa de **um** caminho de código para tratar erros: ler o status HTTP, ler `erro.codigo`, decidir. Por isso toda resposta de erro em `api/*` é:

```json
{"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
```

(Contrato §4.1 e §4.2.) Pontos:

- `ErroApi::resposta(status, codigo, mensagem, detalhes, headers)` monta o JSON. `detalhes` **sempre** é um objeto `{}`, nunca `[]`. O contrato exige objeto, e o PHP converte array vazio em `[]`, então o código faz o *cast* explícito.
- `ErroApi::naoAutenticado()` é o atalho do 401 do **dispositivo**, usado em todos os pontos que o produzem, para a resposta ser sempre idêntica. O 401 de **usuário** é `sessaoAusente()` (mesmo código, `nao_autenticado`, outra mensagem), e o login recusado é `credenciaisInvalidas()` (401 `credenciais_invalidas`).
- `ErroApi::deExcecao()` converte **qualquer exceção** em resposta: validação (422), autenticação (401), exceções HTTP da tabela do contrato (403 `acesso_negado`, 404, 405, 413, 415, 419 `csrf_invalido`, 429, 503) e, para todo o resto, 500 `erro_interno`. Um 404 que vem de `findOrFail()` vira `recurso_nao_encontrado` (e não `rota_nao_encontrada`), com a mesma resposta para id inexistente e para registro de outra organização. Antes da Etapa 18, uma Policy que negasse ou um CSRF inválido sairiam com o status certo e o código `erro_interno`. Esse 500 **nunca** expõe stack trace nem mensagem interna, nem com `APP_DEBUG=true`. O detalhe continua indo para o log.
- Cabeçalhos como `Allow` (405) e `Retry-After` (429) são preservados.

A conexão com o Laravel é feita em `withExceptions` no `bootstrap/app.php`: toda exceção de uma rota `api/*` passa pelo `ErroApi`.

`UsuarioJson.php` (Etapa 18) define como um usuário aparece nas respostas (login e `/auth/me`): uma lista **explícita** de campos (`id`, `name`, `email`, `papel`, `organizacao`), para que `password` e `tag_rfid_uid` nunca saiam, mesmo que o Model ganhe colunas novas.

**As consultas da Etapa 19 seguem o mesmo padrão:** `LixeiraJson`, `LeituraJson` e `AlertaJson` montam cada resposta com uma lista **explícita** de campos, e nenhum Model nem relacionamento é serializado automaticamente. É assim que `token_hash`, `password` e `tag_rfid_uid` não saem, **sem depender dos `$hidden`** dos Models (o `Dispositivo` esconde `token_hash` e o `Usuario` esconde `password`, mas o `tag_rfid_uid` do `Usuario` não está escondido). `NenhumaCredencialVazaTest` varre o JSON bruto de todas as rotas. `Tempo.php` formata os instantes (UTC, milissegundos, truncados; os microssegundos ficam no banco) e prepara os instantes que vão para o `where()` como **texto ISO com `Z`**, nunca como Carbon (`CLAUDE.md` §6.6). `PaginacaoJson.php` monta o bloco `paginacao`. Em `ConsultaLixeiras` (pasta `app/Services/`) está o que decide o **estado** (derivado dos alertas abertos) e a **conectividade** (derivada de `ultimo_contato_em`).

---

### `app/Policies/`

**O que é.** Uma *Policy* é uma classe que responde "este usuário **pode** fazer esta ação **neste** registro?". O Laravel liga a Policy ao Model pelo nome (`Usuario` → `UsuarioPolicy`) e a consulta com `Gate::authorize('acao', $registro)`: se a resposta for não, lança uma exceção que o `ErroApi` transforma em 403 `acesso_negado`.

**Por que separado do scope.** O scope `visivelPara` responde "este registro **existe** para este usuário?" (outra organização = 404). A Policy responde "dentre o que ele vê, **o que pode fazer**?" (um operador vê os colegas, mas não redefine a senha deles = 403). Ela também é a segunda camada do isolamento: se um controller esquecer o scope, a Policy ainda nega.

**O que nós colocamos (Etapa 18):**

| Arquivo | Método | Regra |
|---|---|---|
| `UsuarioPolicy.php` | `redefinirSenha` | admin: admins e operadores da própria organização; operador e superadmin: ninguém (Etapa 24); ninguém a si mesmo (`CLAUDE.md` §8) |
| `LixeiraPolicy.php` | `view` | só os da própria organização; superadmin: nenhuma (Etapa 24) |

Não há um `before()` que libere tudo ao superadmin. Desde a Etapa 24, nenhuma Policy operacional ou de usuários o autoriza; a `OrganizacaoPolicy` é a única que é só dele.

---

### `app/Services/`

**O que é.** O Laravel não tem essa pasta por padrão. É uma convenção da comunidade para guardar **regra de negócio** que não cabe num Controller. O controller só recebe e delega; quem decide o que fazer com os dados é o Service.

**Por que usamos.** Regra de negócio dentro do controller só é testável fazendo requisição HTTP. Num Service dá para testar a lógica direto, sem subir rota nem autenticar: é o que `tests/Feature/TelemetriaServiceTest.php` faz, passando um dispositivo e uma instalação diretamente.

**O que nós colocamos.** Três arquivos: `TelemetriaService` (a chegada das leituras), `AlertaService` (os alertas que as leituras abrem e fecham) e `ConsultaLixeiras` (Etapa 19: o que o dashboard lê). O primeiro chama o segundo; o terceiro só **lê** e a ingestão não o usa.

- **`ConsultaLixeiras`** concentra as 3 consultas em lote da listagem (instalações com dispositivo, últimas leituras com `LATERAL`, alertas abertos) e as regras puras do dashboard, testadas sem banco em `tests/Unit/ConsultaLixeirasTest.php`: `estado()` (o mais grave entre os alertas abertos), `origem()` (`real`, `simulado` ou `sem_dispositivo`, nunca `null`) e `conectividade()`. A conectividade usa a constante nomeada **`FATOR_OFFLINE = 3`**: offline quando passam mais de 3 × `intervalo_envio_s` sem contato. O `CLAUDE.md` §10.2 nunca fixou o valor; a constante existe para ser ajustada depois dos testes com o ESP32 real.

#### `TelemetriaService.php`

Concentra tudo o que acontece quando uma leitura chega. Não depende de HTTP: recebe o envelope já validado e devolve o resultado por item. O método público é `processar()`, e o trabalho se divide em duas fases:

**Fase 1: fora de transação, para cada item**

1. **Valida o item** (`REGRAS_ITEM`): tipos estritos (a string `"412"` ou `41.5` num inteiro são recusados), faixas, e todos os limites dos tipos `INTEGER`/`SMALLINT` do banco. Assim, nenhum valor aceito pode causar erro no `INSERT`; os `CHECK` do banco são a última linha de defesa, não a primeira.
2. **Resolve o tempo** (contrato §7): "modo A" (`medido_em` absoluto, só com sufixo `Z`) ou "modo B" (`uptime_ms`: o dispositivo sem relógio informa há quanto tempo mediu, e o backend calcula `medido_em = recebido_em − (uptime_envio_ms − uptime_ms)`). Exatamente um dos dois.
3. **Confere a plausibilidade** (`CLAUDE.md` §11.6): o limite depende do **tipo do dispositivo no banco**, nunca do payload. `real`: até 30 dias antes de `recebido_em`. `simulado`: a partir de 2025-01-01. Nos dois: no máximo 5 minutos no futuro. Limites inclusivos. Isso barra, por exemplo, um ESP32 com o relógio desregulado que manda datas absurdas.
4. **Calcula os derivados** chamando `Lixeira::ocupacaoPara()` e `Instalacao::pesoKgPara()`. `ocupacao_pct` e `peso_kg` que vierem no payload são ignorados.
5. **Descarta duplicatas dentro do próprio lote**: se a mesma chave aparece duas vezes, a primeira válida (na ordem de envio) vence.

**Fase 2: uma transação curta**

1. `SELECT … FOR UPDATE` na linha do dispositivo. Isso **serializa** requisições do mesmo dispositivo: se duas chegam juntas com as mesmas leituras, a segunda espera a primeira terminar e as vê como `duplicada`. Em seguida, o mesmo `FOR UPDATE` na linha da **lixeira**, sempre nessa ordem (dispositivo → lixeira, para não haver *deadlock*): o alerta é da lixeira, e numa troca de dispositivo a última requisição do antigo pode estar em andamento junto com a do novo.
2. Lê o maior `medido_em` já conhecido do dispositivo (**todas** as instalações dele, não só a ativa).
3. **Um único** `INSERT … ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING RETURNING` para o lote todo. O `RETURNING` devolve só as linhas realmente inseridas (com o `id` delas): é assim que se sabe `aceita` ou `duplicada`.
4. Atualiza `dispositivos.rssi` **somente** se a leitura aceita é estritamente mais recente que a mais recente já conhecida (`CLAUDE.md` §10.3). Sem essa regra, um lote retroativo (store-and-forward após uma queda longa de Wi-Fi) sobrescreveria o sinal atual com um valor antigo. Também atualiza `firmware`, se enviado e diferente.
5. **Chama o `AlertaService`** com as leituras aceitas, ainda dentro da transação, num *savepoint* (`avaliarAlertas()`). Depois disso vem o commit.

**Por que a fase 1 fica fora da transação:** o lock da fase 2 bloqueia até o `UPDATE ultimo_contato_em` de uma requisição concorrente do middleware. Quanto menos tempo durar a transação, menos essa espera pesa.

**O fallback item a item.** Se o banco recusar o lote por causa dos **dados** (erro SQLSTATE de classe 22 ou 23, por exemplo um `CHECK`), isso é um bug nosso: a validação deveria ter barrado. Devolver 500 faria o ESP32 reenviar o mesmo lote para sempre e a fila nunca esvaziaria. O Service então registra um log `error` com as linhas e tenta item a item (cada um em um *savepoint*, para que a falha de um não aborte a transação inteira do PostgreSQL). O item problemático volta `rejeitada` com `erro_persistencia`; os demais são gravados. Erros que não vêm dos dados (conexão, *deadlock*) seguem como 500.

**Tempos como texto.** Os instantes vão ao banco como texto ISO com `Z` e microssegundos (`2026-10-30T18:38:49.199644Z`), nunca como objeto Carbon. Um Carbon vira `Y-m-d H:i:s`, sem fuso e sem frações de segundo, o que reabriria o bug da Etapa 13 (ver [`config/`](#config)) e faria duas leituras do mesmo segundo parecerem iguais.

#### `AlertaService.php`

Decide quando uma lixeira abre e fecha alertas de nível. Chamado só pelo `TelemetriaService`, **depois do INSERT e dentro da mesma transação**; não abre transação própria nem conhece HTTP. O conceito (histerese e debounce) está na [seção 2](#histerese-e-debounce-por-que-o-alerta-abre-em-90--e-fecha-em-85-); aqui, como o código se divide:

- **`transicoes()`** é uma função **pura**: recebe os limiares, quais alertas já estão abertos, as últimas leituras anteriores ao lote e as leituras novas, e devolve a lista do que abrir e fechar. Não consulta banco. É onde mora a regra, e por isso é testada sem banco (`tests/Unit/AlertaTransicoesTest.php`).
- **`avaliar()`** é a parte que consulta e grava: busca as N − 1 leituras anteriores da lixeira (de **todas** as instalações dela) e os alertas abertos, descarta as leituras retroativas (anteriores à "fronteira", o maior `medido_em` já gravado), chama `transicoes()` e grava o resultado. Testado com banco em `tests/Feature/AlertaServiceTest.php`.
- **Custo:** 3 consultas por **lote**, não por leitura (lock da lixeira, últimas leituras, alertas abertos).
- Grava pelo *query builder*, não pelo Eloquent, pelo mesmo motivo do `TelemetriaService`: os instantes vão como texto ISO com `Z` e microssegundos. Como o Eloquent não participa, `created_at` e `updated_at` são preenchidos no próprio código.
- `leitura_abertura_id` aponta para a 3ª leitura (a que confirmou); `valor_disparo` é a ocupação dela; `motivo_resolucao` é sempre `'histerese'` por enquanto (quando existirem coletas, a coleta resolverá os alertas abertos com o motivo `'coleta'`).

**O que ainda não existe:** `temperatura_anomala`, `dispositivo_silencioso`, e a diferença entre **reconhecer** e **resolver** um alerta (`CLAUDE.md` §12.1, pendências). Hoje todo alerta só fecha pela própria leitura.

---

### `app/Console/Commands/`

**O que é.** Comandos de terminal próprios, no estilo de `php artisan migrate`. O Laravel descobre sozinho qualquer classe de `Commands/` que estenda `Command`; o nome vem do `$signature`. (Não confundir com `routes/console.php`, que define comandos como funções e aqui só tem o exemplo `inspire`.)

**O que nós colocamos.** Dois comandos que preparam e desfazem os **dispositivos simulados** usados pelo simulador (`RenVia/simulador/`):

| Comando | O que faz |
|---|---|
| `php artisan renvia:provisionar-simulados --ate=N` | Cria as lixeiras `REN-002..REN-N` e os dispositivos `SIM-002..SIM-N` (`tipo = 'simulado'`), com a instalação ativa, e grava os tokens em `storage/app/private/simulador-credenciais.json` (ignorado pelo Git; os tokens **não** são impressos no terminal). É idempotente e valida que dispositivo e lixeira são da mesma organização. Recusa tocar em dispositivo `real`. |
| `php artisan renvia:limpar-simulados` | Apaga as **leituras** dos dispositivos simulados, para o histórico sintético poder ser refeito (não há unicidade em `(instalacao_id, medido_em)`, então reenviar um período duplicaria as linhas). Sem `--confirmar` só mostra o que apagaria. Com `--incluir-alertas`, apaga também os alertas abertos por essas leituras, porque a FK `RESTRICT` de `alertas.leitura_abertura_id` impede apagar a leitura. |

Ambos só rodam em ambiente `local` ou `testing` (o `provisionar` aceita `--force` para sair disso; o `limpar` não tem como forçar), e nenhum toca na REN-001 nem no ESP32-001, o dispositivo **real**. A cadeia completa para regenerar o histórico está no README do simulador, e o conceito é: limpar → zerar o estado do simulador → reenviar numa passada cronológica única, para que toda leitura seja avaliada pelo `AlertaService`.

---

### `app/Providers/`

**O que é.** Um *Service Provider* é o lugar onde a aplicação **se configura ao iniciar**: registra serviços, define limites, ajusta comportamentos globais. Todo o "arranque" do Laravel passa por providers. A lista dos ativos está em `bootstrap/providers.php`.

**O que nós colocamos.** Só o `AppServiceProvider.php`, que faz quatro coisas no método `boot()` (as duas últimas desde a Etapa 18):

1. **`Schema::defaultTimePrecision(null)`**: sem isso, `timestampTz()` nas migrations geraria `timestamp(0) with time zone` (sem fração de segundo) em vez do `TIMESTAMPTZ` dos scripts SQL. **Não remover.** Se for removido, a validação de schema (ver [`backend/scripts/validacao/`](#backendscriptsvalidacao)) falha.
2. **O limitador `dispositivo`**: `RateLimiter::for('dispositivo', ...)`: 10 requisições por minuto, com a chave sendo o `id` do dispositivo. O nome `throttle:dispositivo` nas rotas aponta para cá. Ele lê o dispositivo de `$request->attributes`, onde o middleware `dispositivo` o deixou: de novo, por isso a ordem importa.
3. **`Sanctum::getAccessTokenFromRequestUsing(fn () => null)`**: desliga a busca de token Bearer do Sanctum. Usamos só sessão; sem esta linha, o token do ESP32 (`Bearer 1.xxx`) numa rota de usuário faria o Sanctum procurar a tabela `personal_access_tokens`, que não existe, e a resposta seria 500. **Não remover.**
4. **O limitador `login`**: 5 tentativas por minuto por e-mail + IP (`throttle:login`), contra tentativa de senha em série.

---

### `bootstrap/app.php`

**O que é.** O arquivo onde o Laravel é montado: quais arquivos de rotas existem, quais middlewares existem, e o que fazer com exceções. Antigamente isso ficava espalhado em vários arquivos; nas versões recentes concentra-se aqui.

**O que registramos lá:**

| Bloco | O que faz |
|---|---|
| `withRouting` | liga `routes/web.php`, `routes/api.php`, `routes/console.php` e a rota `/up` (health check padrão do Laravel, diferente do nosso `/api/v1/health`). O prefixo `api` das rotas de API vem daqui. |
| `withMiddleware` → `alias` | cria os apelidos `dispositivo` (`AutenticarDispositivo`), `corpo.json` (`ExigirCorpoJson`) e `usuario.ativo` (`GarantirAcessoAtivo`) para as rotas. |
| `withMiddleware` → `redirectGuestsTo(fn () => null)` | (Etapa 18) o padrão do Laravel manda o visitante não autenticado para `route('login')`, que não existe; num pedido sem `Accept: application/json` isso viraria 500. Sem redirecionamento, o `ErroApi` responde 401. **Não remover.** |
| `withMiddleware` → `prependToPriorityList` | garante que `AutenticarDispositivo` rode **antes** do `ThrottleRequests` (ver [`app/Http/Middleware/`](#a-ordem-dos-middlewares-importa-e-tem-uma-armadilha)). |
| `withExceptions` → `shouldRenderJsonWhen` | exceções em `api/*` (ou com `Accept: application/json`) são renderizadas como JSON. |
| `withExceptions` → `render` | toda exceção em `api/*` passa pelo `ErroApi::deExcecao()`. A decisão é pelo **caminho**, então vale até sem `Accept: application/json`, e até para 404 e 405, que acontecem antes de qualquer middleware. |

---

### `routes/`

**O que é.** Os arquivos que dizem "esta URL chama este controller".

| Arquivo | Para quê, em geral | No RenVia |
|---|---|---|
| `web.php` | Páginas web com navegador: sessão, cookie, proteção CSRF. | Só a rota padrão do scaffold (`/`). **Não usamos:** o frontend é um projeto React separado. |
| `api.php` | APIs consumidas por programas: sem sessão, sem cookie, normalmente com token. Todas as rotas ganham o prefixo `/api`. | **É onde está toda a API**, inclusive as rotas de usuário, que ligam sessão e cookie só para o próprio grupo (Sanctum SPA). |
| `console.php` | Comandos de terminal (`php artisan algum:comando`) escritos como funções. | Só o exemplo `inspire` do scaffold. Sem uso. |

**Por que criamos o `api.php` manualmente.** Em um projeto Laravel recente o `api.php` **não existe** até você rodar `php artisan install:api`. Esse comando também instalaria o **Sanctum** (biblioteca de autenticação por token para *usuários*) e criaria a migration `personal_access_tokens`, sem nenhum consumidor. A autenticação do dispositivo (contrato §2) é própria e não depende dele. Na Etapa 18 o Sanctum foi instalado **só pelo Composer**, com o config publicado à parte (`--tag=sanctum-config`): **nunca** rode `install:api`, que publicaria a migration de tokens e ofereceria rodar `migrate` (`CLAUDE.md` §9.1).

O `routes/api.php` atual (resumido; o arquivo tem os comentários):

```php
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);

    // Dispositivos: token próprio. Sem sessão, cookie ou CSRF.
    Route::middleware(['dispositivo', 'throttle:dispositivo'])->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
        Route::post('/telemetria', TelemetriaController::class)->middleware('corpo.json');
    });

    // Usuários: sessão por cookie (Sanctum SPA), só neste grupo.
    Route::middleware(EnsureFrontendRequestsAreStateful::class)->group(function () {
        Route::post('/auth/login', LoginController::class)->middleware('throttle:login');

        Route::middleware(['auth:sanctum', 'usuario.ativo'])->group(function () {
            Route::post('/auth/logout', LogoutController::class);
            Route::get('/auth/me', UsuarioAtualController::class);
            Route::put('/auth/senha', AlterarPropriaSenhaController::class);
            Route::put('/usuarios/{id}/senha', RedefinirSenhaController::class);

            // Consultas do dashboard (Etapa 19): só leitura.
            Route::get('/lixeiras', ListarLixeirasController::class);
            Route::get('/lixeiras/{id}', MostrarLixeiraController::class);
            Route::get('/lixeiras/{id}/leituras', ListarLeiturasController::class);
            Route::get('/alertas', ListarAlertasController::class);
        });
    });
});
```

O prefixo `api` vem de `bootstrap/app.php`; a versão `v1` fica aqui. Repare em quem passa por quê: o `/health` é público; as rotas de dispositivo exigem token e têm throttle; só o `POST` de telemetria exige corpo JSON; as de usuário exigem sessão, exceto o login. A rota `/sanctum/csrf-cookie` é registrada pelo próprio Sanctum.

---

### `config/`

**O que é.** Arquivos de configuração: cada um devolve um array com as opções de uma parte do Laravel (banco, e-mail, cache, autenticação…). Os valores costumam vir do arquivo `.env` via `env('CHAVE', 'padrão')`. O `.env` **não** é versionado (guarda senhas); o `.env.example` é o modelo.

**O que nós alteramos** (o resto é padrão do Laravel):

#### `config/database.php`

Na conexão `pgsql`: **`'timezone' => 'UTC'`**, fixo e **sem `env()`** de propósito.

*Por quê:* o Laravel envia datas ao PostgreSQL como `Y-m-d H:i:s`, **sem fuso**. Se a sessão do PostgreSQL estiver em outro fuso, ela lê esse valor UTC como hora local, e o instante gravado fica deslocado (3 horas no futuro em `America/Sao_Paulo`). O fuso da sessão vem do `postgresql.conf` de cada máquina, que herda o do Windows, então o bug mudaria de tamanho de máquina em máquina. Fixar na conexão resolve para todos. Teste de regressão: `tests/Feature/FusoHorarioTest.php`. **Não alterar sem nova decisão** (`CLAUDE.md` §6.6).

> Dica para quem conecta no `psql` manualmente: a **sua** sessão pode mostrar `America/Sao_Paulo`, e isso é normal. Só as conexões do Laravel são forçadas a UTC. Use `at time zone 'UTC'` ao conferir valores (veja a seção 4).

#### `config/auth.php`

- O provider de usuários aponta para o nosso `App\Models\Usuario` (em vez do `User` padrão).
- O *broker* de redefinição de senha por e-mail está **desligado** com `'passwords' => null` (Etapa 18): a senha é redefinida por um admin, não por link. **Tem de ser `null`**: o Laravel mescla este arquivo com o `config/auth.php` do próprio framework, e sem a chave (ou com `[]`) o broker padrão, apontando para a tabela inexistente `password_reset_tokens`, voltaria. Um teste confere.

#### `config/sanctum.php` e `config/cors.php` (Etapa 18)

- `sanctum.php`: `stateful` = origens do frontend que recebem sessão (`SANCTUM_STATEFUL_DOMAINS`, padrão `localhost:5173`, **sem** `127.0.0.1` de propósito); guard `web`; o CSRF é o `PreventRequestForgery` do Laravel 13.
- `cors.php`: `allowed_origins = [FRONTEND_URL]` e `supports_credentials = true`. Sem credenciais o navegador descarta o cookie; com credenciais, `*` é proibido.

#### `config/session.php`

O valor padrão do driver passou de `database` para `file` (Etapa 18): não existe tabela `sessions`. O `.env` já usava `file`.

#### `config/app.php`

O fuso da aplicação é fixo em UTC (esta versão do Laravel não lê `APP_TIMEZONE` do `.env`).

---

### `database/migrations/`

**O que é.** Uma *migration* é um arquivo PHP que descreve **uma mudança no banco** (criar tabela, adicionar coluna). Duas vantagens: o banco de cada integrante é montado com `php artisan migrate`, sem copiar SQL na mão, e a mudança fica versionada no Git. O Laravel anota na tabela `migrations` quais já rodaram, e só executa as novas. Cada uma tem `up()` (aplica) e `down()` (desfaz).

**O que nós colocamos.** Nove migrations, de `2026_10_05_000001_create_organizacoes_table.php` até `..._000009_create_coletas_table.php`. O prefixo comum faz a ordem alfabética coincidir com a ordem das dependências (uma tabela com FK só pode ser criada depois da tabela referenciada).

**A regra de ouro: os scripts SQL mandam.** `RenVia/database/*.sql` são a fonte de verdade da modelagem. As migrations são traduções **fiéis**. Mudou o schema? Começa no script SQL e só depois é refletido na migration (`CLAUDE.md` §6.1). Não confundir com `backend/database/`, que é a pasta padrão do Laravel (onde estão as migrations e os seeders).

**Por que usamos `DB::statement()` em vários pontos.** O *Schema Builder* do Laravel (`$table->string(...)`) cobre o caso comum, mas não sabe expressar tudo o que os scripts têm. Nesses casos usamos SQL cru:

| O que | Por que o Schema Builder não serve |
|---|---|
| `CHECK` (`chk_dispositivos_tipo`, `chk_leituras_ocupacao`…) | não há método para `CHECK` |
| Índices **parciais** (`WHERE encerrada_em IS NULL`) e com `DESC` | não representa a cláusula `WHERE` do índice |
| Renomear a PK de `dispositivos_pkey` para `pk_dispositivos` | o Laravel escolhe o nome automático; os scripts usam o nosso |

Outras convenções de tradução (cada uma corrige uma diferença real que a validação de schema detectou; a lista completa está em `CLAUDE.md` §6.5):

- FKs sempre com `foreign('col', 'fk_...')->references('id')->on('t')->restrictOnDelete()`, nunca `foreignId()->constrained()`. Nenhuma FK usa `ON DELETE CASCADE`.
- Datas de auditoria: `timestampTz('created_at')->default(DB::raw('now()'))`, nunca `timestamps()`.
- Todo default numérico usa `DB::raw('N')`; sem isso o PostgreSQL guardaria `'70'::smallint` em vez de `70`.
- `down()` só faz `Schema::dropIfExists(...)`.

---

### `database/seeders/`

**O que é.** Um *seeder* popula o banco com dados iniciais ou de desenvolvimento. `php artisan db:seed` roda o `DatabaseSeeder`, que chama os outros em ordem.

**O que nós colocamos.** Cinco seeders. A ordem segue as dependências de FK, e todos são **idempotentes**: rodar duas vezes não duplica nada (cada um verifica se o registro já existe pela sua chave natural).

| Seeder | O que cria | Detalhe importante |
|---|---|---|
| `OrganizacaoSeeder` | A organização FHO | O CNPJ `11.111.111/0001-91` é **sintético** (dígitos verificadores válidos, raiz obviamente fictícia); não é da FHO nem de empresa real. |
| `UsuarioSeeder` | `superadmin@`, `admin@` e `operador@renvia.invalid` | As senhas vêm de `SEED_*_PASSWORD` no `.env`; **não existe senha padrão no código**. Sem a variável, o seeder falha com mensagem clara. O hash é feito pelo cast `hashed` do Model. O superadmin tem `organizacao_id = NULL`. |
| `LixeiraSeeder` | A lixeira `REN-001` | Latitude/longitude `0,0` são uma **sentinela** ("localização não definida"), não uma coordenada real. `altura_util_mm = 260` e `zona_morta_mm = 20` são **estimativas**: a lixeira física ainda não chegou. |
| `DispositivoSeeder` | O dispositivo real `ESP32-001` e o token dele | Gera o segredo, grava só o **bcrypt** no banco, imprime o token **uma única vez** e o grava em `storage/app/private/seed-tokens.txt` (ignorado pelo Git). Se o dispositivo já existe, o token **não** é recriado. `firmware = 'nao-reportado'` é um valor deliberadamente "não versão", até o ESP32 reportar. |
| `InstalacaoSeeder` | A instalação ativa ESP32-001 → REN-001 | **Valida que dispositivo e lixeira são da mesma organização** (regra obrigatória do `CLAUDE.md` §7) e recusa criar se um dos dois já tem outro vínculo ativo. Sem calibração de peso (`peso_offset` e `peso_escala` ficam `NULL`: HX711 não instalado). |

---

### `tests/`

**O que é.** Testes automatizados, executados com `php artisan test` (PHPUnit; **não** usamos Pest). Duas pastas, com um critério prático:

- **`tests/Unit/`**: testa uma peça isolada, sem banco e sem HTTP. Rápido.
- **`tests/Feature/`**: testa uma funcionalidade inteira, com o Laravel de pé e o banco real. É onde mandamos requisições HTTP de mentira (`$this->postJson(...)`) e conferimos resposta e banco.

**Os testes rodam no PostgreSQL, em `renvia_test`**, nunca no banco de desenvolvimento `renvia` e nunca em SQLite. O `phpunit.xml` força `DB_DATABASE=renvia_test` com `force="true"`, o que impede o teste de tocar no `renvia` mesmo que o `.env` aponte para ele. A maioria dos testes usa `RefreshDatabase`: recria o estado do banco a cada teste.

**O que nós colocamos:**

| Arquivo | Cobre |
|---|---|
| `Unit/CalculoLeituraTest.php` | As fórmulas `ocupacaoPara` e `pesoKgPara`, com Models em memória: meio-ponto, limites, zona morta, calibração ausente. Nada é gravado. |
| `Feature/Api/HealthTest.php` | `/health` responde sem autenticação. |
| `Feature/Api/ErrosApiTest.php` | O formato único de erro: 404, 405, 422, 500 (sem vazar detalhes internos) e que rotas `web` continuam fora do formato da API. |
| `Feature/Api/AutenticacaoDispositivoTest.php` | O middleware `AutenticarDispositivo`: 200, `Bearer` sem diferenciar maiúsculas, `ultimo_contato_em` sem mexer em `updated_at`, e cada caso de 401/403/409, incluindo que as três causas de 401 têm resposta idêntica. |
| `Feature/Api/TelemetriaApiTest.php` | O endpoint pela rota: estrutura da resposta, lote parcial, 400/413/415/422/429, e a **ordem dos middlewares** (autenticação antes do corpo, throttle depois da autenticação). |
| `Feature/TelemetriaServiceTest.php` | A regra de negócio chamando o Service direto: validação por item, idempotência, derivados, tempo (modos A e B, limites inclusivos), atualização do `rssi`/`firmware` e o fallback item a item. O maior arquivo de testes. |
| `Feature/FusoHorarioTest.php` | Regressão do bug de fuso (Etapa 13): sessão em UTC, Eloquent contra `clock_timestamp()`, binding Carbon e round-trip. |
| `Unit/AlertaTransicoesTest.php` | A lógica dos alertas sem banco: `Lixeira::limiaresDeNivel()` e `AlertaService::transicoes()` (fronteiras de abertura e fechamento, debounce de 3, saltos de NORMAL direto a CRÍTICO e de volta, episódio que abre e fecha no mesmo lote, alerta que já estava aberto, limiares configuráveis). |
| `Feature/AlertaServiceTest.php` | Os alertas gravados de verdade, entrando pelo `TelemetriaService` como na API: campos e instantes exatos, debounce atravessando lotes e instalações da mesma lixeira, leituras duplicadas, rejeitadas e retroativas que não avaliam, índice único dos alertas abertos, e a falha da avaliação (leituras gravadas, log e recuperação no lote seguinte). |
| `Feature/Console/ProvisionarSimuladosTest.php`, `Feature/Console/LimparSimuladosTest.php` | Os dois comandos dos simulados, com leituras **reais e simuladas no mesmo banco** de teste: só as simuladas saem, e tudo o que é de dispositivo real fica idêntico. O arquivo de credenciais vai para um caminho temporário. |
| `Feature/Auth/LoginTest.php` | Login, logout e `/auth/me`: falhas com resposta idêntica, 429 no 6º erro, troca da identificação da sessão, sessão real com cookie entre requisições, desativação no meio da sessão, e as armadilhas que dariam 500 (sem `Accept`; `Bearer` do ESP32 numa rota de usuário). |
| `Feature/Auth/IsolamentoOrganizacaoTest.php` | O critério da Etapa 18: usuário de A não acessa lixeira de B nem conhecendo o id. **Etapa 24 (invertido):** o superadmin recebe 403 nas duas, e os scopes não lhe devolvem nada. **Desde a Etapa 19 roda contra as rotas reais** `GET /lixeiras` e `/lixeiras/{id}` (a rota artificial `_teste` foi removida). Inclui a armadilha do `IS NULL` registrada como teste. |
| `Feature/Auth/IsolamentoIndiretoTest.php` | O `visivelPara` de `instalacoes`, `alertas` e `leituras` (isolamento pela lixeira): cada organização vê só o seu, o superadmin não vê nada (Etapa 24), e não superadmin sem organização lança exceção. |
| `Unit/ConsultaLixeirasTest.php` | Sem banco: `conectividade()` (incluindo a borda do limite e o fator nomeado), `estado()` e `origem()`. |
| `Feature/Api/LixeirasListagemTest.php` | `GET /lixeiras`: formato, origem real/simulado/sem dispositivo, estado derivado, conectividade, **leitura retroativa que não vira a última**, empate de `medido_em`, troca de ESP32, filtros, paginação com 422 nos limites, lista vazia e a **trava de N+1** (6 consultas com 3 ou com 20 lixeiras). |
| `Feature/Api/LixeiraDetalheTest.php` | `GET /lixeiras/{id}`: cadastro, geometria, limiares, instalações, última leitura com bruto separado de derivado, calibração de peso que não sai, e o 404 idêntico entre outra organização e id inexistente. |
| `Feature/Api/LeiturasHistoricoTest.php` | `GET /lixeiras/{id}/leituras`: ordem por `medido_em`, retroativa, empate com paginação um a um, instalações históricas com o dispositivo certo, período `[de, ate)` com precisão de milissegundos, 422 de período e de paginação. |
| `Feature/Api/AlertasListagemTest.php` | `GET /alertas`: abertos e resolvidos, filtros, **lista de abertos vazia com 200**, e o filtro por lixeira de outra organização igual ao de uma inexistente. |
| `Feature/Api/NenhumaCredencialVazaTest.php` | Varre o JSON bruto das quatro rotas (como admin da organização; o superadmin recebe 403 desde a Etapa 24) atrás de chaves e valores sensíveis. |
| `Feature/Auth/SuperadminInstitucionalTest.php` | Etapa 24: o superadmin contra **todas** as rotas operacionais e de usuários, com ids das duas organizações na URL e no corpo e ids inexistentes: 403 idêntico e banco intacto. Respostas institucionais sem nada operacional. |
| `Feature/Admin/AdministradorInicialTest.php` | Etapa 24: designar (uma vez só, organização ativa, e-mail único, corrida), reemitir e corrigir antes da ativação, perda definitiva depois dela. |
| `Feature/Auth/PrimeiroAcessoTest.php` | Etapa 24: senha temporária, bloqueio `senha_pendente` em **toda** rota de usuário (varre o inventário), troca, liberação na mesma sessão, redefinição que volta ao primeiro acesso, ordem dos middlewares. |
| `Feature/Auth/SeedersDeDemonstracaoTest.php` | Etapa 24: as contas dos seeders entram sem troca obrigatória e o seeder é idempotente. |
| `Feature/Console/RecuperarAcessoAdminTest.php` | Etapa 24: o comando de recuperação excepcional (nunca cria conta, motivo e confirmação, `--reativar`, log sem a senha, senha em arquivo nenhum). |
| `Unit/SenhaTemporariaTest.php` | Etapa 24: formato, alfabeto sem ambíguos e ausência de repetição da senha temporária. |
| `Feature/Api/TelemetriaAlimentaConsultasTest.php` | Ponta a ponta: o dispositivo envia pela API e o dashboard enxerga; retroativa real não vira a última; as duas autenticações continuam independentes. |
| `Feature/PreparaConsultas.php` | **Não é teste:** trait com dispositivos, instalações, leituras (com instante exato, por `DB::table()`, para criar retroativas e empates) e alertas. |
| `Feature/Auth/RedefinirSenhaTest.php` | Cada regra de papel da redefinição de senha, `papel`/`organizacao_id` proibidos no corpo, e o encerramento das sessões do alvo. |
| `Feature/Auth/RegressaoDispositivoTest.php` | A telemetria não foi afetada: sem cookie nenhum na resposta, mesmo com `Origin` do frontend; sessão de usuário não autentica rota de dispositivo. |
| `Feature/ArquiteturaRotasTest.php` | Regras conferidas por teste: toda rota de `/api/v1` é de dispositivo, pública listada, ou exige `auth:sanctum` + `usuario.ativo`; o stateful do Sanctum não está no grupo `api`; `personal_access_tokens` não existe; o broker de senha é `null`; nenhuma rota `_teste`; e as consultas do dashboard só aceitam `GET`. |
| `Feature/PreparaDuasOrganizacoes.php` | **Não é teste:** trait com duas organizações, cinco usuários e os helpers de sessão (`login`, `novaRequisicao`, `outroNavegador`, `usarCookieDeSessaoDe`). |
| `Feature/PreparaTelemetria.php` | **Não é teste:** é um *trait* (bloco de código reaproveitável) que monta o cenário comum (organização, lixeira, dispositivo, instalação) e **congela o relógio** com `travelTo`, para os limites de plausibilidade serem testados com exatidão. |
| `Feature/Api/VerificaErroApi.php` | Também um trait: a asserção `assertErroApi()`, que confere o formato de erro no JSON **bruto** (o `assertJson` do Laravel aceitaria `"detalhes": []` no lugar de `{}`). |
| `Feature/ExampleTest.php`, `Unit/ExampleTest.php` | Sobras do scaffold do Laravel. |

> **Um detalhe sobre os testes de datas:** os testes de telemetria conferem instantes contra um **literal ISO com `Z`** interpretado pelo próprio PostgreSQL, e não contra a serialização do Laravel. Se escrita e leitura estiverem deslocadas igualmente, elas "se encontram" e um teste ingênuo passa mesmo com o bug. Comparar com uma referência independente é o que pega o erro.

**Lacuna conhecida:** não há teste automatizado de concorrência real (o PHPUnit usa uma conexão só), o que vale para o lock do dispositivo e para o da lixeira. O `CLAUDE.md` registra um script manual pendente para verificar o lock com duas requisições em paralelo.

---

### `backend/scripts/validacao/`

**O que é.** **Pasta nossa**, fora das convenções do Laravel. Ferramentas que verificam que as migrations produzem o mesmo schema dos scripts SQL.

| Arquivo | O que faz |
|---|---|
| `validar_schema.sh` | O script principal (rode no Git Bash): recria o banco `renvia_ref` aplicando os 9 scripts SQL, migra `renvia_test` com as migrations, extrai os dois schemas (colunas, constraints, índices) e compara com `diff`. A **única** diferença aceita é a tabela `migrations`. Resultado `PASSOU` ou `FALHOU`. **Toda alteração de schema (script SQL ou migration) deve terminar com essa validação passando.** |
| `migrar_teste.php` | Uma **trava de segurança**: só roda `migrate:fresh` se o banco realmente conectado for `renvia_test`. Força o banco antes do boot do Laravel e, depois do boot, pergunta ao próprio PostgreSQL com `current_database()`. `migrate:fresh` apaga todas as tabelas; esta trava evita que ele rode no `renvia` por engano. |
| `extrair_schema.sql` | Consulta determinística que lista colunas, constraints e índices, usada pelo `diff`. |
| `seed_teste.php` | Roda e verifica os seeders **somente** em `renvia_test`, com a mesma trava (`semear` / `verificar`). |

> **Regra prática:** nunca rode `php artisan migrate:fresh` direto. Se o `.env` apontar para `renvia`, você apaga o banco de desenvolvimento. Use os scripts acima.

---

### `backend/scripts/alertas/`

**O que é.** Também **pasta nossa**. Fica separada de `validacao/` porque o propósito é outro: aquela prova que o **schema** das migrations é o dos scripts SQL (e só mexe em `renvia_test`/`renvia_ref`); esta confere **dados** do banco de desenvolvimento (`renvia`) e **só lê**.

| Arquivo | O que faz |
|---|---|
| `exportar_leituras_alertas.php` | Só `SELECT`: exporta as leituras e os alertas das lixeiras simuladas para `storage/app/private/export-alertas.json` (ignorado pelo Git). |
| `reconstruir_alertas.py` | Reconstrói os episódios esperados pela regra do `CLAUDE.md` §12.1 e compara com os alertas gravados. Código de saída 0 se forem idênticos, 1 se houver diferença. Com `--log`, relata os lotes do simulador que tiveram timeout e retentativa. |

**O que prova e o que não prova:** confere a implementação (`AlertaService`) **contra a especificação** do §12.1; não é um oráculo independente dela (é uma segunda implementação da mesma regra). Só vale para histórico enviado numa passada cronológica: leituras retroativas não avaliam alertas por design, então um histórico fora de ordem diverge sem que haja bug. O cabeçalho do script detalha. O uso está no README do simulador ("Regenerar o histórico com alertas").

---

## 4. Coisas que surpreendem

Resumo de armadilhas que já apareceram:

1. **O limite de 10 requisições/minuto é por dispositivo e vale para todas as rotas de dispositivo.** Ao testar à mão com `curl`, cada `GET /dispositivo` consome o mesmo balde do `POST /telemetria`. Passou de 10 no mesmo minuto: 429 com `Retry-After`. Token errado **não** consome o balde.
2. **Reenvio devolve `recebido_em` novo, mas o banco guarda o original.** A resposta de uma `duplicada` traz o instante da requisição atual; a linha em `leituras` continua com o `recebido_em` do primeiro recebimento.
3. **O `psql` mostra horas no seu fuso local, e o Laravel grava em UTC.** `15:38-03` e `18:38 UTC` são o mesmo instante. Para conferir sem se confundir: `select col at time zone 'UTC' from ...`.
4. **`updated_at` não muda em `ultimo_contato_em`, `rssi` e `firmware`.** Isso é proposital (são estado de comunicação, não cadastro) e acontece porque usamos `toBase()->update()`, que pula o Eloquent. Se você usar `save()` nesses campos, passará a mudar.
5. **Não há trigger de `updated_at`.** Depois da criação, quem mantém o `updated_at` é o Eloquent. Um `UPDATE` direto no SQL precisa atualizá-lo explicitamente (`CLAUDE.md` §6.3).
6. **O token do dispositivo só existe em claro na saída do seeder.** O banco guarda o hash, que não é reversível. Se perdeu o token, não há como recuperá-lo; é preciso emitir outro (rotação ainda não implementada).
7. **Há duas pastas `database/`.** `RenVia/database/` (scripts SQL, fonte de verdade) e `RenVia/backend/database/` (migrations e seeders do Laravel). Não confundir nem juntar.
8. **O `/api/v1/health` não toca no banco.** Ele responde 200 mesmo com o PostgreSQL parado. Serve para saber se a **API** está de pé, não se o sistema inteiro funciona.
9. **O alerta nasce depois da 3ª leitura, não da primeira.** A lixeira cruza 90 % às 10:00 e o alerta crítico só aparece, com `aberto_em` de 10:30, quando a 3ª leitura seguida confirma (na lixeira padrão, de 900 s). Do mesmo modo, fecha 3 leituras depois de cair abaixo de 85 %. É deliberado (seção 2, debounce).
10. **Um alerta pode ter `aberto_em` muito anterior a `created_at`.** `aberto_em` e `resolvido_em` usam o `medido_em` da leitura, e `created_at` o instante em que o backend gravou. Num histórico enviado de uma vez, a diferença chega a semanas. Séries e durações usam `aberto_em`/`resolvido_em`.
11. **Lote retroativo não abre nem fecha alerta.** Leitura com `medido_em` anterior ao maior já gravado da lixeira entra no histórico, mas não é avaliada (e nenhum alerta já gravado é reescrito). Por isso o histórico simulado só gera alertas certos se for enviado **do mais antigo para o mais recente, numa passada única** (README do simulador).
12. **`duplicada` num lote do simulador não é defeito.** Se uma resposta demora mais que o timeout do cliente, ele reenvia o mesmo lote e recebe `duplicada`. Aconteceu na regeneração de 02/11/2026 (11 lotes) com o `php artisan serve` de processo único saturado; os dados e os alertas ficaram corretos (README do simulador, seção "Timeouts, retentativas e idempotência").
13. **Um bug na avaliação dos alertas não derruba a ingestão.** O erro vai para o log (`storage/logs`) com nível `error`, e a resposta ao dispositivo é 200. Para saber se algo falhou em silêncio, olhe o log, não a resposta.
14. **`localhost` e `127.0.0.1` são sites diferentes para o cookie de sessão.** O `php artisan serve` mostra `127.0.0.1:8000` e o Vite abre o React em `localhost:5173`. Se a página e a API estiverem em hosts diferentes, o cookie não é gravado: o login dá 403, 419, ou dá 200 e o `/auth/me` seguinte dá 401, tudo parecendo bug de código. Use o **mesmo** nome de host nos dois lados (`docs/api/contrato-usuarios.md` §1.1).
15. **Nos testes, o CSRF não é verificado, e cookies e cabeçalhos persistem entre requisições.** O Laravel pula o CSRF quando roda testes; e o `withHeaders`/`withCookie` de uma requisição continua valendo nas seguintes, assim como o usuário guardado pelo guard. Por isso os testes de sessão usam `novaRequisicao()` e `outroNavegador()`, e o CSRF foi conferido à mão (`curl`) na Etapa 18.
16. **`composer require "pacote:^X"` pelo `composer.bat` perde o `^`.** O `^` é o caractere de escape do `cmd.exe`, e o Composer recebe a versão exata. Chame o `composer.phar` direto pelo PHP (`CLAUDE.md` §9.1).
