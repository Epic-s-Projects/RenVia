# RenVia — Arquitetura do backend

Guia para quem vai trabalhar no backend (`RenVia/backend/`) e não acompanhou a construção. Pressupõe pouca familiaridade com Laravel.

**Como ler:** a seção 1 mostra o caminho de uma requisição, do ESP32 até o PostgreSQL. É a mais importante: se você ler só uma, leia essa. A seção 2 explica os conceitos do domínio. A seção 3 percorre as pastas, uma a uma.

**Este documento não repete o que já está escrito em outro lugar.** Ele remete a:

- `docs/api/contrato-telemetria.md` (chamado de **contrato**): o formato exato da API, a tabela de erros e as decisões de protocolo.
- `CLAUDE.md`: as regras do projeto e as decisões já tomadas.
- `database/*.sql` (na raiz do repositório): os scripts SQL, fonte de verdade da modelagem.

**Estado em que este documento foi escrito (Etapa 15).** Existem três rotas: `GET /api/v1/health`, `GET /api/v1/dispositivo` e `POST /api/v1/telemetria`. Não existem ainda alertas, eventos, coletas, consultas para o dashboard, autenticação de usuário nem isolamento por organização. Onde um conceito é descrito mas ainda não existe no código, o texto avisa.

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
   - [`app/Services/`](#appservices)
   - [`app/Providers/`](#appproviders)
   - [`bootstrap/app.php`](#bootstrapappphp)
   - [`routes/`](#routes)
   - [`config/`](#config)
   - [`database/migrations/`](#databasemigrations)
   - [`database/seeders/`](#databaseseeders)
   - [`tests/`](#tests)
   - [`backend/scripts/validacao/`](#backendscriptsvalidacao)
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
  6. TelemetriaService
       │   valida cada item, calcula ocupação e peso, grava
       ▼
  7. PostgreSQL
           trava o dispositivo, INSERT ... ON CONFLICT DO NOTHING RETURNING
```

Se qualquer etapa falhar, a requisição **para ali** e as seguintes não rodam. Todo erro sai no mesmo formato JSON (seção [`app/Http/Respostas/`](#apphttprespostas)):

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

Dentro de uma transação curta: trava a linha do dispositivo (`SELECT … FOR UPDATE`), descobre o maior `medido_em` já conhecido, insere o lote em um único `INSERT … ON CONFLICT DO NOTHING RETURNING` e, se for o caso, atualiza `rssi` e `firmware` do dispositivo. O que voltou no `RETURNING` é `aceita`; o que não voltou é `duplicada`.

### O que acontece com cada dado, de ponta a ponta

Exemplo real, verificado na Etapa 15 contra o banco `renvia`. A lixeira REN-001 tem `altura_util_mm = 260` e `zona_morta_mm = 20`.

| Entrada | Saída gravada em `leituras` |
|---|---|
| `distancia_mm: 140` | `distancia_mm = 140` (bruto, intocado) e `ocupacao_pct = 50` (derivado: (260 − 140) ÷ (260 − 20) × 100) |
| `rssi: -67` | `rssi = -67`; também vira `dispositivos.rssi` (é a medição mais recente conhecida) |
| `medido_em: "…18:37:47Z"` | `medido_em = 18:37:47+00` |
| (não enviado) | `recebido_em` = relógio do servidor, no instante em que a requisição chegou |

Se o **mesmo** payload for reenviado, a resposta é 200 com `status: "duplicada"` e a linha no banco **continua sendo uma só, com o `recebido_em` original**. A resposta, porém, traz o `recebido_em` da requisição **nova**: o campo da resposta diz "quando recebi *este* envio", não "quando a leitura foi gravada".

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

Regras que valem para a implementação futura (`CLAUDE.md` §7):

- Para `admin` e `operador`, a organização vem do **usuário autenticado**, nunca de um campo enviado pelo frontend.
- O filtro por organização deve ficar em **um lugar só** (um *scope* ou *service*), não repetido em cada controller.
- O banco **não** impede ligar um dispositivo de uma organização a uma lixeira de outra (um `CHECK` não consulta outra tabela). Quem criar uma instalação **deve** validar isso na aplicação, ou há vazamento entre organizações. Hoje só o `InstalacaoSeeder` faz essa validação, porque ainda não há tela nem API para criar instalações.

> **Estado atual:** o isolamento por organização **ainda não está implementado**. Os comentários do `Lixeira` dizem que o *Global Scope* entra na etapa de multi-tenancy, depois da autenticação de usuário. A API de telemetria é segura hoje porque a organização vem do dispositivo autenticado, e não de algo enviado pelo cliente.

### Histerese: por que o alerta abre em 90 % e fecha em 85 %

> **Ainda não implementado.** O `AlertaService` é etapa própria. O conceito importa porque ele define regras do banco que já existem (`limiar_atencao`, `limiar_critico`, `histerese_pct` em `lixeiras`; índice parcial em `alertas`).

Imagine um alerta que abre em 90 % e fecha em 90 %. A lixeira está em 89 %, o sensor oscila ±2 e a leitura vai 89, 91, 89, 90, 88, 91… O alerta abriria e fecharia a cada leitura, enchendo o dashboard de notificações para **um único problema**.

**Histerese** é uma folga: a condição para **abrir** é diferente da condição para **fechar**. Na lixeira padrão (`limiar_critico = 90`, `histerese_pct = 5`):

| Transição | Condição |
|---|---|
| NORMAL → ATENÇÃO | ocupação ≥ 70 |
| ATENÇÃO → CRÍTICO | ocupação ≥ 90 |
| CRÍTICO → ATENÇÃO | ocupação **< 85** |
| ATENÇÃO → NORMAL | ocupação **< 65** |

Depois de abrir em 90, a oscilação entre 86 e 91 não fecha nem reabre nada: o alerta só se encerra quando a ocupação cai de fato abaixo de 85. O resultado é **um alerta por episódio**, não um por leitura. O índice único parcial `(lixeira_id, tipo) WHERE resolvido_em IS NULL` impede, no banco, dois alertas abertos do mesmo tipo na mesma lixeira. Detalhes: `CLAUDE.md` §12.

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
| `Usuario` | pertence a `organizacao`; tem muitas `coletas` | estende `Authenticatable` para a futura autenticação; `password` com cast `hashed` e escondido (`$hidden`) |
| `Lixeira` | pertence a `organizacao`; tem muitas `instalacoes`, `alertas`, `coletas` | tem `ocupacaoPara()` (abaixo) |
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

#### Os dois métodos de cálculo

São funções puras (dependem só dos próprios dados do Model, não consultam o banco), por isso são testadas sem banco em `tests/Unit/CalculoLeituraTest.php`.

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

O `Controller.php` (classe-base, vazia) vem do Laravel.

Os controllers pegam o dispositivo e a instalação com `$request->attributes->get('dispositivo')` e `->get('instalacao')`, **não** com `$request->user()`: o ESP32 não é um usuário (`CLAUDE.md` §9).

---

### `app/Http/Middleware/`

**O que é.** Veja a explicação na [seção 1](#o-que-é-um-middleware-em-uma-frase). Um middleware recebe a requisição, faz alguma coisa e **ou** chama `$next($request)` (deixa passar) **ou** devolve uma resposta direta (barra). Os middlewares são registrados com um apelido em `bootstrap/app.php` e depois citados nas rotas.

**O que nós colocamos.** Dois arquivos:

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

#### A ordem dos middlewares importa (e tem uma armadilha)

A ordem na rota é `dispositivo` → `throttle:dispositivo` → `corpo.json`. O `bootstrap/app.php` tem uma linha extra (`prependToPriorityList`) que **não deve ser removida**: sem ela o Laravel reordena o throttle para *antes* da autenticação (ele mantém uma lista interna de prioridade), e o limite por dispositivo deixaria de funcionar, porque o dispositivo ainda não seria conhecido. Há testes que cobrem isso (`test_throttle_roda_depois_da_autenticacao`).

---

### `app/Http/Requests/`

**O que é.** Um *Form Request* é uma classe só para **validar** uma requisição. O controller declara que recebe um `TelemetriaRequest` e o Laravel executa a validação **antes** de chamar o controller; se falhar, o controller nem roda.

**Por que separado.** Validar dentro do controller o enche de regras e mistura duas responsabilidades. A classe própria permite ler as regras de uma vez e reutilizá-las.

**O que nós colocamos.** `Api/V1/TelemetriaRequest.php`, que valida **só o envelope** (`leituras`, `firmware`, `uptime_envio_ms`). Os itens não são validados aqui, e isso é uma decisão: se o Form Request validasse os itens, um único item ruim viraria um 422 que descarta o lote inteiro, e o firmware perderia leituras boas. A validação por item fica no `TelemetriaService`, que devolve `rejeitada` só para o item problemático.

Duas coisas para notar:

- `messages()` e `attributes()` vêm do `TelemetriaService`, para que as mensagens em português sejam as mesmas no envelope e nos itens. (O idioma padrão do projeto é inglês.)
- Quando a validação falha, o Laravel lança uma `ValidationException`. Ela não vira a resposta padrão do Laravel: o `ErroApi` a converte para o formato do contrato (422 `validacao_falhou`).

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
- `ErroApi::naoAutenticado()` é o atalho do 401, usado em todos os pontos que o produzem, para a resposta ser sempre idêntica.
- `ErroApi::deExcecao()` converte **qualquer exceção** em resposta: validação (422), autenticação (401), exceções HTTP da tabela do contrato (404, 405, 413, 415, 429, 503) e, para todo o resto, 500 `erro_interno`. Esse 500 **nunca** expõe stack trace nem mensagem interna, nem com `APP_DEBUG=true`. O detalhe continua indo para o log.
- Cabeçalhos como `Allow` (405) e `Retry-After` (429) são preservados.

A conexão com o Laravel é feita em `withExceptions` no `bootstrap/app.php`: toda exceção de uma rota `api/*` passa pelo `ErroApi`.

---

### `app/Services/`

**O que é.** O Laravel não tem essa pasta por padrão. É uma convenção da comunidade para guardar **regra de negócio** que não cabe num Controller. O controller só recebe e delega; quem decide o que fazer com os dados é o Service.

**Por que usamos.** Regra de negócio dentro do controller só é testável fazendo requisição HTTP. Num Service dá para testar a lógica direto, sem subir rota nem autenticar: é o que `tests/Feature/TelemetriaServiceTest.php` faz, passando um dispositivo e uma instalação diretamente.

**O que nós colocamos.** Um arquivo.

#### `TelemetriaService.php`

Concentra tudo o que acontece quando uma leitura chega. Não depende de HTTP: recebe o envelope já validado e devolve o resultado por item. O método público é `processar()`, e o trabalho se divide em duas fases:

**Fase 1: fora de transação, para cada item**

1. **Valida o item** (`REGRAS_ITEM`): tipos estritos (a string `"412"` ou `41.5` num inteiro são recusados), faixas, e todos os limites dos tipos `INTEGER`/`SMALLINT` do banco. Assim, nenhum valor aceito pode causar erro no `INSERT`; os `CHECK` do banco são a última linha de defesa, não a primeira.
2. **Resolve o tempo** (contrato §7): "modo A" (`medido_em` absoluto, só com sufixo `Z`) ou "modo B" (`uptime_ms`: o dispositivo sem relógio informa há quanto tempo mediu, e o backend calcula `medido_em = recebido_em − (uptime_envio_ms − uptime_ms)`). Exatamente um dos dois.
3. **Confere a plausibilidade** (`CLAUDE.md` §11.6): o limite depende do **tipo do dispositivo no banco**, nunca do payload. `real`: até 30 dias antes de `recebido_em`. `simulado`: a partir de 2025-01-01. Nos dois: no máximo 5 minutos no futuro. Limites inclusivos. Isso barra, por exemplo, um ESP32 com o relógio desregulado que manda datas absurdas.
4. **Calcula os derivados** chamando `Lixeira::ocupacaoPara()` e `Instalacao::pesoKgPara()`. `ocupacao_pct` e `peso_kg` que vierem no payload são ignorados.
5. **Descarta duplicatas dentro do próprio lote**: se a mesma chave aparece duas vezes, a primeira válida (na ordem de envio) vence.

**Fase 2: uma transação curta**

1. `SELECT … FOR UPDATE` na linha do dispositivo. Isso **serializa** requisições do mesmo dispositivo: se duas chegam juntas com as mesmas leituras, a segunda espera a primeira terminar e as vê como `duplicada`.
2. Lê o maior `medido_em` já conhecido do dispositivo (**todas** as instalações dele, não só a ativa).
3. **Um único** `INSERT … ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING RETURNING` para o lote todo. O `RETURNING` devolve só as linhas realmente inseridas: é assim que se sabe `aceita` ou `duplicada`.
4. Atualiza `dispositivos.rssi` **somente** se a leitura aceita é estritamente mais recente que a mais recente já conhecida (`CLAUDE.md` §10.3). Sem essa regra, um lote retroativo (store-and-forward após uma queda longa de Wi-Fi) sobrescreveria o sinal atual com um valor antigo. Também atualiza `firmware`, se enviado e diferente.

**Por que a fase 1 fica fora da transação:** o lock da fase 2 bloqueia até o `UPDATE ultimo_contato_em` de uma requisição concorrente do middleware. Quanto menos tempo durar a transação, menos essa espera pesa.

**O fallback item a item.** Se o banco recusar o lote por causa dos **dados** (erro SQLSTATE de classe 22 ou 23, por exemplo um `CHECK`), isso é um bug nosso: a validação deveria ter barrado. Devolver 500 faria o ESP32 reenviar o mesmo lote para sempre e a fila nunca esvaziaria. O Service então registra um log `error` com as linhas e tenta item a item (cada um em um *savepoint*, para que a falha de um não aborte a transação inteira do PostgreSQL). O item problemático volta `rejeitada` com `erro_persistencia`; os demais são gravados. Erros que não vêm dos dados (conexão, *deadlock*) seguem como 500.

**Tempos como texto.** Os instantes vão ao banco como texto ISO com `Z` e microssegundos (`2026-10-30T18:38:49.199644Z`), nunca como objeto Carbon. Um Carbon vira `Y-m-d H:i:s`, sem fuso e sem frações de segundo, o que reabriria o bug da Etapa 13 (ver [`config/`](#config)) e faria duas leituras do mesmo segundo parecerem iguais.

---

### `app/Providers/`

**O que é.** Um *Service Provider* é o lugar onde a aplicação **se configura ao iniciar**: registra serviços, define limites, ajusta comportamentos globais. Todo o "arranque" do Laravel passa por providers. A lista dos ativos está em `bootstrap/providers.php`.

**O que nós colocamos.** Só o `AppServiceProvider.php`, que faz duas coisas no método `boot()`:

1. **`Schema::defaultTimePrecision(null)`**: sem isso, `timestampTz()` nas migrations geraria `timestamp(0) with time zone` (sem fração de segundo) em vez do `TIMESTAMPTZ` dos scripts SQL. **Não remover.** Se for removido, a validação de schema (ver [`backend/scripts/validacao/`](#backendscriptsvalidacao)) falha.
2. **O limitador `dispositivo`**: `RateLimiter::for('dispositivo', ...)`: 10 requisições por minuto, com a chave sendo o `id` do dispositivo. O nome `throttle:dispositivo` nas rotas aponta para cá. Ele lê o dispositivo de `$request->attributes`, onde o middleware `dispositivo` o deixou: de novo, por isso a ordem importa.

---

### `bootstrap/app.php`

**O que é.** O arquivo onde o Laravel é montado: quais arquivos de rotas existem, quais middlewares existem, e o que fazer com exceções. Antigamente isso ficava espalhado em vários arquivos; nas versões recentes concentra-se aqui.

**O que registramos lá:**

| Bloco | O que faz |
|---|---|
| `withRouting` | liga `routes/web.php`, `routes/api.php`, `routes/console.php` e a rota `/up` (health check padrão do Laravel, diferente do nosso `/api/v1/health`). O prefixo `api` das rotas de API vem daqui. |
| `withMiddleware` → `alias` | cria os apelidos `dispositivo` (`AutenticarDispositivo`) e `corpo.json` (`ExigirCorpoJson`) para as rotas. |
| `withMiddleware` → `prependToPriorityList` | garante que `AutenticarDispositivo` rode **antes** do `ThrottleRequests` (ver [`app/Http/Middleware/`](#a-ordem-dos-middlewares-importa-e-tem-uma-armadilha)). |
| `withExceptions` → `shouldRenderJsonWhen` | exceções em `api/*` (ou com `Accept: application/json`) são renderizadas como JSON. |
| `withExceptions` → `render` | toda exceção em `api/*` passa pelo `ErroApi::deExcecao()`. A decisão é pelo **caminho**, então vale até sem `Accept: application/json`, e até para 404 e 405, que acontecem antes de qualquer middleware. |

---

### `routes/`

**O que é.** Os arquivos que dizem "esta URL chama este controller".

| Arquivo | Para quê, em geral | No RenVia |
|---|---|---|
| `web.php` | Páginas web com navegador: sessão, cookie, proteção CSRF. | Só a rota padrão do scaffold (`/`). **Não usamos:** o frontend é um projeto React separado. |
| `api.php` | APIs consumidas por programas: sem sessão, sem cookie, normalmente com token. Todas as rotas ganham o prefixo `/api`. | **É onde está toda a API.** |
| `console.php` | Comandos de terminal (`php artisan algum:comando`) escritos como funções. | Só o exemplo `inspire` do scaffold. Sem uso. |

**Por que criamos o `api.php` manualmente.** Em um projeto Laravel recente o `api.php` **não existe** até você rodar `php artisan install:api`. Esse comando também instalaria o **Sanctum** (biblioteca de autenticação por token para *usuários*) e criaria a migration `personal_access_tokens`, sem nenhum consumidor. A equipe decidiu não instalar o Sanctum agora: a autenticação do dispositivo (contrato §2) é própria e não depende dele. O Sanctum volta a ser pauta na etapa de autenticação de usuário (`CLAUDE.md` §9).

O `routes/api.php` atual:

```php
Route::prefix('v1')->group(function () {
    Route::get('/health', HealthController::class);

    Route::middleware(['dispositivo', 'throttle:dispositivo'])->group(function () {
        Route::get('/dispositivo', DispositivoController::class);
        Route::post('/telemetria', TelemetriaController::class)->middleware('corpo.json');
    });
});
```

O prefixo `api` vem de `bootstrap/app.php`; a versão `v1` fica aqui. Repare em quem passa por quê: o `/health` é público; as duas outras exigem token e têm throttle; só o `POST` exige corpo JSON.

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
- O *broker* de redefinição de senha (`passwords.users`) ainda aponta para a tabela `password_reset_tokens`, **que não existe** (a migration padrão foi removida). Está inerte, e há uma pendência registrada no `CLAUDE.md` §9 para decidir o que fazer com ele.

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
| `Feature/PreparaTelemetria.php` | **Não é teste:** é um *trait* (bloco de código reaproveitável) que monta o cenário comum (organização, lixeira, dispositivo, instalação) e **congela o relógio** com `travelTo`, para os limites de plausibilidade serem testados com exatidão. |
| `Feature/Api/VerificaErroApi.php` | Também um trait: a asserção `assertErroApi()`, que confere o formato de erro no JSON **bruto** (o `assertJson` do Laravel aceitaria `"detalhes": []` no lugar de `{}`). |
| `Feature/ExampleTest.php`, `Unit/ExampleTest.php` | Sobras do scaffold do Laravel. |

> **Um detalhe sobre os testes de datas:** os testes de telemetria conferem instantes contra um **literal ISO com `Z`** interpretado pelo próprio PostgreSQL, e não contra a serialização do Laravel. Se escrita e leitura estiverem deslocadas igualmente, elas "se encontram" e um teste ingênuo passa mesmo com o bug. Comparar com uma referência independente é o que pega o erro.

**Lacuna conhecida:** não há teste automatizado de concorrência real (o PHPUnit usa uma conexão só). O `CLAUDE.md` registra um script manual pendente para verificar o lock com duas requisições em paralelo.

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
