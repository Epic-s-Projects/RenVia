# RenVia — Contexto global do projeto

Este arquivo é o contexto persistente para agentes de código do projeto RenVia. Não existe outro arquivo de contexto no repositório.

## 1. Objetivo

RenVia é uma plataforma IoT para telemetria e gestão inteligente de pontos de descarte de resíduos. Projeto acadêmico do 4º semestre de Sistemas de Informação da FHO, ligado à ODS 9.

## 2. Arquitetura

Sensores → ESP32 → Wi-Fi → HTTP/JSON → Laravel REST API → PostgreSQL → React → Dashboard

**Escopo do MVP:** HC-SR04 → ESP32 → Wi-Fi → Laravel → PostgreSQL → React → Dashboard.
Marco: alterar fisicamente o conteúdo da lixeira e ver a mudança no dashboard.

## 3. Estrutura do repositório

```
RenVia/
├── backend/     → API Laravel
├── database/    → scripts SQL do projeto (FONTE DE VERDADE da modelagem)
├── docs/        → documentação acadêmica
├── firmware/    → código do ESP32
├── frontend/    → React + Vite + TypeScript (Etapa 21, §16)
└── CLAUDE.md
```

**ATENÇÃO:** existem duas pastas `database` com finalidades diferentes.
- `RenVia/database/` = scripts SQL oficiais.
- `RenVia/backend/database/` = pasta padrão do Laravel (migrations, seeders, factories).

Nunca confundir nem unir as duas. O repositório Git é único, na raiz; não criar `.git` dentro de `backend/`.

## 4. Stack verificada

> **Ambiente de referência, não requisito de instalação.** Os caminhos e nomes desta seção e da 6.0 (como `C:\php84`, o serviço `postgresql-x64-18` e demais caminhos) descrevem a máquina de desenvolvimento onde a stack foi verificada. Cada integrante pode instalar as ferramentas em outros locais, desde que use versões compatíveis e as extensões listadas abaixo.

- PHP 8.4.26, instalação oficial em `C:\php84` (NTS x64)
- Composer 2.10.3, rodando sobre esse PHP
- PostgreSQL 18.6, serviço `postgresql-x64-18`
- Laravel Framework 13.34.0
- Node 24.15.0 / npm 11.12.1
- Testes: PHPUnit (padrão). **NÃO usar Pest.**

Resolvido nas Etapas 3 e 4. O PHP do Herd-lite era um build estático sem suporte a PostgreSQL (sem pasta ext/, sem DLLs, extensões compiladas no binário) e foi substituído pelo PHP oficial do windows.php.net. Não voltar ao Herd-lite neste ambiente.

Extensões habilitadas no php.ini, com motivo:
mbstring, openssl, fileinfo (requisitos do Laravel);
curl, zip (Composer e HTTP client);
pgsql, pdo_pgsql (PostgreSQL).

pdo_sqlite não está habilitado no ambiente atual. Independentemente das extensões disponíveis na máquina, o RenVia decidiu utilizar PostgreSQL também nos testes. O isolamento é garantido pela configuração explícita do phpunit.xml para renvia_test, não pela ausência do driver SQLite.

## 5. Princípios de trabalho

FUNCIONAMENTO REAL > COMPLEXIDADE DESNECESSÁRIA
DADOS REAIS > DADOS INVENTADOS
ARQUITETURA ORGANIZADA > CÓDIGO IMPROVISADO
ESCOPO EXECUTÁVEL > EXCESSO DE FUNCIONALIDADES

Trabalhamos **UMA ETAPA POR VEZ**. Em cada tarefa:
1. analisar antes de modificar;
2. explicar resumidamente o que pretende fazer;
3. implementar somente o escopo pedido;
4. não antecipar etapas futuras;
5. não instalar bibliotecas desnecessárias;
6. não inventar requisitos;
7. verificar o resultado;
8. informar arquivos criados/modificados e problemas encontrados;
9. parar ao concluir.

Se encontrar uma decisão arquitetural não definida, perguntar antes de implementar. Distinguir "há um problema técnico nesta decisão" de "eu normalmente faria de outra maneira": o segundo caso não justifica alterar uma decisão existente.

A equipe está aprendendo Laravel: prefira soluções simples e explicadas a abstrações elegantes.

## 6. Banco de dados

- PostgreSQL é o SGBD oficial. Não manter compatibilidade com MySQL ou SQLite.
- Bancos: `renvia` (desenvolvimento) e `renvia_test` (testes).
- Os testes rodam em PostgreSQL, **não em SQLite**, isolados do banco de desenvolvimento.

### 6.0 Configuração atual do ambiente

- Bancos: `renvia` (dev) e `renvia_test` (testes), ambos criados.
- Conexão: pgsql, 127.0.0.1:5432, usuário `postgres`.
- O fuso é fixo em UTC em `config/app.php`. Esta versão do Laravel não lê `APP_TIMEZONE` do .env. A conexão pgsql também é fixada em UTC (ver 6.6).
- Isolamento dos testes: `phpunit.xml` define `DB_CONNECTION=pgsql` e `DB_DATABASE=renvia_test` com `force="true"`, impedindo que os testes toquem no banco de desenvolvimento. Credenciais continuam vindo do .env, nunca do phpunit.xml (que é versionado).
- Drivers: `SESSION_DRIVER=file`, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`. Desde a Etapa 18 a sessão é USADA (login do React por cookie, §9): fica em `storage/framework/sessions/`, sem tabela. O fallback de `config/session.php` é `file` (o padrão do Laravel, `database`, exigiria a tabela `sessions`). Nos testes, `SESSION_DRIVER=array` (`phpunit.xml`).
- As migrations padrão do Laravel (users, cache, jobs) foram removidas. O banco `renvia` deve conter apenas as 9 tabelas do RenVia e a tabela de controle `migrations`.
- Nota de evolução: no ambiente local acadêmico atual, conectar como `postgres` é aceitável. Antes de um deploy real, aplicar o princípio de menor privilégio com um usuário dedicado de aplicação passa a ser uma preocupação relevante.

### 6.1 Os scripts SQL são a fonte de verdade

`RenVia/database/` contém 9 scripts PostgreSQL revisados: `01_organizacoes.sql` até `09_coletas.sql`.

As migrations são traduções **fiéis** desses scripts (ver 6.5). Qualquer mudança de schema começa no script SQL e só depois é refletida na migration. Não redesenhar o banco com base neste arquivo ou em memória.

Preservar: PKs, FKs, UNIQUEs, CHECKs, índices, índices parciais, NULL/NOT NULL, `ON DELETE RESTRICT`, idempotência das leituras.

Usar `DB::statement()` quando o Schema Builder não representar algo. Nunca simplificar silenciosamente uma constraint.

Não assumir a existência de triggers, funções ou constraints com base em versões anteriores da modelagem. Em caso de dúvida, consultar os scripts atuais em `RenVia/database/`.

### 6.2 Entidades (9 tabelas)

`organizacoes`, `usuarios`, `lixeiras`, `dispositivos`, `instalacoes`, `leituras`, `alertas`, `eventos`, `coletas`.

A tabela `leituras_hora` foi descartada e não deve ser criada.

**Views (requisito acadêmico):** `database/10_views.sql` cria `vw_lixeiras_monitoradas`, `vw_alertas_abertos` e `vw_resumo_coletas` (só leitura, `CREATE OR REPLACE`, reaplicável; guia em `docs/views-postgresql.md`). Não são tabelas, não entram em `SCRIPTS_SQL` do `validar_schema.sh`, não têm migration e o Laravel não as usa. Aplicação manual no `renvia` com autorização.

### 6.3 Timestamps de auditoria

Não há triggers para `updated_at`.
- `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- Após a criação, o Laravel/Eloquent mantém `updated_at`.
- Atualização manual via SQL deve atualizar `updated_at` explicitamente quando necessário.
- Não existe `fn_atualiza_updated_at` nem trigger equivalente.

`leituras` e `eventos` NÃO possuem `created_at`/`updated_at` (registros imutáveis). Nos models correspondentes: `public $timestamps = false;`.

### 6.4 CNPJ

`organizacoes.cnpj CHAR(18) NOT NULL UNIQUE`, armazenado **formatado** (`00.000.000/0000-00`).
- CHECK no PostgreSQL valida apenas o formato (regex).
- O Laravel valida SÓ o formato (14 dígitos na máscara) e a unicidade; **não confere dígitos verificadores** (regra `App\Rules\Cnpj`, a mesma no POST e no PATCH de organizações).
- **Decisão de escopo (acadêmica, deliberada):** para fins acadêmicos e de demonstração, o RenVia valida o formato e a unicidade do CNPJ, mas não exige dígitos verificadores matematicamente válidos. Aceita CNPJ fictício, como `11.111.111/1111-11`. Não é um erro do validador, e um CNPJ aceito não foi validado perante a Receita Federal. Antes de uso real, reintroduzir a conferência dos dígitos (`git log -- backend/app/Rules/Cnpj.php` traz a versão anterior).
- O frontend (`features/organizacoes/cnpj.ts`) aplica a máscara ao digitar e valida só o formato, como o backend. API: o CNPJ continua chegando e sendo gravado FORMATADO; sem máscara = 422.
- **Telefone** (`organizacoes.telefone`, `VARCHAR(30)`): o contrato o trata como texto livre. A máscara de celular `(XX) XXXXX-XXXX` e a exigência dos 11 dígitos vivem só no frontend (`lib/telefone.ts`, `components/formulario/InputTelefone.tsx`), que envia o valor já formatado. O Laravel NÃO impõe formato de telefone (seed e cadastros antigos usam outros, inclusive fixo de 10 dígitos). Na edição, um telefone que a pessoa não alterou não é revalidado.
- NÃO converter para VARCHAR(14) nem armazenar sem máscara.

### 6.5 Migrations implementadas

As 9 tabelas já existem como migrations em `backend/database/migrations/`, de `2026_10_05_000001_create_organizacoes_table.php` a `2026_10_05_000009_create_coletas_table.php`. O prefixo comum faz a ordem alfabética seguir a ordem das dependências (FKs). O schema gerado foi validado como idêntico ao dos scripts SQL, e `migrate:rollback` desfaz tudo sem erro.

**Etapa 24:** `2026_11_10_000001_add_senha_definida_em_to_usuarios_table.php` acrescenta `usuarios.senha_definida_em TIMESTAMPTZ NULL` (no script `02_usuarios.sql`, depois de `updated_at`, porque a validação compara a posição e o `ADD COLUMN` põe a coluna no fim). Migration NOVA, não edição da 000002: o banco `renvia` recebe a coluna com `php artisan migrate` comum, sem `fresh`. Backfill `senha_definida_em = created_at` nas contas existentes (convenção de compatibilidade, não o instante real em que a senha foi escolhida), sem tocar `updated_at`. Verificado sobre registros preexistentes por `scripts/validacao/verificar_backfill_senha.php` (só `renvia_test`). **Já aplicada no banco `renvia`** (conferido em 12/11/2026: a coluna existe, `migrations` tem 10 linhas e a última é esta). Quem restaurar uma cópia ou um backup anterior à Etapa 24 deve rodar `php artisan migrate`, sem `fresh`.

**Validação de schema** (`backend/scripts/validacao/`):
- `validar_schema.sh` (Git Bash) recria `renvia_ref` a partir dos scripts listados em `SCRIPTS_SQL`, migra `renvia_test` e compara colunas, constraints e índices. A única diferença aceita é a tabela `migrations`.
- `migrar_teste.php` é a trava: só roda `migrate:fresh` se o banco conectado for `renvia_test`.
- `extrair_schema.sql` gera a extração determinística usada no diff.
- Toda alteração de schema (script SQL ou migration) deve terminar com essa validação passando.

**Convenções de tradução** (cada uma resolve uma diferença real detectada pela validação):
- `Schema::defaultTimePrecision(null)` no `AppServiceProvider`: sem isso, `timestampTz()` gera `timestamp(0) with time zone` em vez de `TIMESTAMPTZ`. Não remover.
- PK: `$table->id()` seguido de `ALTER TABLE ... RENAME CONSTRAINT <tabela>_pkey TO pk_<tabela>`.
- Nomes de constraints e índices idênticos aos dos scripts.
- FKs: `foreign('col', 'fk_...')->references('id')->on('t')->restrictOnDelete()`. Nunca `foreignId()->constrained()`.
- Timestamps: `timestampTz('created_at')->default(DB::raw('now()'))`. Nunca `timestamps()`, `timestampsTz()` nem `useCurrent()`.
- Defaults: **todo default numérico usa `->default(DB::raw('N'))`**, porque o Laravel põe aspas no valor e o PostgreSQL guardaria, por exemplo, `'70'::smallint` em vez de `70`. Strings usam `->default('')`, booleanos `->default(true)`, jsonb `->default('{}')` e `now()` usa `DB::raw('now()')`.
- `DB::statement()` com nowdoc (`<<<'SQL'`) para CHECKs, índices parciais e índices parciais com DESC. Índices com DESC não parciais usam `rawIndex()`.
- `down()`: apenas `Schema::dropIfExists('<tabela>')`.

### 6.6 Fuso horário da conexão (Etapa 13)

- **Bug:** o Laravel envia datas ao banco como `Y-m-d H:i:s`, **sem fuso** (gravações do Eloquent e bindings de `WHERE`). A sessão do PostgreSQL lia esse valor UTC como hora local, e o instante gravado ficava deslocado (3 h no futuro em `America/Sao_Paulo`). Leituras não eram afetadas; escrita e comparações, sim.
- **Origem:** o `postgresql.conf` local, no qual o `initdb` do instalador copiou o fuso do Windows. Cada integrante tem o fuso da própria máquina, então o bug muda de tamanho conforme o ambiente e some numa máquina em UTC. Por isso a correção é **versionada no projeto**, não configuração de servidor (`ALTER DATABASE` ou `postgresql.conf` precisariam ser repetidos em cada máquina).
- **Correção:** `'timezone' => 'UTC'` **fixo, sem `env()`**, na conexão `pgsql` de `config/database.php`. O conector executa `set time zone 'UTC'` a cada nova conexão.
- **Teste de regressão:** `tests/Feature/FusoHorarioTest.php` verifica a sessão em UTC, Eloquent contra `clock_timestamp()`, bindings `Carbon` e o round-trip de gravar e buscar por `>=`/`<=` (conferido contra um literal ISO com `Z`, porque escrita e `WHERE` deslocados igualmente se encontram entre si).
- **O fuso da conexão NÃO deve ser alterado sem nova decisão.**
- **Pendência fora de escopo:** `Y-m-d H:i:s` também descarta frações de segundo, embora as colunas as aceitem (`defaultTimePrecision(null)`, Etapa 7). Pode importar quando duas leituras caírem no mesmo segundo. **Resolvido só para `leituras` (Etapa 14):** o `TelemetriaService` grava `medido_em` e `recebido_em` como texto ISO com `Z` e microssegundos (`Y-m-d\TH:i:s.u\Z`), nunca como binding Carbon, e o PostgreSQL interpreta o offset da própria string. As demais tabelas continuam truncando no segundo.

## 7. Multi-tenancy

- `organizacoes` é a raiz do isolamento.
- `organizacao_id` existe fisicamente apenas em `usuarios`, `lixeiras` e `dispositivos`.
- As demais tabelas chegam à organização pelos relacionamentos.
- Para `admin` e `operador`, a organização é derivada do usuário autenticado, **NUNCA enviada pelo frontend**.
- O isolamento deve ser centralizado (scope/service), não repetido em cada controller.
- Não usar bibliotecas externas de multi-tenancy.

**Implementação (Etapa 18):**
- **Scope LOCAL explícito, NÃO Global Scope.** Trait `App\Models\Concerns\IsoladoPorOrganizacao` (`scopeVisivelPara(Usuario)`) em `Usuario`, `Lixeira` e `Dispositivo`. Uso: `Lixeira::visivelPara($request->user())->findOrFail($id)`. Por que não Global Scope: teria de ler `auth()` dentro do Model, atingiria a ingestão de telemetria (que roda sem usuário: `auth()->user()` é null ali, por design da Etapa 12) e não cobriria as consultas `DB::table()` do `TelemetriaService`/`AlertaService`.
- **A decisão do scope é sempre pelo PAPEL, nunca por `organizacao_id` ser nulo.** O Eloquent converte `where('organizacao_id', null)` em `organizacao_id IS NULL` (não em `= NULL`, como se afirmou desde a modelagem). Em `lixeiras` e `dispositivos` isso volta vazio, sem erro; em `usuarios` devolve EXATAMENTE os superadmins: uma tela de usuários do superadmin pareceria funcionar, com os dados errados. Superadmin → **nenhum registro** (`WHERE false`, Etapa 24; antes: sem filtro); admin/operador → filtro pela organização; não superadmin com organização nula (impossível pelo CHECK) → `LogicException`.
- **Superadmin institucional (Etapa 24).** Ele não lê nem escreve dado operacional e não administra usuários. Três camadas, cada uma suficiente: middleware de rota `papel.organizacional` (`ExigirPapelOrganizacional`: 403 `acesso_negado` em toda rota operacional e de usuários, antes de qualquer busca, nunca lista vazia) → scopes vazios (sem exceção) → Policies sem nenhum privilégio para ele. O scope de usuários NÃO é caminho para o superadmin ver contas internas: os administradores responsáveis vêm de `AdministracaoInicial`, com campos mínimos. `ArquiteturaRotasTest` exige `papel.organizacional` em toda rota de usuário fora da lista institucional (`organizacoes/*` e as três do primeiro acesso).
- **Outra organização = 404, idêntico a id inexistente** (`recurso_nao_encontrado`). Sem route-model binding implícito para modelos isolados: o controller recebe o id e usa o scope.
- **Policy como segunda camada** (`app/Policies/`): se um controller esquecer o scope, a Policy nega (403).
- **Barreiras contra esquecer o scope:** `tests/Feature/ArquiteturaRotasTest.php` falha se alguma rota de `/api/v1` não for de dispositivo, pública listada, ou protegida por `auth:sanctum` + `usuario.ativo`. **Todo endpoint de usuário novo precisa de um teste "recurso de outra organização por ID → 404".**
- **As tabelas indiretas (Etapa 19):** `Instalacao` e `Alerta` (trait `IsoladoPorLixeira`) e `Leitura` (scope próprio, via instalação) têm `visivelPara`, que **delega** a `Lixeira::visivelPara()`: a regra do papel continua em um lugar só. `DB::table()` e SQL cru (como `ConsultaLixeiras`) NÃO herdam scope: só recebem ids de uma consulta que já passou por `visivelPara()`, nunca ids do request. Prova em `tests/Feature/Auth/IsolamentoIndiretoTest.php` e nos testes de cada endpoint.
- **Regra obrigatória de aplicação:** o schema NÃO garante que `dispositivos.organizacao_id` seja igual a `lixeiras.organizacao_id` (um CHECK não consulta outras tabelas). Ao criar uma instalação, o backend DEVE validar que dispositivo e lixeira pertencem à mesma organização. Sem isso há vazamento entre organizações.

## 8. Papéis de usuário

- `superadmin`: **institucional** (Etapa 24), `organizacao_id IS NULL`. Cadastra, edita, ativa e desativa organizações e designa o administrador INICIAL de cada uma (só nome, e-mail e situação da conta dele ficam visíveis). NÃO vê nem opera lixeiras, dispositivos, instalações, leituras, alertas, eventos ou coletas; NÃO cria, edita, desativa nem redefine a senha de usuários (nem de admins); NÃO emite tokens; NÃO assume a identidade de ninguém.
- `admin`: pertence a uma organização, gerencia usuários dela.
- `operador`: pertence a uma organização, não cria usuários.

**Vários superadmins (verificado e travado por teste):** as organizações pertencem à PLATAFORMA, não à conta que as cadastrou. O schema aceita N superadmins (`chk_usuarios_papel_organizacao` só exige `organizacao_id IS NULL`; não há UNIQUE por papel) e `organizacoes` NÃO tem coluna de criador. Por isso todo superadmin ativo vê a MESMA lista (`Organizacao::query()` sem filtro, ordenada por nome, no `OrganizacaoController`) e tem as mesmas permissões institucionais (editar, ativar/desativar, designar e acompanhar o administrador inicial): a `OrganizacaoPolicy` decide só pelo PAPEL, nunca por quem cadastrou. Desativar ou trocar a conta que cadastrou não oculta nada. NÃO adicionar filtro por ator nem coluna de criador/proprietário nas organizações sem decisão explícita. Isto NÃO dá ao superadmin nenhum dado operacional ou de usuários (continua 403, §7). **Como nasce um superadmin:** só pelo `UsuarioSeeder` (um, com e-mail fixo e senha do `.env`) ou direto no banco/`tinker`; não existe rota nem comando para isso, e nem admin nem superadmin criam ou promovem superadmin pela API (Form Request: `papel ∈ {admin, operador}`). Prova: `tests/Feature/Admin/MultiplosSuperadminsTest.php` (dois superadmins, três organizações).

Regras:
- não há cadastro público;
- usuários não escolhem o próprio papel;
- admin não cria nem promove superadmin;
- uma organização não deve ficar sem pelo menos um admin ativo;
- o primeiro superadmin vem de Seeder.

**Onde cada regra é garantida (Etapa 18):**

| Regra | Onde |
|---|---|
| Usuário não escolhe o próprio papel | **Form Request**: `papel` e `organizacao_id` são `prohibited` (422 explícito) em todo corpo que mexe em usuário. Controllers só usam `validated()` + `forceFill` do campo permitido. `$fillable` NÃO é barreira (§14) |
| Admin não cria nem promove superadmin | **Form Request** (Etapa 20): `papel ∈ {admin, operador}` na criação e no PATCH; **nenhum** superadmin é criado pela API (nem pelo superadmin). Admin não enxerga superadmin (scope → 404) |
| Operador não cria usuários | **`CadastroRequest::authorize()`** (403 antes de validar) + **Policy** (`UsuarioPolicy`) → 403 em toda rota de usuário |
| Organização com ≥ 1 admin ativo | **Service** `GestaoDeUsuarios` (Etapa 20): `SELECT … FOR UPDATE` nos admins ativos da organização antes de rebaixar/desativar → 409 `ultimo_admin`. Ninguém muda o próprio papel nem se desativa (Policy `administrar`). Sem o superadmin (Etapa 24), em sequência o alvo nunca é o último; a regra segura a CORRIDA entre dois admins (testada chamando o Service na ordem do lock). Sem teste de concorrência real (uma conexão no PHPUnit) |
| Superadmin só designa o admin INICIAL | **Service** `AdministracaoInicial` (Etapa 24), com `FOR UPDATE` na organização: designar só se não existe NENHUMA linha `papel = admin` na organização (uma conta pendente já conta; NÃO é "nenhum admin ativo"); reemitir a senha e corrigir o e-mail só enquanto nenhum admin tem `senha_definida_em` (depois: 409 `administracao_ativada`, de vez). Organização ativa exigida |
| Quem cadastra não escolhe a senha | **Form Request** (Etapa 24): `password`/`password_confirmation` são `prohibited` na criação, na redefinição administrativa e no administrador inicial; `GestaoDeUsuarios` gera a senha temporária (`SenhaTemporaria`, CSPRNG) |

Redefinição de senha (decisão 8, revista na Etapa 24): admin redefine admins e operadores da PRÓPRIA organização, gerando uma senha temporária (não escolhe a senha) e devolvendo o alvo ao primeiro acesso; superadmin e operador: ninguém; ninguém a própria por essa rota (usa `PUT /api/v1/auth/senha`, que exige a senha atual).

**Primeiro acesso (Etapa 24):** conta criada ou senha redefinida por outra pessoa → `usuarios.senha_definida_em = NULL`. Login funciona; `/auth/me` traz `precisa_trocar_senha: true`; o middleware `senha.definida` (`ExigirSenhaDefinida`) dá **403 `senha_pendente`** em toda rota de usuário exceto `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` e `/auth/logout`. **Etapa 27 — a temporária é digitada UMA vez, no login:** `PUT /auth/primeiro-acesso` (corpo SÓ `password` + `password_confirmation`) grava `senha_definida_em = agora` e libera na mesma sessão. Por que é seguro: a sessão só existe porque o login conferiu a temporária (`attemptWhen` + `session()->regenerate()`); o usuário vem EXCLUSIVAMENTE da sessão (`$request->user()`, nunca do corpo: `id`, e-mail etc. são ignorados, `senha_atual`/`papel`/`organizacao_id`/`senha_definida_em` são `prohibited`); a rota fica sob `auth:sanctum` + `usuario.ativo` + CSRF (sem sessão 401, sem `X-XSRF-TOKEN` 419); só atende conta AINDA pendente, conferido de novo no banco com `SELECT … FOR UPDATE` (`GestaoDeUsuarios::concluirPrimeiroAcesso`, duas abas não concluem as duas), e depois responde **409 `primeiro_acesso_concluido`** ANTES de validar o corpo (nunca é segunda via de troca de senha); a nova não pode ser a temporária (422 em `password`); as outras sessões da conta caem. Quem sai sem concluir volta ao login com a MESMA temporária (nada foi gasto). `PUT /auth/senha` (exige `senha_atual`) continua sendo a troca voluntária e, por compatibilidade, ainda conclui o primeiro acesso com a temporária como `senha_atual`; troca voluntária posterior nunca reativa a exigência. Ordem: `auth:sanctum` → `usuario.ativo` → `senha.definida` → `papel.organizacional`. Senha temporária: só o hash no banco; texto claro só na resposta que a gerou (`Cache-Control: no-store`). **Limitação aceita:** quem cadastra conhece a temporária até a primeira troca (evolução futura: convite por canal verificado). **Recuperação excepcional** (nenhum admin consegue entrar): `php artisan renvia:recuperar-acesso-admin` (contrato-administracao §8.2), só sobre admin existente, com motivo, confirmação, `--reativar` explícito, log sem a senha; não há API para isso. Usuário inativo (qualquer papel), ou admin/operador de organização inativa, não faz login e perde a sessão na próxima requisição.

## 9. Autenticação: dois fluxos separados

- **Usuários** (React → Laravel): papéis superadmin/admin/operador. Sanctum em modo SPA (Etapa 18, abaixo).
- **Dispositivos** (ESP32/simulador → Laravel): token próprio. O banco guarda apenas `token_hash`, nunca o token em claro.
- NÃO tratar o ESP32 como usuário para reaproveitar a autenticação.

`routes/api.php` existe desde a Etapa 12, **criado manualmente** e registrado no `bootstrap/app.php` (prefixo `api`; a versão `v1` fica no próprio arquivo).

### 9.1 Usuários: Sanctum em modo SPA (Etapa 18)

**Sanctum em modo SPA (sessão por cookie), não por token.** A documentação do Laravel desaconselha tokens de API para a SPA de primeira parte. A API de USUÁRIO passa a ser **stateful**: sessão em arquivo (§6.0), cookie `renvia-session` `HttpOnly` + `SameSite=Lax`, proteção CSRF via `/sanctum/csrf-cookie`. Isso reverte, para usuários, a premissa de API puramente stateless; ela continua valendo **só para dispositivos**. Contrato: `docs/api/contrato-usuarios.md`.

- **Instalação sem a décima tabela:** `composer require laravel/sanctum:^4.3` e `php artisan vendor:publish --tag=sanctum-config`. **Nunca** `php artisan install:api` (publica a migration e oferece rodar `migrate` com padrão "sim") nem `vendor:publish` sem `--tag`. O Sanctum 4 não carrega a migration sozinho. Não existe `personal_access_tokens`; `ArquiteturaRotasTest` confere. O `Usuario` NÃO usa `HasApiTokens`.
- **Composer no Windows:** `composer require "pacote:^X"` pelo `composer.bat` perde o `^` (caractere de escape do cmd.exe) e pede a versão exata. Use `php <caminho>\composer.phar require "pacote:^X"`.
- **Busca de token Bearer do Sanctum DESLIGADA** (`Sanctum::getAccessTokenFromRequestUsing(fn () => null)`, `AppServiceProvider`). Sem isso, o token do ESP32 (`Bearer 1.xxx`) numa rota de usuário faria o Sanctum consultar `personal_access_tokens` (inexistente) → 500.
- **O stateful do Sanctum (`EnsureFrontendRequestsAreStateful`) fica SÓ no grupo de rotas de usuário** em `routes/api.php`. NUNCA `$middleware->statefulApi()`, que o poria em todo o grupo `api`, inclusive `/telemetria` (um dispositivo com `Origin` de domínio stateful levaria 419).
- **`redirectGuestsTo(fn () => null)`** no `bootstrap/app.php`: o padrão do Laravel redireciona visitante para `route('login')`, que não existe; sem `Accept: application/json` isso viraria 500.
- **CORS** (`config/cors.php`): `allowed_origins = [FRONTEND_URL]`, `supports_credentials = true`. Com credenciais, `*` é proibido pelo navegador.
- **Rotas de usuário:** `auth:sanctum` + `usuario.ativo` (`GarantirAcessoAtivo`: usuário e organização ativos a cada requisição; encerra a sessão de quem foi desativado). Login com `throttle:login` (5/min por e-mail + IP).
- **"Lembrar-me" desligado:** `usuarios` não tem `remember_token`; `Usuario::$rememberTokenName = ''`.
- **Senha alterada encerra as outras sessões** do usuário (`AuthenticateSession` do Sanctum, que guarda o hash da senha na sessão; o `SessionGuard::login()` do Laravel 13 já o grava no login).
- **Broker de senha por e-mail: desligado** (`'passwords' => null` em `config/auth.php`; decisão (b): redefinição administrativa). Precisa ser `null`: apagar o bloco, ou usar `[]`, faz o Laravel 11+ mesclar o broker padrão do framework, apontando para `password_reset_tokens`.
- **Novos códigos de erro** (formato único §4.1, `ErroApi`): 401 `credenciais_invalidas` (resposta idêntica para senha errada, e-mail inexistente, usuário inativo e organização inativa), 403 `acesso_negado`, 404 `recurso_nao_encontrado`, 419 `csrf_invalido`. O 401 de usuário é `nao_autenticado` com mensagem própria; o do dispositivo não mudou.
- **Testes e CSRF:** o PHPUnit DESLIGA a verificação de CSRF (`runningUnitTests()`), e o guard guarda o usuário entre requisições do mesmo teste. Os testes usam `novaRequisicao()`/`outroNavegador()`/`usarCookieDeSessaoDe()` (`tests/Feature/PreparaDuasOrganizacoes.php`). **Corrigido na Etapa 24:** `getJson()`/`putJson()` do Laravel NÃO enviam cookies sem `withCredentials()`, e o `Store` da sessão é reaproveitado entre requisições do teste (o `StartSession` MESCLA o que lê ao que está em memória). Até a Etapa 23 o cookie de sessão nunca chegava ao servidor e os testes de "sessão real" passavam pela sessão herdada. Agora `usarCookieDeSessaoDe()` liga `withCredentials()` e `novaRequisicao()` esvazia o `Store`; nenhum teste antigo dependia do vazamento. CSRF e cookies são verificados por `backend/scripts/fumaca/fumaca_sanctum.sh` (servidor real forçado em `renvia_test` + `curl`, 17 verificações desde a Etapa 24, inclusive o primeiro acesso com CSRF real; apaga o que cria). **Rodar depois de mexer em sessão, CORS, CSRF, stateful domains ou no grupo de rotas de usuário.** O passo 11 (`/telemetria` com `Origin` stateful deve dar 401, não 419) protege contra o `statefulApi()` proibido acima.

**⚠ ARMADILHA localhost × 127.0.0.1 (custa uma tarde):** para o cookie `SameSite=Lax`, `localhost` e `127.0.0.1` são SITES DIFERENTES. O `php artisan serve` sobe em `127.0.0.1:8000`, e o Vite costuma abrir o React em `localhost:5173`. Se o React estiver num host e a API em outro, o navegador não grava ou não envia o cookie: o login falha parecendo bug de código. **React e API devem usar o MESMO nome de host** (`APP_URL`, `FRONTEND_URL`, `SANCTUM_STATEFUL_DOMAINS` e a URL que o React chama). Sintomas:
- login com `Origin` fora de `SANCTUM_STATEFUL_DOMAINS` (React aberto em `127.0.0.1:5173`) → **403 `acesso_negado`**, com mensagem que cita localhost × 127.0.0.1;
- página em `localhost` chamando a API em `127.0.0.1` → o cookie `XSRF-TOKEN` não é gravado → **419 `csrf_invalido`** no login, ou **401** no `/auth/me` logo depois de um login 200.

A porta 5173 é suposição (padrão do Vite), sem decisão registrada; usar um proxy do Vite (mesma origem, sem CORS) é decisão da etapa do frontend.

### 9.2 Dispositivos

- O middleware `App\Http\Middleware\AutenticarDispositivo` (alias `dispositivo`) implementa o contrato-telemetria §2: token `Bearer <id>.<segredo>`, busca por PK, `Hash::check`, 401/403/409, atualização de `ultimo_contato_em` e resolução da instalação ativa. Os controllers recebem `$request->attributes->get('dispositivo')` e `->get('instalacao')`, e não `$request->user()`.
- Todo erro em `api/*` usa o formato único do contrato-telemetria §4.1, por meio de `App\Http\Respostas\ErroApi`, registrado em `withExceptions` no `bootstrap/app.php`.
- **Ordem dos middlewares das rotas de dispositivo (Etapa 14):** `dispositivo` → `throttle:dispositivo` → `corpo.json` (só nos POST). O rate limiter `dispositivo` (10/min por `dispositivo_id`, um balde para todas as rotas do grupo) fica no `AppServiceProvider`. O `AutenticarDispositivo` está registrado na lista de prioridade **antes** do `ThrottleRequests` (`prependToPriorityList` no `bootstrap/app.php`): sem isso, o Laravel reordena o throttle para antes do `SubstituteBindings` do grupo `api`, ou seja, antes da autenticação. Não remover.
- `App\Http\Middleware\ExigirCorpoJson` (alias `corpo.json`) devolve 415 (media type diferente de `application/json`), 413 (corpo acima de 16384 bytes) e 400 (corpo vazio ou JSON inválido). É necessário porque o Laravel transforma JSON malformado em um array vazio, sem lançar exceção.
- **Pendência:** rate limit de 20/min por IP em falhas de autenticação (contrato-telemetria §4.3) não implementado (problema de NAT compartilhado); decidir junto com a mitigação de tempo do bcrypt (contrato-telemetria §2.2).

**Resolvido na Etapa 18:** o broker `passwords.users` (tabela inexistente `password_reset_tokens`) foi desligado; a opção escolhida foi (b), redefinição administrativa (§9.1).

## 10. Domínio: lixeira, dispositivo e instalação

Lixeira ≠ Dispositivo. A lixeira é o ativo físico permanente; o ESP32 é hardware trocável. `instalacoes` registra o vínculo ao longo do tempo e guarda a calibração de peso daquele par.

As leituras referenciam `instalacao_id`, não `lixeira_id` nem `dispositivo_id`.

Índices únicos parciais (instalação ativa = `encerrada_em IS NULL`):
- no máximo uma instalação ativa por lixeira;
- no máximo uma instalação ativa por dispositivo.

### 10.1 Dispositivos reais e simulados

`dispositivos.tipo` ∈ ('real', 'simulado'). O simulador manual do dashboard (§13, Etapa 30) entra pelo MESMO `TelemetriaService` do ESP32. Não criar API nem arquitetura paralela. O dashboard deve distinguir visualmente real de simulado.

**Simulador externo em Python (descontinuado e removido, Etapa 32).** Foi usado durante o desenvolvimento para gerar telemetria simulada e históricos de teste pela API HTTP de telemetria, e depois foi substituído operacionalmente pelo simulador manual do dashboard. O programa (`simulador/`, o comando `renvia:provisionar-simulados` e o gerador da carga de demonstração) foi removido do repositório; o código continua no histórico do Git. **Os dados que ele gerou permanecem no PostgreSQL** como leituras (e alertas e coletas derivados) de dispositivos `tipo = 'simulado'`, sem nenhuma reclassificação: NÃO são medições do ESP32 real. As únicas leituras reais do banco `renvia` são as da REN-001 (ESP32-001, firmware 0.2.0 enviando telemetria periódica desde a validação de 30/11/2026), e a análise que precisar isolar o dado físico usa `dispositivos.tipo = 'real'`.

### 10.2 Online/offline

NÃO armazenar como booleano. Derivar de `ultimo_contato_em` + intervalo esperado de envio + margem de tolerância.

**Decidido na Etapa 19:** offline quando `agora − ultimo_contato_em > ConsultaLixeiras::FATOR_OFFLINE × lixeiras.intervalo_envio_s`, com `FATOR_OFFLINE = 3` (45 min no padrão de 900 s). Com 2×, uma única transmissão perdida já marcaria offline, e o store-and-forward do contrato prevê isso. Sem `ultimo_contato_em`: `nunca_comunicou`. É uma **constante nomeada, a ajustar depois dos testes com o ESP32 real**; este parágrafo é a fonte do valor (o §10.2 nunca o havia fixado).

### 10.3 firmware e rssi

- `firmware` existe em `dispositivos`. NÃO existe em `leituras` e NÃO deve ser criado lá.
- O payload pode trazer `firmware`; ele atualiza `dispositivos.firmware`.
- `dispositivos.rssi` = snapshot atual. `leituras.rssi` = histórico. Não são redundantes.
- `dispositivos.rssi` é o RSSI da medição válida mais recente CONHECIDA do dispositivo, não o sinal neste instante.
- Só é atualizado quando a leitura aceita é mais recente que a mais recente já conhecida daquele dispositivo, comparando contra TODAS as instalações daquele `dispositivo_id` (não só a ativa). Senão o store-and-forward sobrescreveria com valor antigo.
- Leitura `duplicada` ou `rejeitada` nunca atualiza.
- `ultimo_contato_em` usa o relógio do servidor e atualiza em toda requisição autenticada de dispositivo ativo.
- Concorrência (Etapa 14): a gravação trava a linha do dispositivo com `SELECT … FOR UPDATE` numa transação curta (lock → maior `medido_em` conhecido → INSERT → `rssi`/`firmware` → commit). Desde a Etapa 17 trava também a linha da lixeira, logo depois da do dispositivo, e avalia os alertas antes do commit (§12.1). Toda a validação acontece ANTES de abrir a transação, para o lock durar o mínimo. Não há teste automatizado de concorrência real (o PHPUnit usa uma só conexão).
- `rssi` e `firmware` são gravados via `toBase()`, sem alterar `updated_at`, como `ultimo_contato_em`.
- Detalhe: `docs/api/contrato-telemetria.md` §5.5.

## 11. Telemetria e leituras

### 11.1 Dados brutos e derivados

Princípio: preservar dados brutos para auditoria, análise histórica e recálculo de derivados quando calibrações ou regras mudarem.

- **Brutos (nunca sobrescritos):** `distancia_mm`, `peso_raw`, `temperatura_c`, `rssi`.
- **Derivados armazenados em `leituras`:** `ocupacao_pct`; `peso_kg` quando o módulo de peso estiver disponível e calibrado.
- **Derivados / regras de negócio (fora da leitura):** estado operacional da lixeira e alertas.

Alertas pertencem à tabela `alertas`, com ciclo de vida próprio; não são campo materializado da leitura.

NÃO existe `leituras.status`. Não criar sem nova decisão explícita da equipe.

### 11.2 boot_count, sequencia e idempotência

O ESP32 mantém `boot_count` persistente na NVS, incrementado a cada inicialização. `sequencia` reinicia em 0 a cada boot.

Chave de idempotência: `UNIQUE (instalacao_id, boot_count, sequencia)`.

Em reenvio, comportamento obrigatório:

```sql
ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING
```

NÃO usar upsert que atualize `recebido_em`. O primeiro recebimento deve ser preservado.

**Implementação (Etapa 14), em `app/Services/TelemetriaService.php`:**
- Um único `insertOrIgnoreReturning()` por lote. O `RETURNING` devolve apenas as linhas realmente inseridas: o que voltou é `aceita`, o item válido que não voltou é `duplicada`. Esse comportamento tem teste próprio (`TelemetriaServiceTest`).
- Mesma chave duas vezes no lote: a primeira ocorrência válida, na ordem de envio, vence; as demais são `duplicada`.
- A validação em PHP cobre todas as constraints de `leituras`, inclusive os limites dos tipos `INTEGER`/`SMALLINT`. Os CHECKs do banco são a última linha de defesa.
- **Fallback:** se o banco recusar o lote por causa dos dados (SQLSTATE classe 22 ou 23), o Service registra log `error` com as linhas e tenta item a item (cada um num savepoint). O item recusado volta `rejeitada` com `erro.codigo = "erro_persistencia"` (problema do backend, não do dado). Outros erros (conexão, deadlock) continuam virando 500.

**`boot_count` tem dois significados, conforme `dispositivos.tipo`** (registro pendente desde a Etapa 16, fechado na 17):

| `tipo` | O que `boot_count` é | Como evolui |
|---|---|---|
| `real` | A contagem de inicializações do ESP32, persistida na NVS | +1 a cada boot; um aumento SIGNIFICA reinício físico |
| `simulado` | Um **namespace de idempotência**, não uma contagem de boot. O histórico gerado pelo simulador Python (removido, §10.1) recebeu `max(último + 1, segundos desde 2026-01-01)` por campanha, sem reutilizar valores; a simulação manual do dashboard usa o namespace reservado abaixo | No histórico do Python, saltos de milhares de unidades entre campanhas, por construção (na casa dos 26 a 27 milhões); o simulador manual não incrementa: fica fixo no valor reservado |

- **Consequência para alertas futuros:** o alerta `dispositivo_instavel` (ou equivalente), se for derivado de aumentos de `boot_count`, **NÃO pode** interpretar o aumento de um dispositivo `simulado` como reinicialização física: ele aumenta de propósito a cada campanha, sem reinício nenhum. Precisará excluir `tipo = 'simulado'` ou usar outro critério (a definir na etapa própria; não decidido). O mesmo vale para qualquer análise que compare ou conte `boot_count` entre dispositivos reais e simulados.
- **Namespace da SIMULAÇÃO MANUAL do dashboard (Etapa 30, CONVENÇÃO PROVISÓRIA):** `boot_count = 2.000.000.000` (`SimulacaoManual::BOOT_COUNT`), com `sequencia = MAX + 1` da instalação sob o lock do dispositivo. Não colide com o histórico do simulador Python já removido (~27 milhões em 16/11/2026, sem nenhuma leitura ≥ 2 bilhões) nem com ESP32 real. Distingue a origem sem mudar o schema: `boot_count >= 2e9` = web, e uma análise que precise excluí-las usa `boot_count < 2000000000`. Revisar se outra fonte passar a usar valores altos; se a análise passar a depender disso, a saída é uma coluna `origem`, começando pelo script SQL.
- **Limite do mecanismo de campanhas do histórico anterior:** ele reduziu o risco de colisão de chave a um nível desprezível, mas nunca foi garantia matemática. A garantia final é a idempotência do backend: se uma chave `(instalacao_id, boot_count, sequencia)` for reaproveitada para outro instante, a API responde `duplicada` e descarta a leitura nova sem erro (contrato-telemetria §8, regra 4). Com chaves novas para o mesmo período, o banco aceitaria o período duplicado em `(instalacao_id, medido_em)`, onde não há unicidade. Como o programa foi removido, isto é só uma ressalva sobre o histórico já gravado e sobre qualquer carga futura que não use o namespace reservado.

### 11.3 medido_em vs recebido_em

- `medido_em`: momento da medição pelo dispositivo.
- `recebido_em`: momento em que a API recebeu a telemetria.
- Ambos `TIMESTAMPTZ`.

A estratégia de obtenção/sincronização de `medido_em` no ESP32 será definida depois, na etapa de firmware/integração. NTP é possibilidade, não decisão. **Não inventar essa estratégia no backend.**

Conversões de fuso para apresentação ocorrem na camada de aplicação/interface; o armazenamento permanece consistente.

### 11.4 Cálculo dos derivados

O dispositivo envia só dados brutos. O backend calcula `ocupacao_pct` e `peso_kg` e grava na leitura. Se o payload trouxer qualquer um dos dois, o valor é ignorado. Detalhe e exemplos: `docs/api/contrato-telemetria.md` §9.

**`ocupacao_pct`** (fórmula aprovada pela equipe; sujeita a ajuste após calibração com o hardware real):

    ocupacao = (altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100

- Ordem das operações: **arredondar primeiro** para o inteiro mais próximo (meio-ponto sobe), **depois clampar** para [0, 100] (`chk_leituras_ocupacao`).
- `distancia_mm >= altura_util_mm` → 0. `distancia_mm <= zona_morta_mm` → 100.
- O clamp afeta somente `ocupacao_pct`. `distancia_mm` é gravada exatamente como veio.
- Não há divisão por zero: `chk_lixeiras_zona_morta` garante `zona_morta_mm < altura_util_mm`.

**`peso_kg`**:

    peso_kg = (peso_raw − peso_offset) / peso_escala

- `peso_kg = NULL` quando `peso_raw` está ausente, quando `peso_offset` ou `peso_escala` são nulos na instalação (módulo não instalado ou não calibrado), ou quando o resultado passa de 999,999 (limite de `NUMERIC(6,3)`).
- Resultado negativo (deriva do zero) → clamp para 0 (`chk_leituras_peso`).
- `peso_raw` é gravado em todos os casos.
- `chk_instalacoes_escala` proíbe apenas `peso_escala = 0`, mas valor negativo produziria peso negativo (clampado para 0). A aplicação deve validar que `peso_escala` é POSITIVA ao gravar a calibração.
- **Arredondamento (decidido na Etapa 14):** 3 casas, meio-ponto se afastando do zero (`round()` do PHP), feito na aplicação ANTES dos limites: calcular → arredondar → (> 999,999 → NULL; < 0 → 0). Assim os limites valem para o número gravado.

**Onde ficam as fórmulas:** `Lixeira::ocupacaoPara(int)` e `Instalacao::pesoKgPara(?int)`, funções puras testadas sem banco em `tests/Unit/CalculoLeituraTest.php`. `temperatura_c` é arredondada para 1 casa no Service.

**Decidido na Etapa 20:** a janela de deduplicação de coleta (§11.5) é a constante `ColetaService::JANELA_DEDUPLICACAO_S = 60` (como `FATOR_OFFLINE`), não `.env`/`config/`/tabela.

### 11.5 Deduplicação de coletas por RFID

`eventos` não tem chave de idempotência. Reenvio após resposta perdida duplica o evento, e para `rfid_lido` isso geraria duas coletas (`coletas.evento_id` UNIQUE não protege, porque cada evento duplicado tem `id` diferente).

- O evento duplicado continua sendo registrado normalmente.
- O backend NÃO cria segunda coleta para a mesma lixeira e a mesma tag (`tag_rfid_uid`) dentro de uma janela. Valor inicial: 60 segundos.
- A janela compara o `ocorrido_em` do evento novo com o `ocorrida_em` da coleta já gravada: tempo do mundo físico, não de chegada. Dois eventos do mesmo esvaziamento têm `ocorrido_em` próximos mesmo chegando com horas de diferença.
- É heurística CONFIGURÁVEL, não garantia de idempotência. Duas leituras legítimas dentro da janela viram uma, e duplicata fora da janela cria segunda coleta.
- Se o payload de `rfid_lido` não trouxer `uid`, o evento é registrado normalmente, mas NENHUMA coleta é criada (`coletas` exige `tag_rfid_uid` quando `origem = 'rfid'`).
- Concorrência: verificação e criação da coleta devem ser atômicas (transação com bloqueio). Tratar na etapa que implementar coletas.
- Se a heurística não bastar, a correção é mudança de schema, começando pelo script SQL (contrato-telemetria §6.5 e §15.3).

**Implementação (Etapa 41, backend):** `rfid_lido` com UID VÁLIDO tenta registrar a coleta, em `EventoService` (reutiliza `POST /eventos`, sem rota nova), e a coleta nasce de um núcleo COMPARTILHADO com a manual (`ColetaService::registrar()`, privado; `registrarManual` e `registrarPorRfid` só o chamam).
- **Evento e coleta na MESMA transação**, com a lixeira travada antes do INSERT do evento. Falha inesperada (500) desfaz os dois (nada de coleta sem evento nem o contrário); recusa de REGRA (`sem_leitura`, `sem_medicao_apos_coleta`, cartão desconhecido) NÃO desfaz o evento: ele é a trilha de que o cartão foi lido.
- **Condições para a coleta nascer, todas:** UID no formato exato (`CartaoRfid::normalizar`: hex sem separadores, 8/14/20 caracteres, maiúsculas; nunca "consertado"); dispositivo e lixeira da MESMA organização; UID cadastrado em usuário DESSA organização (o mesmo UID em outra organização é `cartao_desconhecido`); usuário `admin`/`operador`, ativo, organização ativa e `LixeiraPolicy::registrarColeta`; depois as regras do núcleo (janela de 60 s POR LIXEIRA, snapshot, duas coletas sem medição). `ocorrida_em` = `ocorrido_em` do evento.
- **Resposta aditiva** (só `rfid_lido`): `coleta.resultado` ∈ `registrada` | `duplicada` | `cartao_desconhecido` | `recusada` (+ `coleta.motivo`: `cartao_nao_autorizado`, `sem_leitura`, `sem_medicao_apos_coleta`, `inconsistencia_organizacao`) | `uid_invalido` | `sem_uid`. Status 201 sempre que o evento foi gravado (UID inválido NÃO é 422). Nunca devolve nome, e-mail, id de usuário, id de coleta nem UID. `sem_uid` (ausente ou `null`) é o comportamento anterior: só o evento.
- **O UID NÃO é autenticação.** É um número de série copiável; a confiança vem do token do dispositivo (instalação ativa) somado ao cartão cadastrado em usuário ativo da organização. **Decidido: UID em texto claro** (schema existente), sem hash; nenhuma API o aceita ou devolve (`tag_rfid_uid` segue `prohibited` nos Form Requests de usuário e ausente de `UsuarioJson` e `ColetaJson`).
- **Vínculo cartão-usuário:** só pelo comando `php artisan renvia:vincular-cartao {usuario} {uid}`, SIMULAÇÃO por padrão (`--gravar` + confirmação, ou `--confirmar`); recusa superadmin, usuário/organização inativos, UID inválido ou já vinculado a outro usuário da mesma organização; avisa quando substitui um cartão; log sem o UID. Não há rota, tela nem comando de remoção. Nunca escolhe usuário sozinho.
- **Procedimento de uso:** aproximar o cartão IMEDIATAMENTE ANTES do esvaziamento e esperar uma nova medição para confirmar o nível (contrato-telemetria §6.5.1). O toque encerra os alertas abertos naquele instante.
- Testes: `tests/Feature/Api/EventosRfidColetaTest.php`, `tests/Feature/Console/VincularCartaoTest.php`, `tests/Unit/CartaoRfidTest.php` (mutações provadas: sem filtro de organização, sem checagem de ativo/papel e sem transação, cada uma derruba um teste).

### 11.6 Plausibilidade temporal

O backend valida o `medido_em` / `ocorrido_em` final (absoluto, ou calculado a partir de `uptime_ms`). O limite depende do tipo do dispositivo, lido de `dispositivos.tipo`. **NUNCA vem do payload.**

| Tipo | Limite retroativo | Limite futuro |
|---|---|---|
| `real` | 30 dias antes de `recebido_em` | 5 min após `recebido_em` |
| `simulado` | 2025-01-01T00:00:00Z | 5 min após `recebido_em` |

Fora da faixa → item `rejeitada` / evento 422 com `erro.codigo = "tempo_invalido"`. Valores sujeitos à aprovação da equipe (contrato-telemetria §15.1). Detalhe: contrato-telemetria §7.2.

**Decidido na Etapa 14:**
- Limites **inclusivos** nas duas pontas, com 30 dias = 30 × 24 h. A comparação considera frações de segundo.
- `recebido_em` vem do relógio do PHP (`CarbonImmutable::now('UTC')`), capturado uma vez por requisição e usado na coluna, no modo B, na plausibilidade e na resposta. `ultimo_contato_em` continua usando o `now()` do PostgreSQL.
- `medido_em` (modo A) só com sufixo `Z`, frações opcionais de 1 a 6 dígitos. Outros offsets (inclusive `+00:00`) → `validacao_falhou`.
- Erros estruturais de tempo (nenhum/ambos, `uptime_ms` sem `uptime_envio_ms`, `uptime_ms > uptime_envio_ms`) → `validacao_falhou`; só a plausibilidade usa `tempo_invalido`.
- `lixeiras.ativo = false` não impede a gravação (contrato-telemetria §15.8).

Isto define o que a API aceita. Não define a estratégia de sincronização de relógio do ESP32, que continua em aberto (§11.3).

## 12. Alertas e histerese

Estados: NORMAL, ATENÇÃO, CRÍTICO.
Configuração por lixeira: `limiar_atencao` (70), `limiar_critico` (90), `histerese_pct` (5).

| Transição | Condição |
|---|---|
| NORMAL → ATENÇÃO | ocupação >= 70 |
| ATENÇÃO → CRÍTICO | ocupação >= 90 |
| CRÍTICO → ATENÇÃO | ocupação < 85 |
| ATENÇÃO → NORMAL | ocupação < 65 |

Não existe mais o campo `limiar_fechamento`.

Um alerta por episódio, não por leitura. Índice único parcial impede dois alertas abertos do mesmo tipo na mesma lixeira: `(lixeira_id, tipo) WHERE resolvido_em IS NULL`.

### 12.1 Implementação (Etapa 17; regra de uma leitura desde a Etapa 34)

**Escopo:** só `nivel_atencao` e `nivel_critico`, avaliados na ingestão de telemetria. `temperatura_anomala` (sem definição de "anormal" e sem dado) e `dispositivo_silencioso` (nasce da AUSÊNCIA de leitura, exige agendador, e `chk_alertas_motivo` não tem motivo para "o dispositivo voltou") ficam fora.

**ETAPA 34 — UMA leitura decide.** Até a Etapa 33 a regra exigia 3 leituras seguidas (debounce `N = 3`) para abrir e para fechar. **A partir da Etapa 34 as NOVAS transições usam UMA leitura válida, para dispositivos reais e simulados.** A histerese continua. Os alertas já gravados NÃO foram reprocessados nem alterados: os episódios anteriores à Etapa 34 têm `aberto_em`, `leitura_abertura_id` e `resolvido_em` da 3ª leitura (a que confirmava), e os posteriores, da 1ª que atingiu o limiar. Nada no banco foi migrado; os dois critérios convivem no histórico (um alerta antigo ainda aberto no dia da mudança, como o de uma lixeira em 30 %, só fecha quando chegar uma leitura NOVA abaixo do limite de fechamento).

**Dois comparadores independentes**, um por tipo, cada um com histerese. Os limiares vêm sempre da configuração da lixeira (`Lixeira::limiaresDeNivel()`), nunca fixos no código:

| Comparador | Abre com UMA leitura | Fecha com UMA leitura |
|---|---|---|
| Atenção | ocupação >= `limiar_atencao` | ocupação < (`limiar_atencao` − `histerese_pct`) |
| Crítico | ocupação >= `limiar_critico` | ocupação < (`limiar_critico` − `histerese_pct`) |

- **Sem contadores.** `AlertaService::transicoes()` é uma função pura: `!aberto && ocup >= abre` abre; `aberto && ocup < fecha` fecha; no meio (a faixa de histerese, de `fecha` até `abre`) nada muda. Não existe mais `AlertaService::N`, `seguidas()` nem `progresso()`.
- **Referência com os padrões 70/90/5:** 50→75 abre Atenção; 75→95 mantém Atenção e abre Crítico; 95→87 mantém Crítico (87 >= 85); 95→80 fecha Crítico e mantém Atenção; 80→60 fecha Atenção; 75→30 fecha Atenção; 30→95 abre os dois (episódios NOVOS: os fechados antes nunca são reabertos). Entre 65 e 69 o estado depende do caminho (Normal se nunca abriu; Atenção se já estava aberto).
- **Custo assumido (decisão da equipe, Etapa 34):** sem debounce, UM eco espúrio do HC-SR04 abre ou fecha alerta. A simulação da Etapa 17 (tabela abaixo, linha 1/1) mediu 268 episódios de atenção contra 173 com N = 3, e 41/22 reaberturas em até 4 leituras contra 0/0. Se o ESP32 real oscilar, a correção é filtrar no firmware (mediana de várias leituras), não reintroduzir contagem no backend sem nova decisão.
- **Aninhados:** crítico aberto ⇒ atenção aberta, sem código extra (>= 90 também é >= 70; < 65 também é < 85; `chk_lixeiras_histerese_critico` garante que o fechamento do crítico fica acima da abertura da atenção). Um episódio de enchimento gera 1 alerta de atenção, mais 1 crítico se passar do limiar crítico.
- **Os saltos não têm transição especial:** de NORMAL para 95 % abrem os dois; de 95 % para 3 % (ronda) fecham os dois.
- **Nunca há dois alertas abertos do mesmo tipo** (`uq_alertas_aberto` e o estado lido do banco): uma leitura alta com o alerta já aberto não gera nada.

**FRONTEIRA TEMPORAL (obrigatória; Etapa 34).** Sem contadores, a proteção contra dado antigo deixou de ser um efeito colateral do debounce (que olhava as N − 1 últimas leituras) e é calculada por consulta própria (`AlertaService::fronteira()`): **só avaliam as leituras aceitas com `medido_em` ESTRITAMENTE posterior ao maior instante já conhecido da lixeira ANTES do lote**, o maior entre (a) o maior `medido_em` de leitura fora do lote, de TODAS as instalações da lixeira, e (b) a maior `ocorrida_em` de coleta. As demais ficam no histórico, mas não abrem nem fecham alerta, e nenhum alerta já gravado é reescrito. Com isso: leitura antiga que chega depois (store-and-forward) não reabre alerta encerrado nem fecha o aberto; leitura medida ANTES de uma coleta não recria o alerta que a coleta encerrou; leitura POSTERIOR à coleta avalia normalmente e pode abrir alerta novo; lote fora de ordem é avaliado em ordem de `medido_em`. **Trocar a fronteira por `limit(N − 1)` ou removê-la reabre o furo** (provado por mutação em `AlertaServiceTest`). Limite conhecido: uma coleta com `ocorrida_em` no futuro (o formulário aceita até +5 min) faz as leituras até esse instante serem tratadas como retroativas; o simulador manual recusa esse caso (409 `leitura_anterior_a_mais_recente`), e para dispositivo real o efeito dura no máximo esses 5 minutos.

**Histórico da decisão de N (Etapas 17 a 33; já NÃO vale para as novas transições).** Por que N = 3 nos dois sentidos (simulação sobre as 54.482 leituras da Etapa 16, 19 lixeiras, 30 dias):

| N abrir / N fechar | Atenção | Crítico | Reabertos em até 4 leituras (A/C) |
|---|---|---|---|
| 1/1 (regra atual, Etapa 34) | 268 | 133 | 41/22 |
| 3/1 | 182 | 92 | 4/7 |
| 3/2 | 173 | 81 | 0/0 |
| 3/3 (regra até a Etapa 33) | 173 | 81 | 0/0 |

**Estado atual: derivado, sem coluna.** Crítico aberto = CRÍTICO; só atenção aberta = ATENÇÃO; nenhum = NORMAL. Sem alerta aberto e sem leitura anterior: NORMAL. Custo: 3 consultas por LOTE (lock da lixeira, fronteira com leituras e coletas numa só, alertas abertos), não por leitura.

**Gravação:**
- `aberto_em` e `resolvido_em` = `medido_em` da leitura que decide a transição (a 1ª a atingir o limiar; até a Etapa 33, a 3ª que confirmava); `leitura_abertura_id` = essa leitura; `valor_disparo` = a ocupação dela; `motivo_resolucao = 'histerese'`.
- Pelo query builder, com os instantes como texto ISO com `Z` e microssegundos (como em `leituras`, §6.6). `created_at`/`updated_at` vêm do relógio do PHP; o UPDATE de resolução atualiza `updated_at` explicitamente (§6.3).
- Um episódio que abre e fecha dentro do mesmo lote vira um único INSERT já resolvido.

**Leituras retroativas (contrato-telemetria §5.2):** ver a FRONTEIRA TEMPORAL acima. Uma fila descarregada depois de uma queda de rede (toda posterior à fronteira) avalia normalmente, e pode gerar alertas abertos e fechados no passado.

**Duplicadas e rejeitadas não avaliam** (contrato-telemetria §8): só entram as linhas devolvidas pelo `RETURNING`, que agora inclui o `id`.

**Transação e falha:**
- A avaliação roda na MESMA transação do INSERT, depois dele, num savepoint (`TelemetriaService::avaliarAlertas()`). Na mesma transação porque, se rodasse depois do commit e falhasse, o reenvio voltaria `duplicada` e a transição se perderia de vez.
- Se a avaliação falhar: volta só até o savepoint, as leituras são gravadas, o erro vai para o log (`error`) e o próximo lote se recupera sozinho, porque o estado é derivado do banco. Custo aceito: um episódio que abriu e fechou dentro do lote que falhou se perde.
- Exceção: SQLSTATE classe 40 (deadlock/serialização) e 08 (conexão) invalidam a transação inteira e continuam virando 500.

**Concorrência:** depois do lock do dispositivo (§10.3), a gravação trava também a linha da LIXEIRA (`SELECT … FOR UPDATE`), sempre na ordem dispositivo → lixeira. O alerta é da lixeira, e numa troca de dispositivo a última requisição do antigo pode estar em andamento junto com a do novo. O índice único `uq_alertas_aberto` é a última barreira (um 23505 cai no savepoint e vai para o log). Não há teste automatizado de concorrência real.

**Outras regras:**
- Lixeira com `ativo = false` avalia normalmente (como grava normalmente, §11.6); filtrar é papel do dashboard.
- Coleta: o fluxo de coleta resolve os alertas abertos com `motivo = 'coleta'` (Etapa 20) e a coleta entra na fronteira temporal (Etapa 34). A queda de ronda sem coleta registrada fecha o alerta por `histerese`. A análise "% resolvido por coleta" só vale para dados posteriores à Etapa 20.

**Onde fica:** `Lixeira::limiaresDeNivel()` e `AlertaService::transicoes()` são funções puras, testadas sem banco em `tests/Unit/AlertaTransicoesTest.php`; `AlertaService::avaliar()` consulta e grava, testado em `tests/Feature/AlertaServiceTest.php`.

**Reconhecimento e coleta (Etapa 20):**
- **Reconhecer ≠ resolver.** `POST /alertas/{id}/reconhecer` só preenche `reconhecido_em = GREATEST(agora, aberto_em)` (o primeiro vence; resolvido → 409). Não existe resolução manual: a máquina de estados, o debounce e a histerese não mudaram.
- **Mudança mínima no `AlertaService`** (autorizada na Etapa 20): o UPDATE de resolução grava `resolvido_em = GREATEST(medido_em, reconhecido_em)`. Uma fila retroativa descarregada DEPOIS de um reconhecimento violava `chk_alertas_ordem_ciclo` (confirmado por teste: a avaliação caía no savepoint e o alerta não fechava). Sem reconhecimento, nada muda. Regressão em `tests/Feature/ReconhecimentoEResolucaoTest.php`. Consequência: nesse caso raro `resolvido_em` ≠ `medido_em` da leitura confirmadora (o `reconstruir_alertas.py` não modela reconhecimento).
- **A coleta manual resolve** os alertas abertos ATÉ `ocorrida_em` com `motivo = 'coleta'` e o mesmo GREATEST. A análise "% resolvido por coleta" só vale para dados posteriores à Etapa 20.

**Pendências (não implementar antes da etapa própria):**
- `dispositivo_silencioso` e `temperatura_anomala` (ver Escopo).
- Desempenho: a consulta das últimas leituras da lixeira (`whereIn` por subconsulta de instalações, como em `maiorMedidoEmConhecido`) ordena todas as leituras da lixeira. Suficiente no MVP; revisar se o histórico por lixeira crescer muito.

## 13. Endpoints

Implementados (Etapas 12 e 14; detalhe no contrato-telemetria §1.1 e §5):

```
GET  /api/v1/health        público
GET  /api/v1/dispositivo   autenticado (dispositivo): diagnóstico de token e vínculo
POST /api/v1/telemetria    autenticado (dispositivo): lote de 1 a 50 leituras
```

`POST /api/v1/telemetria`: `TelemetriaController` (só delega e formata) → `TelemetriaRequest` (envelope, 422) → `TelemetriaService` (itens, tempo, derivados, idempotência, rssi/firmware) → `AlertaService` (alertas de nível das leituras aceitas, na mesma transação; §12.1).

Implementados (Etapa 18, usuários; detalhe em `docs/api/contrato-usuarios.md`):

```
GET  /sanctum/csrf-cookie         público (do Sanctum): cookie XSRF-TOKEN, antes do login
POST /api/v1/auth/login           público, throttle:login
POST /api/v1/auth/logout          autenticado (usuário)
GET  /api/v1/auth/me              autenticado (usuário): papel e organização
PUT  /api/v1/auth/senha           autenticado (usuário): troca a própria senha (exige a atual)
PUT  /api/v1/auth/primeiro-acesso autenticado (usuário, Etapa 27): conta PENDENTE define a senha pessoal só com nova + confirmação (409 depois)
PUT  /api/v1/usuarios/{id}/senha  autenticado (SÓ admin, Etapa 24): redefinição administrativa, corpo vazio, senha temporária gerada
```

Implementados (Etapa 19, consultas do dashboard, só leitura; detalhe em `docs/api/contrato-consultas.md`):

```
GET  /api/v1/lixeiras                  autenticado (usuário): lista com origem real/simulado, conectividade, última leitura e estado
GET  /api/v1/lixeiras/{id}             autenticado (usuário): detalhe, instalações e alertas abertos
GET  /api/v1/lixeiras/{id}/leituras    autenticado (usuário): histórico paginado, período [de, ate) de até 31 dias
GET  /api/v1/alertas                   autenticado (usuário): episódios abertos e resolvidos, com filtros
```

Pontos que não podem ser "simplificados" (decididos na Etapa 19):
- **Ordenação sempre por `medido_em`** (desempate por `id`), nunca por `recebido_em` nem só por `id`: leituras retroativas (§12.1, regra c) chegam com `medido_em` antigo e `id` maior. Vale para o histórico e para a `ultima_leitura`.
- **A última leitura da lixeira** é a de maior `medido_em` entre TODAS as instalações dela, em lote (`ConsultaLixeiras::ultimasLeituras()`, LATERAL + DISTINCT ON, usa `idx_leituras_instalacao_medido`: 0,7 ms contra 23 ms da subquery correlacionada, que degrada com o histórico). A listagem faz 7 consultas (+2 de autenticação), com 3 ou com 20 lixeiras; travado por teste (eram 6 até a Etapa 33, que acrescentou a das últimas coletas).
- **`origem`** (`real` | `simulado` | `sem_dispositivo`) é sempre um texto, nunca `null` (`null` é falsy no JavaScript e some na tela sem aviso). Lixeira sem leitura: `ultima_leitura: null` e `estado: "normal"` (sem quarto estado, §12.1).
- **422, nunca ajuste silencioso**, para paginação e período fora do limite (`por_pagina` máx. 100 em listas e 500 em leituras; período máx. 31 dias).
- **A saída trunca os instantes para milissegundos** (`...:00.000Z`); o banco guarda microssegundos. Decisão consciente (`contrato-consultas.md` §1.1).
- Respostas por **mappers de campos explícitos** (`LixeiraJson`, `LeituraJson`, `AlertaJson`), nunca `toArray()` de Model ou de relacionamento: `token_hash`, `password` e `tag_rfid_uid` não saem, sem depender de `$hidden`.

Implementados (Etapa 20; dispositivo em `docs/api/contrato-telemetria.md` §6, o resto em `docs/api/contrato-administracao.md`):

```
POST  /api/v1/eventos                         dispositivo: um evento por requisição (mesmo balde de 10/min da telemetria)
POST  /api/v1/alertas/{id}/reconhecer         qualquer papel
GET   /api/v1/lixeiras/{id}/coletas           qualquer papel
POST  /api/v1/lixeiras/{id}/coletas           qualquer papel: coleta MANUAL
POST  /api/v1/lixeiras | PATCH /lixeiras/{id} | POST /lixeiras/{id}/ativar|desativar       admin (Etapa 24: superadmin 403)
GET   /api/v1/dispositivos | GET /dispositivos/{id}                                         SÓ admin (operador e superadmin: 403; o operador recebe os dados do dispositivo instalado pelas consultas de lixeiras)
POST  /api/v1/dispositivos | PATCH /dispositivos/{id} | POST /dispositivos/{id}/ativar|desativar|token   admin (Etapa 24: superadmin 403)
POST  /api/v1/instalacoes | GET /instalacoes/{id} | POST /instalacoes/{id}/encerrar | GET /lixeiras/{id}/instalacoes
GET   /api/v1/usuarios | GET /usuarios/{id} | POST /usuarios | PATCH /usuarios/{id} | POST /usuarios/{id}/ativar|desativar   admin (Etapa 24: superadmin 403; POST sem senha → senha_temporaria)
GET   /api/v1/organizacoes | GET /organizacoes/{id} | POST /organizacoes | PATCH /organizacoes/{id} | POST /organizacoes/{id}/ativar|desativar   SÓ superadmin
POST  /api/v1/organizacoes/{id}/administrador-inicial | PATCH (só email) | POST .../administrador-inicial/senha   SÓ superadmin (Etapa 24)
```

Implementados (Etapa 30, simulador manual do dashboard; contrato em `docs/api/contrato-simulacao.md`):

```
GET   /api/v1/simulacao/lixeiras                    admin: lixeiras elegíveis agora
GET   /api/v1/simulacao/lixeiras/{id}               admin: uma elegível + situação dos alertas (estado e limites)
POST  /api/v1/simulacao/lixeiras/{id}/leituras      admin: UMA leitura, corpo só { ocupacao_pct }; 20 por minuto por usuário
```

Regras que não podem ser "simplificadas" (Etapa 30):
- **Entra pelo `TelemetriaService`, nunca por `DB::table('leituras'|'alertas')`** (`SimulacaoManualTest` varre o código-fonte). Sessão de admin no lugar do token do dispositivo; `SimulacaoManual` só refaz o que o middleware fazia e o serviço não faz (dispositivo e instalação ativos, `Dispositivo::registrarContato()`, elegibilidade) e resolve o que o navegador NÃO escolhe: `boot_count`, `sequencia`, horário, dispositivo, origem. O horário é o do servidor (modo B, `medido_em = recebido_em`), tomado DEPOIS do `FOR UPDATE` do dispositivo, e recusado (409 `leitura_anterior_a_mais_recente`) se não passar da leitura mais recente da lixeira, para nunca virar "retroativa" (o `AlertaService` não avalia retroativas).
- **Elegibilidade por DADO, regra ÚNICA (decisão da equipe, simplificada em 16/11/2026):** organização do admin + instalação ativa + `dispositivos.tipo = 'simulado'` + dispositivo ativo. Nunca por prefixo de código; dispositivo `real` nunca (nem a REN-001). Lixeira nova com dispositivo simulado instalado aparece sozinha. Idade da lixeira, número de leituras, alertas ou coletas NÃO entram: REN-002 a REN-020 são simuláveis como qualquer outra.
- **Sem habilitação por ambiente e sem lista de proteção (decisão definitiva).** O simulador é funcionalidade normal do dashboard para o admin: não há variável de `.env`, `config/renvia.php`, tela de "desabilitado", lista de lixeiras protegidas, bloqueio nem confirmação por quantidade de histórico. A leitura é SEMPRE acrescentada, nunca apaga, sobrescreve nem recalcula o histórico. Proteger um histórico que importa é backup (`pg_dump -Fc`) e a convenção de `boot_count` (§11.2), não configuração. O limite é a constante `SimulacaoManual::LIMITE_POR_MINUTO` (20 por usuário).
- Conversão: `Lixeira::distanciaPara()` (inversa de `ocupacaoPara`), exata com curso útil >= 100 mm; abaixo disso a resposta traz `exata: false` ("aproximada"). Situação dos alertas: `AlertaService::situacao()`, só leitura (estado derivado dos alertas abertos, mais `aberto`, `limiar_abre` e `limiar_fecha` de cada nível; desde a Etapa 34 não há `debounce_n`, `seguidas_*` nem `faltam_*`). A ocupação pedida NUNCA é apresentada como estado. O envio também é recusado (409 `leitura_anterior_a_mais_recente`) se o relógio não passar da COLETA mais recente da lixeira, para a leitura nunca virar retroativa para a fronteira (§12.1).

Decisões da Etapa 20 que não podem ser "simplificadas":
- **Sem DELETE** em nenhuma rota de `/api/v1` (desativação lógica). `ArquiteturaRotasTest` tem o **inventário exato** das rotas e falha com qualquer rota nova sem decisão.
- **Ordem das checagens:** papel (`CadastroRequest::authorize()`, 403 antes de validar) → validação (422) → scope `visivelPara` (404) → Policy (403) → regra (409). Ids do CORPO (`dispositivo_id`, `lixeira_id`) também passam pelo scope: outra organização = a mesma mensagem 422 de inexistente.
- **Geometria com leituras: 409 `geometria_com_leituras`** (decisão (a)): `altura_util_mm`/`zona_morta_mm` não mudam numa lixeira que já tem leituras; recalcular o histórico (c) exige decisão própria. Calibração de peso não se edita: recalibrar = encerrar e criar outra instalação.
- **Token do dispositivo em claro só na resposta de criar (dispositivo REAL) e de rotacionar** (`Cache-Control: no-store`), via `CredencialDeDispositivo` (formato do §2.3, bcrypt). **Dispositivo SIMULADO é criado sem token na resposta** (decisão de apresentação, 16/11/2026): `token_hash` é NOT NULL, então guarda o hash de um segredo descartado na hora (inutilizável), sem migration; a rotação (`POST /dispositivos/{id}/token`) é a mesma para qualquer tipo e continua existindo na API, mas o dashboard só a oferece para dispositivo REAL (Etapa 32). `tipo` e `organizacao_id` do dispositivo não mudam depois da criação.
- **Instalação:** dispositivo e lixeira da mesma organização (422); locks dispositivo → lixeira (a mesma ordem da telemetria); `iniciada_em`/`encerrada_em` = agora, pelo servidor.
- **Coleta sem leitura até `ocorrida_em` → 422 `sem_leitura`** (`ocupacao_antes` é NOT NULL; dado não se inventa).
- A regra de tempo dos dispositivos foi extraída para `App\Services\RegraDeTempo` (telemetria e eventos), sem mudar o comportamento da telemetria.

## 14. O que NÃO fazer sem decisão explícita

- NÃO criar triggers de `updated_at` ou `fn_atualiza_updated_at`
- NÃO criar coluna `status` em `leituras`
- NÃO criar coluna `firmware` em `leituras`
- NÃO criar a tabela `leituras_hora`
- NÃO criar coluna booleana de online/offline
- NÃO usar SQLite em testes
- NÃO instalar Pest
- NÃO instalar bibliotecas de multi-tenancy
- NÃO adicionar `organizacao_id` nas tabelas que não o têm
- NÃO alterar o formato do CNPJ
- NÃO atualizar `recebido_em` em caso de conflito de telemetria
- NÃO usar `ON DELETE CASCADE` em nenhuma FK
- NÃO definir estratégia de sincronização de relógio do ESP32 no backend
- NÃO recriar as migrations padrão do Laravel sem uma nova decisão arquitetural
- NÃO voltar a usar o PHP do Herd-lite neste ambiente
- NÃO configurar os testes para SQLite; os testes do RenVia usam PostgreSQL/renvia_test
- NÃO alterar o fuso da conexão pgsql sem nova decisão (§6.6)
- NÃO criar coluna de estado de nível (NORMAL/ATENÇÃO/CRÍTICO): ele é derivado dos alertas abertos (§12.1)
- NUNCA usar `fill($request->all())` nem `update($request->all())` em `Usuario`: `papel` e `organizacao_id` estão no `$fillable` (os seeders precisam), então isso seria escalada de privilégio. Os Form Requests marcam os dois como `prohibited`.
- NÃO criar a tabela `personal_access_tokens`, NÃO rodar `php artisan install:api` nem `vendor:publish` sem `--tag`, e NÃO adicionar `HasApiTokens` ao `Usuario` (Sanctum só em modo SPA, §9.1)
- NÃO usar `$middleware->statefulApi()`: o stateful do Sanctum fica só no grupo de rotas de usuário (§9.1)
- NÃO usar Global Scope para o isolamento por organização; NÃO decidir o escopo por `organizacao_id` ser nulo (§7)
- NÃO criar rota de usuário fora do grupo `auth:sanctum` + `usuario.ativo` sem incluí-la, justificada, na lista de públicas do `ArquiteturaRotasTest`
- NÃO ordenar leituras por `recebido_em` nem só por `id`: a ordem é por `medido_em` (§13)
- NÃO serializar Models nem relacionamentos direto nas respostas de consulta (`toArray()`, `response()->json($model)`): usar os mappers de campos explícitos
- NÃO passar ao `ConsultaLixeiras` (ou a qualquer `DB::table()`/SQL cru) ids vindos do request sem passar antes por `visivelPara()` (§7)
- NÃO criar rota DELETE para entidades cadastrais: desativação lógica (§13, Etapa 20)
- NÃO permitir mudar a geometria de lixeira com leituras nem recalcular `ocupacao_pct` do histórico sem nova decisão (§13, Etapa 20)
- NÃO devolver, gravar ou logar o token de dispositivo em claro fora da resposta de criação (só dispositivo `real`) e de rotação (§13, Etapa 20). Dispositivo `simulado` nasce SEM token (hash de segredo descartado); o simulador manual do dashboard nunca o usa nem o recebe, e o dashboard não oferece rotação para dispositivo simulado
- NÃO criar superadmin pela API (§8)
- NÃO devolver ao superadmin dados operacionais nem de usuários internos, nem por scope, relacionamento, agregado ou resposta institucional; NÃO criar rota de usuário sem `papel.organizacional` fora da lista institucional do `ArquiteturaRotasTest` (§7, Etapa 24)
- NÃO usar "nenhum admin ATIVO" como autorização para o superadmin criar admin: a regra é "a organização nunca recebeu admin" (§8, Etapa 24)
- NÃO permitir que quem cadastra ou redefine escolha a senha de outra pessoa; NÃO devolver, gravar (inclusive em `storage/app/private`), logar ou cachear a senha temporária fora da resposta que a gerou (§8, Etapa 24)
- NÃO aplicar `senha.definida` nem `papel.organizacional` às rotas de dispositivo (§9)
- NÃO gravar leitura ou alerta do simulador manual fora do `TelemetriaService`; NÃO aceitar `boot_count`, `sequencia`, horário, dispositivo ou origem vindos do navegador; NÃO identificar dispositivo simulado por prefixo de código; NÃO aceitar dispositivo `real` no simulador; NÃO reintroduzir habilitação por `.env`/ambiente, lista de lixeiras protegidas nem bloqueio por quantidade de leituras no simulador (§13, Etapa 30)
- NÃO tratar o UID RFID como autenticação nem como prova de identidade; NÃO devolver, logar nem expor `tag_rfid_uid` em resposta de API ou log; NÃO registrar coleta por RFID para UID inválido, desconhecido, de outra organização ou de usuário inativo, nem criar usuário, vínculo ou coleta "de teste" no banco `renvia` (§11.5, Etapa 41)
- NÃO executar programas externos (como o antigo simulador Python, removido na Etapa 32) pelo Laravel, nem criar processo em background, agendador, fila ou modo contínuo para o simulador manual (a Fase 1 é só manual)
- NÃO integrar serviço de roteamento (openrouteservice, OSRM, Google etc.), nem mostrar percurso, tempo de caminhada, "melhor rota" ou rota otimizada no mapa, sem nova decisão: a ligação do mapa é uma linha reta indicativa (§16, Etapa 31); NÃO usar geolocalização do navegador nem persistir a origem escolhida

## 15. Sequência de etapas

1. Criar e validar o projeto Laravel — concluída
2. Criar o CLAUDE.md — concluída
3. Limpeza de contexto e investigação do ambiente — concluída
4. Configurar PostgreSQL (dev e testes) — concluída
5. Limpeza do scaffold Laravel — concluída
6. Analisar os 9 scripts SQL e planejar a tradução — concluída
7. Migration de `organizacoes` + ferramenta de validação — concluída
8. Migrations das 8 tabelas restantes — concluída
9. Models Eloquent e relacionamentos — concluída
10. Contrato da API de telemetria — concluída
11. Seeders mínimos de desenvolvimento — concluída
12. Infraestrutura da API e autenticação de dispositivos — concluída
13. Correção de fuso horário e atualização do CLAUDE.md — concluída
14. Endpoint de telemetria — concluída
15. Documento de arquitetura do backend (`docs/arquitetura-backend.md`) — concluída
16. Simulador de dispositivos em Python (`simulador/`) e comandos `renvia:provisionar-simulados` / `renvia:limpar-simulados` — concluída. **Descontinuado na Etapa 32:** o simulador Python e o `renvia:provisionar-simulados` foram removidos; `renvia:limpar-simulados` permanece
17. AlertaService: alertas de nível com histerese e debounce (§12.1) — concluída. **O debounce de 3 leituras foi removido na Etapa 34 (item 34).** O histórico simulado de 30 dias foi regenerado no banco `renvia` em 2026-11-02 (166 alertas de atenção e 78 críticos, todos fechados; REN-001 intacta). Documentação fechada em `docs/arquitetura-backend.md` (e, na época, no README do simulador Python, removido na Etapa 32)

18. Autenticação de usuários (Sanctum SPA) e isolamento por organização (§7, §8, §9.1) — concluída
19. APIs de consulta para o dashboard (lixeiras, leituras, alertas; §13) — concluída. A rota artificial `/api/v1/_teste/lixeiras` da Etapa 18 foi **removida**: as asserções do critério da Etapa 18 ("usuário da organização A não acessa lixeira da B mesmo conhecendo o ID; superadmin acessa as duas"; desde a Etapa 24 o superadmin recebe 403 nas duas) rodam agora contra `GET /api/v1/lixeiras` e `/lixeiras/{id}` em `tests/Feature/Auth/IsolamentoOrganizacaoTest.php`, e `ArquiteturaRotasTest` falha se alguma rota `_teste` voltar. Contrato: `docs/api/contrato-consultas.md`.

20. APIs administrativas (eventos, reconhecimento de alerta, coletas manuais, lixeiras, dispositivos, instalações, usuários, organizações; §13) — implementada, aguardando aprovação. Contrato: `docs/api/contrato-administracao.md`. Pendências registradas: o simulador Python (removido na Etapa 32) nunca enviou `boot`/`erro_sensor`; coletas `rfid` e `inferida`; recálculo de geometria (c); teste de concorrência real.

21. Frontend React, primeira entrega (login Sanctum SPA, shell autenticado, listagem de lixeiras; §16) — implementada, aguardando aprovação.

22. Frontend, monitoramento completo (detalhe `/lixeiras/:id`, gráfico de ocupação, central de alertas, coletas manuais; §16) — implementada, aguardando aprovação.

23. Frontend, telas administrativas (lixeiras, dispositivos, instalações, usuários, organizações; §16) — implementada, aguardando aprovação.

24. Isolamento institucional do superadmin e primeiro acesso seguro (§7, §8, §16) — implementada, aguardando aprovação. Schema: `usuarios.senha_definida_em` (§6.5). Contratos: `contrato-usuarios.md` §2.5–2.6, `contrato-administracao.md` §1, §7, §8.

25. Mapa operacional, esquema 2D da lixeira e fila de prioridades de coleta (§16) — implementada, aguardando aprovação. **Só frontend na entrega original:** as coordenadas são editadas pelo `PATCH /lixeiras/{id}` que já existia (`latitude`/`longitude`; o 409 `geometria_com_leituras` vale só para `altura_util_mm`/`zona_morta_mm`). **Ajuste final (12/11/2026):** mudança ADITIVA no contrato de consultas, `latitude`/`longitude` no item de `GET /lixeiras` (ver a primeira pendência, resolvida). Schema, migrations e seeders não foram tocados.

26. Temas claro e escuro (§16) — implementada, aguardando aprovação. **Só frontend.** Light preservado (provado por snapshot de estilos computados em 8 rotas); Dark novo; seletor no cabeçalho dos três papéis e nas telas de login e primeiro acesso; preferência só no `localStorage` (`renvia:tema`), nunca do Windows. Backend, schema, contratos, banco `renvia` e coordenadas não foram tocados.

27. Primeiro acesso sem redigitar a temporária (§8, §16) — implementada, aguardando aprovação. Backend: `PUT /auth/primeiro-acesso` (sem migration; usa `senha_definida_em`); `ArquiteturaRotasTest` e `fumaca_sanctum.sh` (24 verificações) cobrem a rota. Frontend: `/primeiro-acesso` só com Nova senha e Confirmar nova senha. Contrato: `contrato-usuarios.md` §2.3 e §2.5.

28. Cadastro de lixeiras simplificado (§16) — implementada, aguardando aprovação. **Só frontend:** o formulário "Nova lixeira" mostra Código, Descrição e Modelo do recipiente; o resto vem de valores explícitos do modelo ou de "Configurações avançadas". Backend, schema, contratos, `geometria2d.ts` e o banco `renvia` não foram tocados; o corpo enviado à API é o mesmo de antes.

29. Localização opcional no cadastro de lixeiras (§16) — implementada, aguardando aprovação. **Só frontend:** "Nova lixeira" ganha duas opções, "Definir depois" (padrão, envia 0,0) e "Definir agora" (painel do mapa no mesmo Dialog, que devolve a coordenada ao formulário). O `SeletorLocalizacao` da Etapa 25 foi REUTILIZADO (uma só implementação de clique, arraste, digitação e validação), com dois modos. Backend, schema, contratos e o banco `renvia` não foram tocados; o POST é o mesmo, com `latitude`/`longitude`.

30. Simulador manual integrado ao dashboard (§13, §16; `docs/api/contrato-simulacao.md`) — implementada, aguardando aprovação. Só a Fase 1 (manual). Sem migration nem schema. Backup verificado do `renvia` antes de começar: `RenVia-backups/renvia_2026-11-16_1510_antes-simulador-web.dump` (SHA256 em `.dump.sha256`; é a carga de DEMONSTRAÇÃO, não a série original limpa da análise H3). **Simplificação (16/11/2026):** o simulador é nativo do dashboard, sem habilitação por `.env`, sem lista de proteção e sem confirmação por histórico (regra única de elegibilidade, §13); o backup acima continua sendo a proteção da base de demonstração. `backend/scripts/validacao/simulacao_concorrencia.php` prova a trava com processos reais em `renvia_test`.

31. Prioridades por ocupação e ligação indicativa no mapa (§16) — implementada, aguardando aprovação. **Só frontend.** Fila em dois grupos ("Precisam de coleta" e "Precisam de verificação"; **unificados em UMA lista na Etapa 36**), cada um por maior ocupação; origem escolhida no mapa e linha reta tracejada até a lixeira, com distância de Haversine. **Sem roteamento:** a cobertura dos caminhos internos da FHO no OpenStreetMap é insuficiente (investigação registrada em §16).

32. Remoção do simulador externo em Python (§10.1, §11.2, §13, §16) — implementada, aguardando aprovação. Removidos: `simulador/` (pacote `renvia_sim`, testes, README, carga de demonstração), `renvia:provisionar-simulados` (comando e teste), `backend/scripts/demonstracao/registrar_coleta_demo.php`, `docs/arquitetura-simulador-python.md` e, no frontend, a ação "Gerar token para o simulador Python…" e os textos do modal e da confirmação de dispositivo simulado. **Preservados:** `POST /api/v1/telemetria` e tudo o que o ESP32 usa (autenticação por token, `boot_count`, sequência, idempotência, rate limit, alertas), o simulador manual (§13, `BOOT_COUNT = 2.000.000.000`), a rotação genérica de token (`POST /dispositivos/{id}/token`), `renvia:limpar-simulados` e `backend/scripts/alertas/` (`exportar_leituras_alertas.php` + `reconstruir_alertas.py`, ferramenta independente de auditoria dos alertas). Sem migration, sem schema, sem alteração no banco `renvia`: as leituras, alertas e coletas já gravados continuam como estavam. **Pendência de segurança (não tratada de propósito):** os tokens dos dispositivos simulados criados pelo comando removido (SIM-002 a SIM-020) continuam válidos no banco e podem continuar autenticando `POST /telemetria`; o dashboard deixou de oferecer rotação para dispositivo simulado, e a revogação (rotação via API ou outra decisão) exige etapa e autorização próprias. O arquivo local ignorado `backend/storage/app/private/simulador-credenciais.json` (tokens em claro) e o resto local de `simulador/` (`config.toml`, `estado/`) ainda precisam de decisão sobre descarte seguro; apagar o arquivo NÃO revoga os tokens.

33. Coleta posterior à última medição: ocupação histórica identificada (§16) — implementada, aguardando aprovação. **(A apresentação desta etapa foi SUBSTITUÍDA pela Etapa 35: o frontend deixou de comparar datas, a lixeira simulada passa a 0 % operacional e a real fica "aguardando confirmação"; o campo `ultima_coleta_em` continua existindo, informativo.)** Caso real: REN-008, última leitura de 98 % em 11/11/2026 16h19, coleta em 16/11 19h30, alertas encerrados pela coleta, dispositivo offline e estado "Normal" (só porque não há alerta aberto). **Regra:** `ultima_coleta_em` (instante `ocorrida_em` da coleta mais recente) > `ultima_leitura.medido_em` (comparação de INSTANTES, estrita: mesmo instante não conta) ⇒ a ocupação exibida é a de ANTES da coleta e a atual é desconhecida até chegar uma nova leitura. É só apresentação: NÃO há novo estado operacional, a coleta NÃO zera a ocupação, NÃO cria leitura nem alerta e NÃO muda o fechamento de alertas por coleta. **Backend (aditivo, sem schema nem migration):** `ultima_coleta_em` em `GET /lixeiras` e `GET /lixeiras/{id}` (`ConsultaLixeiras::ultimasColetas()`, MAX por lixeira, 1 consulta em lote sobre `idx_coletas_lixeira_ocorrida`; a listagem passou de 6 para 7 consultas), documentado em `contrato-consultas.md` §3 e §4. A listagem e o mapa não tinham como saber da coleta sem esse campo, e consultar por lixeira estava fora de questão. **Frontend:** `features/lixeiras/coletaPosterior.ts` (regra pura) e `componentes/AvisoColeta.tsx`; detalhe (aviso, rótulo "Ocupação medida antes da coleta", barra neutra, nota do estado Normal, nota no esquema 2D), listagem (tabela e cartão: "antes da coleta"), mapa (resumo da selecionada e texto acessível do pino). Fila de prioridades e ligação não precisam do aviso: só têm lixeiras com alerta aberto, e uma coleta posterior à última leitura já os encerrou.

34. Alertas de uma leitura (§12.1, §13, §16) — implementada, aguardando aprovação. **Regra:** uma leitura válida abre (>= limiar) e uma leitura fecha (< limiar − histerese), com os limiares e a histerese da lixeira, para dispositivos reais e simulados; o debounce de 3 leituras (`AlertaService::N`, `seguidas()`, `progresso()`) foi REMOVIDO e `transicoes()` reescrita sem contadores. **Fronteira temporal obrigatória** (`AlertaService::fronteira()`): maior `medido_em` fora do lote e maior `ocorrida_em` de coleta; sem ela, `limit(N − 1)` com N = 1 devolveria vazio e leituras antigas reabririam alertas. **Sem migration, sem schema, sem reprocessar histórico, banco `renvia` intacto.** Simulador manual: `AlertaService::situacao()` no lugar de `progresso()` (contrato de `/simulacao` mudou: some `debounce_n`/`seguidas_*`/`faltam_*`), recusa o envio se houver coleta com horário futuro, e a tela `SituacaoDosAlertas` (estados, limites e histerese) substitui `ProgressoDoDebounce`. **Fora desta etapa (Etapa 35, decidida, NÃO implementada):** ocupação operacional 0 % derivada da coleta de lixeira SIMULADA (calculada no Laravel, sem migration, também para coletas simuladas antigas) e, para lixeira REAL, ocupação "aguardando confirmação" até nova leitura do ESP32 (sem leitura artificial de 0 %). `backend/scripts/alertas/reconstruir_alertas.py` ainda espelha N = 3 e só audita alertas anteriores à Etapa 34.

34.1. Reconciliação dos alertas abertos sob a regra antiga (§12.1) — **APLICADA em 23/11/2026 e a ferramenta REMOVIDA.** Um alerta aberto pela regra de 3 leituras ficava aberto se o dispositivo parava antes da 3ª leitura baixa (REN-030: 30 % com Atenção aberta); a Etapa 34 só avalia quando CHEGA leitura nova, então nada o fecha. Foi criada uma ferramenta temporária (serviço + comando `renvia:reconciliar-alertas`, dry-run por padrão, tudo-ou-nada, lock da lixeira, reanálise no momento da escrita, impressão digital das demais tabelas), testada em `renvia_test` e **removida do repositório depois da aplicação** (não fica nenhum comando capaz de alterar dados de produção; uma cópia da ferramenta e dos testes está fora do repo, em `RenVia-backups/ferramenta-reconciliacao-alerta-264/`). **Critério de encerramento (classe A):** última leitura da lixeira posterior à abertura e à última coleta e abaixo do limite de fechamento DO TIPO, com os limiares da própria lixeira; coleta posterior à leitura, leitura anterior à abertura ou lixeira sem leitura eram ambíguos (C) e nunca encerram. **Dry-run no `renvia`:** 8 alertas de nível abertos → A 1, B 7, C 0, D 0 (REN-008: informativo, coleta posterior a 98 %). **Aplicado SOMENTE no alerta 264** (Atenção, REN-030, lixeira 22, organização FHO; última leitura 30 %, limite de fechamento 65 %): `resolvido_em` = instante da execução (2026-11-23 15:46:33 -03, nunca o horário da leitura), `motivo_resolucao = 'manual'`, `updated_at` = mesmo instante; `aberto_em`, `reconhecido_em`, `valor_disparo` e `leitura_abertura_id` preservados. Os 7 alertas B seguem abertos (REN-002 ×2, REN-003, REN-004 ×2, REN-005, REN-011); alertas abertos 8 → 7. Leituras, coletas, instalações, dispositivos (inclusive `ultimo_contato_em`: a REN-030 segue offline), usuários, organizações, lixeiras e os outros 263 alertas ficaram idênticos (md5 por tabela antes e depois). Backup: `RenVia-backups/renvia_2026-11-23_1546_antes-reconciliacao-alerta-264.dump` (SHA-256 `7080d678be35fa08106bbc01d880401bc44dbc589faeeaaccce5f51ced7d0acf`, ao lado em `.sha256` e `.lista.txt`). Auditoria: `backend/storage/app/private/reconciliacao-alertas-20261123-184633.json` (privado, ignorado pelo Git, sem credenciais). **`motivo_resolucao = 'manual'` passou a significar REGULARIZAÇÃO ADMINISTRATIVA:** nenhuma rota, serviço ou tela resolve alerta à mão, então o único uso é esta manutenção; no frontend aparece como "Regularizado por manutenção, sem nova medição nem coleta" (`rotuloMotivo`). Se um dia existir resolução manual de verdade, `manual` deixa de bastar para distinguir e exige um motivo novo (mudança de schema, começando pelo script SQL `07_alertas.sql`). Sem migration, sem leitura criada, sem coleta tocada.

35. Ocupação operacional após coleta, real e simulada (§16) — implementada, aguardando aprovação. **Alternativa A, sem migration, sem leitura nova, sem consulta extra** (a listagem segue com 7). Campo aditivo `ocupacao_operacional: {valor_pct, base, referencia_em}` em `GET /lixeiras` e `GET /lixeiras/{id}` (e no item do simulador), calculado em `ConsultaLixeiras::ocupacaoOperacional()` e montado por `LixeiraJson`: `medicao` (sem coleta, ou coleta NÃO estritamente posterior; **empate = medição**), `coleta_simulada` (coleta estritamente posterior numa lixeira SIMULADA: **0 %, derivado da coleta, nunca uma medição do HC-SR04**), `anterior_a_coleta` (idem em lixeira REAL ou sem dispositivo: `valor_pct = null`, **não confirmada**, aguarda nova leitura do ESP32) e `sem_leitura` (null). **Simulada = os DOIS dispositivos envolvidos são simulados** (o da última medição e o instalado agora): se qualquer um é real, ou não há dispositivo, nunca vira 0 %. Comparação em **microssegundos** no backend (a saída trunca para ms, então o cliente não pode comparar). Vale também para as coletas simuladas JÁ gravadas (derivado, nada alterado no banco): na base `renvia` de 23/11/2026 atingiria REN-008, REN-017 e a REN-001 da Organização Teste. **A coleta não cria leitura, não toca `ultimo_contato_em` e não deixa o dispositivo online**; alertas continuam encerrados pela coleta (motivo `coleta`) e a fronteira da Etapa 34 não mudou. **Quatro coisas distintas, que a tela nunca mistura:** última leitura do sensor, ocupação operacional, estado (alertas abertos) e conectividade. **`ocupacao_antes` da coleta** (Cenário F) = ocupação OPERACIONAL antes dela: se já há coleta anterior a esta e posterior à última medição, numa lixeira simulada grava `0` (e `peso_antes_kg` nulo), numa REAL é recusada com **422 `sem_medicao_apos_coleta`** (coluna NOT NULL, dado não se inventa); coletas históricas não são reinterpretadas. **Limitação provisória do MVP (decisão da equipe, Etapa 35):** uma segunda coleta numa lixeira REAL sem nova medição depois da anterior é recusada (422 `sem_medicao_apos_coleta`), para não inventar um valor em `ocupacao_antes` (coluna NOT NULL). Mensagem ao usuário: é necessária uma nova medição do dispositivo após a coleta anterior. **Evolução futura (NÃO feita, exigiria migration, começando pelo script SQL `09_coletas.sql`):** permitir `ocupacao_antes` nulo para registrar coletas físicas mesmo com o sensor offline. Coleta com horário até 5 min à frente conta como posterior; o simulador segue recusando leitura até o relógio passar da coleta (Etapa 34). **Frontend:** `features/lixeiras/ocupacao.ts` (`visaoOcupacao`) só traduz o campo do servidor (nenhuma comparação de datas na tela; substitui `coletaPosterior.ts` da Etapa 33); `componentes/OcupacaoOperacional.tsx` (`RotuloOcupacao`, `AvisoOcupacao`) substitui `AvisoColeta.tsx`. Simulada: "0 % · Esvaziada por coleta simulada" + "Última medição antes da coleta: 98%". Real: "Ocupação aguardando confirmação" (sem número) + a última medição; "Normal" explicado como "sem alertas abertos". Listagem, ordenação, detalhe (medidor, esquema 2D sem enchimento/feixe/distância inventados, cartão de última leitura), mapa (pino "0" ou "?", resumo), simulador (mostra a ocupação operacional e leva ao painel de coletas existente) e painel de coletas. O gráfico só tem medições (nota); marcador de coleta no gráfico NÃO foi feito (exigiria o histórico de coletas por período, hoje sem filtro de data). Banco `renvia` não modificado. Contrato: `contrato-consultas.md` §3 e §4; `contrato-administracao.md` (coleta).

36. Prioridades do mapa em UMA lista (§16) — implementada, aguardando aprovação. **Só frontend** (`features/mapa/`); banco, schema, Views, Laravel, contratos, alertas e simulador não foram tocados. A fila deixa de se dividir em "Precisam de coleta" e "Precisam de verificação": **"Prioridades de coleta — X lixeiras"**, com todas as lixeiras de alerta aberto de atenção ou crítico (uma entrada por lixeira, mesmo com os dois abertos), online ou offline. **Ordem:** maior ocupação OPERACIONAL (`ocupacao_operacional.valor_pct`, Etapa 35, via `visaoOcupacao`/`valorOperacional`; não mais `ultima_leitura.ocupacao_pct`), depois alerta aberto mais antigo, código (natural) e id; sem valor numérico (aguardando confirmação, sem leitura) vai por último, nunca como 0 %. **Elegibilidade inalterada:** só vem do alerta aberto informado pelo Laravel, nunca do percentual (a histerese mantém alerta aberto abaixo do limiar). **Conectividade** continua em cada cartão e só ganha o aviso curto "A ocupação pode estar desatualizada" quando offline, nunca comunicou ou sem dispositivo (`semComunicacaoRecente`, que substitui `grupoDe`/`precisaVerificar`/`GrupoFila`/`dividirFila`); "Traçar ligação" tem um rótulo só e a mais prioritária da ligação é o primeiro da lista (`destinoPrioritario`). Vazio: uma mensagem, "Nenhuma lixeira precisa de coleta no momento." Marcadores, localizações, REAL/SIMULADO, seleção, enquadramento e a ligação indicativa (linha reta, Haversine, sem roteamento) não mudaram.

37. Listagem de lixeiras sem avisos vermelhos de comunicação (§16) — implementada, aguardando aprovação. **Só apresentação, só `/lixeiras`** (backend, banco, Views, API, regra online/offline, alertas e ocupação operacional intactos). Removidos: o banner geral "N lixeiras em alerta estão sem comunicação" (`PainelSituacao`; o painel segue dizendo "N lixeiras pedem atenção" etc.), o aviso "Sem comunicação: o nível real pode ser maior…" de cada cartão, o "nível pode ter subido" da tabela e o destaque vermelho extra (anel do cartão, fundo da linha), que sem a mensagem ficaria sem explicação. `Resumo.alertaSemComunicacao` saiu (ficou sem uso). **Mantidos:** Online/Offline por lixeira, contadores de comunicação, "Leitura há N dias", ocupação operacional, estado, alertas abertos, REAL/SIMULADO, busca, filtros, cartões/tabela e a ORDEM (substituída na Etapa 38: o antigo critério "alerta sem comunicação à frente dentro do mesmo estado" saiu, ver item 38; `emAlertaSemComunicacao` continua existindo e testado, mas não ordena mais). **Não mexidos de propósito:** os avisos curtos de ocupação desatualizada nas prioridades do mapa (Etapa 36) e o aviso do detalhe da lixeira, que impede tomar um valor histórico por medição atual.

38. Ordem "Prioridade" de `/lixeiras`: ocupação antes da conectividade (§16) — implementada, aguardando aprovação. **Decisão da equipe (28/11/2026), só frontend** (`features/lixeiras/apresentacao.ts`, `porPrioridade`; backend, banco, firmware, mapa e contratos não foram tocados). **Regra:** (1) estado: crítico → atenção → normal; (2) dentro do estado, maior ocupação OPERACIONAL (`ocupacao_operacional.valor_pct`, sem valor numérico por último, nunca como 0 %); (3) só com a MESMA ocupação, a lixeira sem comunicação (conectividade diferente de `online`) vem antes da online; (4) código em ordem natural; (5) id. Exemplo travado por teste: REN-030 (95 %, crítico, online) antes de REN-002 e REN-004 (94 %, crítico, offline). **Antes:** o grupo "crítico sem comunicação" vinha antes de "crítico online", então um crítico offline há 17 dias com 94 % passava um crítico online com 95 %. **Por quê mudou:** a ocupação mostrada de uma lixeira offline é a de antes do silêncio; a equipe decidiu que quem tem a maior ocupação conhecida vem primeiro, e a falta de comunicação aparece no selo Offline, em "Leitura há N dias" e no desempate. **Divergência que continua (mapa NÃO alterado):** a fila de prioridades do MAPA (Etapa 36, `mapa/prioridades.ts`) ordena por ocupação operacional, depois alerta aberto mais antigo, código e id: não usa o ESTADO nem a conectividade. Logo, as duas listas concordam que a ocupação supera a conectividade, mas `/lixeiras` põe o estado antes (crítico → atenção → normal) e desempata por comunicação, enquanto o mapa desempata pelo alerta mais antigo. Caso em que divergem: crítico aberto com 86 % (a histerese o mantém aberto até < 85 %) contra atenção com 89 %; `/lixeiras` põe o crítico primeiro, o mapa põe o de 89 %. Alinhar é decisão da equipe.

39. LEDs do ESP32 como estado da lixeira (§13, firmware 0.2.0) — implementada, aguardando validação física. **Contrato (aditivo, compatível em `/v1`):** a resposta 200 de `POST /telemetria` ganha `lixeira.estado` ∈ `normal` | `atencao` | `critico` (contrato-telemetria §5.6.1), o estado DERIVADO DOS ALERTAS ABERTOS (§12.1) da lixeira da instalação ativa do dispositivo autenticado, lido DEPOIS do commit por `TelemetriaService::estadoParaDispositivo()` (`AlertaService::situacao()`). **O campo é OMITIDO, nunca `normal`,** quando o lote só teve `rejeitada` (uma lixeira sem nenhuma leitura válida também é "normal" por derivação), quando a avaliação dos alertas falhou no lote (`TelemetriaService::processar()` agora devolve `alertas_avaliados`) ou quando a leitura do estado falhou (a resposta segue 200). Lote com `aceita` ou `duplicada` traz o estado atual. Sem schema, sem migration, sem frontend, sem mexer em alertas. **Firmware** (`estado_ocupacao.h`, regras puras com `static_assert`): verde = normal (GPIO17), amarelo = atenção (GPIO25), vermelho = crítico (GPIO4), um por vez; estado desconhecido, ausente, inválido ou EXPIRADO (3 × `intervalo_envio_s` sem nova confirmação) = todos apagados, nunca verde por padrão; falha de rede ou resposta que não seja 200 nunca vira `normal`; o boot começa sem estado (nada na NVS). O firmware NÃO recalcula ocupação, limiares nem histerese. Os LEDs deixam de indicar Wi-Fi e envio (OLED e serial seguem). Comando serial `l` = autoteste dos LEDs (não mede, não enfileira, não chama a API). Testes: `tests/Feature/Api/TelemetriaEstadoLixeiraTest.php`.

40. Leitor RFID MFRC522 no firmware, só diagnóstico (§10, §11.5; `firmware/README.md` §8.7) — implementada, aguardando validação física. **Só firmware 0.2.0** (versão mantida): módulos `leitor_rfid.*` e `rfid_regras.h`, biblioteca `miguelbalboa/MFRC522@1.4.12`, pinos do relatório de hardware (SS 5, RST 14, SCK 18, MISO 19, MOSI 23; `static_assert` em `config.h` contra colisão e pino reservado). O UID de um cartão aparece SÓ no monitor serial: **não é enviado, enfileirado, mostrado na OLED nem guardado, não vira evento `rfid_lido` nem coleta, e NÃO autentica ninguém** (é um número de série copiável). Leitor opcional (ausente = o firmware segue igual; nova sondagem a cada 30 s). Sem mudança de contrato, backend, frontend ou banco: a decisão de ligar o RFID ao registro de coletas (contrato-telemetria §6, §15.3 e §15.6 sobre o UID ser dado pessoal; `coletas.origem = 'rfid'` exige `tag_rfid_uid` e `evento_id`) fica para depois do primeiro teste físico. **Backend pronto na Etapa 41 (item 41); o envio do evento pelo firmware é o item 42 (flag LIGADA no código atual).**

41. Coleta por RFID, só backend (§11.5; contrato-telemetria §6.5.1; contrato-administracao §3.1) — implementada, aguardando aprovação. **Sem migration, sem schema, banco `renvia` intacto** (na entrega da etapa: nenhum vínculo executado, nenhuma coleta criada, 0 coletas `rfid`, 0 usuários com cartão. **Hoje o `renvia` tem 2 coletas `rfid` e 1 cartão vinculado, resultado do teste físico de 06/12/2026, item 42**). `POST /eventos` com `rfid_lido` e UID válido grava o evento e tenta a coleta na mesma transação, pelo núcleo compartilhado com a coleta manual (comportamento da manual preservado: `ColetasTest` e `UltimaColetaTest` intactos); resposta aditiva `coleta.resultado`. Comando `renvia:vincular-cartao` (simulação por padrão). `EventosApiTest::test_rfid_lido_e_so_registrado...` virou `..._de_cartao_nao_cadastrado_so_registra_o_evento` (agora também confere `coleta.resultado`). **Fora desta etapa (NÃO feito; o POST e o aviso na OLED são o item 42):** tela de vínculo de cartões, comando de remoção de cartão e a validação física. Os dois cartões de teste NÃO foram vinculados: o vínculo (um cartão a um operador autorizado, o outro sem cadastro para demonstrar a rejeição) é uma ação do usuário, em `renvia` só quando ele decidir. Validação ponta a ponta com hardware: instância do Laravel forçada ao `renvia_test` (nunca no `renvia`, porque coleta não tem DELETE).

42. Envio do evento `rfid_lido` pelo firmware (§11.5; contrato-telemetria §6.5.1; `firmware/README.md` §8.8) — implementada. **Estado em 07/12/2026: `RFID_COLETA_HABILITADA = true` em `config.h` (desde o commit `b8be1c6`); o texto desta etapa descreve a entrega original, com a flag em `false`. Validação física: teste isolado em 06/12/2026 num banco e API à parte (`renvia_fisico`, porta 8001, evidência em `RenVia-teste-fisico/evidencia_teste_rfid.txt`, fora do repositório), seguido de 2 coletas `rfid` registradas na REN-001 do banco `renvia` e 1 cartão vinculado. Não há registro em arquivo das mensagens da OLED e do serial, nem dos casos `duplicada`/`recusada` na placa.** **Só firmware 0.2.0** (versão mantida), sem alteração de backend (o corpo exato foi provado contra o Laravel real por `EventosRfidColetaTest::test_corpo_exato_enviado_pelo_firmware_0_2_0_registra_a_coleta`, em `renvia_test`), frontend, schema nem banco `renvia`. **`RFID_COLETA_HABILITADA = false` em `config.h` é o padrão entregue:** com ela desligada o RFID só lê e mostra o UID no serial, e o endereço `/api/v1/eventos`, o texto `rfid_lido` e o código de envio NÃO existem no binário (conferido no `firmware.bin`). Ligada, um cartão lido gera UM `POST /eventos` (`{"tipo":"rfid_lido","uptime_ms","uptime_envio_ms","payload":{"uid"}}`, mesmo token da telemetria, sem lixeira no corpo). **HTTP 201 NÃO é "coleta registrada":** só `coleta.resultado = registrada` é; 201 sem resultado ou com valor desconhecido = "resposta inesperada" (incerto). Cada resultado tem texto próprio no serial e na OLED (sem UID, token nem dado pessoal). Antirrepetição (leitor lê o cartão parado uma vez; mesmo UID em 10 s ignorado; um slot pendente; o servidor dedupa a 60 s), 7 s entre QUAISQUER requisições (balde de 10/min compartilhado com a telemetria, `static_assert`), telemetria primeiro (evento espera se há fila ou espera de backoff), cartão pendente descartado após 20 s, **sem reenvio automático** (eventos não têm idempotência; timeout = resultado incerto) e 15 s de espera depois de qualquer falha. O POST bloqueia o `loop()` por até ~9 s. LEDs continuam exclusivamente o estado do Laravel. Regras puras em `coleta_rfid_regras.h` (conferidas por `static_assert`); orquestração em `coleta_rfid.*`; `ClienteApi::enviarEventoRfid`; `TelaOled::mostrarAviso`. **Não feito:** habilitar a flag, upload, vínculo de cartões e validação física (roteiro passos 27 a 34, só com Laravel forçado ao `renvia_test`). RAM 15,8 % (51.804 B) e Flash 66,5 % (871.781 B) com a flag desligada; 51.876 B e 879.677 B com ela ligada.

43. Ocupação na OLED do ESP32 (§13, §15 item 39; contrato-telemetria §5.6.1; `firmware/README.md` §8.6) — implementada, aguardando validação física. **A OLED mostra `Ocup.: 59%` no lugar de `Dist.: 118 mm`.** O firmware NÃO calcula ocupação: a resposta 200 de `POST /telemetria` ganhou, ADITIVAMENTE, `lixeira.ocupacao_pct`, a MESMA ocupação operacional do dashboard (`ConsultaLixeiras::ocupacaoOperacional()`, Etapa 35, chamada por `TelemetriaService::ocupacaoParaDispositivo()` depois do commit): inteiro 0 a 100 quando confirmada; **`null` explícito** quando desconhecida agora (lixeira sem leitura, ou coleta posterior à última medição numa lixeira REAL: nada de 0 % inventado); **chave omitida** só se a leitura do banco falhou (a resposta segue 200). É independente de `lixeira.estado` (o objeto `lixeira` pode trazer só um dos dois). Sem schema, sem migration, sem frontend, sem mexer em alertas; a distância bruta continua sendo enviada e gravada como antes e a calibração da REN-001 não foi tocada. **Firmware 0.2.0** (versão mantida): regras puras em `ocupacao_regras.h` com `static_assert` (só inteiro JSON de 0 a 100 vale; `null`, texto, decimal e fora da faixa viram `--%`; vale 3 × `intervalo_envio_s`, o mesmo prazo dos LEDs; a cada boot começa em `--%`), leitura em `cliente_api.cpp` (chave ausente = nada muda; chave presente = adota ou apaga), tela em `tela_oled.*` (rótulo `Ocup.`, valor `59%` ou `--%`, layout 128×64 travado por `static_assert`, inclusive `100%`). Temperatura, Wi-Fi, situação do envio, versão, LEDs e RFID não mudaram; o `[STATUS]` do serial ganhou `ocup=`. Testes: `tests/Feature/Api/TelemetriaOcupacaoLixeiraTest.php` (novo) e ajustes em `TelemetriaEstadoLixeiraTest`/`TelemetriaApiTest` (o objeto `lixeira` agora traz `ocupacao_pct`; "sem estado" passou a significar `estado` ausente, não `lixeira` ausente). **Não feito:** upload e validação física (a tela só mostra um número depois do primeiro 200 com o campo; antes disso mostra `--%`). **Atualização (07/12/2026):** o firmware 0.2.0 já foi gravado e envia telemetria (o ESP32-001 reporta 0.2.0 no banco); a `Ocup.` em % na OLED não tem captura nem registro de observação em arquivo (só relato da equipe).

**Pendências da Etapa 25 (decisões não tomadas):**
- **RESOLVIDO (ajuste final, 12/11/2026): a listagem `GET /lixeiras` agora traz `latitude` e `longitude`** (`LixeiraJson::resumo`, mesmos números do detalhe, contrato `contrato-consultas.md` §3, tipo `LixeiraResumo`). O mapa lê o ponto da própria listagem (`localizacoesDe`/`useLocalizacoes` em `features/mapa/consulta.ts`, sem consulta nenhuma): ao abrir, 2 requisições (listagem + alertas) em vez de 22 (listagem + 20 detalhes + alertas). Medido contra clone isolado em `php -S` de uma thread: ~0,3 s (mediana de 6 listagens) contra ~9 s (lista + 20 detalhes em sequência). O número de consultas SQL da listagem continua 6. Item da listagem sem coordenadas numéricas = localização DESCONHECIDA (aviso), nunca (0, 0). Salvar uma localização invalida `['lixeiras']` e o marcador vem da listagem atualizada. Travado por `LixeirasListagemTest` e `Mapa.test.tsx` ("ZERO de detalhe").
- **Coordenadas do banco `renvia` são de seed e não representam lugar nenhum:** REN-002 a REN-020 vieram do comando `renvia:provisionar-simulados`, removido na Etapa 32 (grade determinística de 0,0005° ao redor de (0, 0): latitude entre 0,0005 e 0,0020 e longitude entre 0,0005 e 0,0025, a ~55 m umas das outras, no Golfo da Guiné) e só a REN-001 (dispositivo real) está em (0, 0) = "sem localização". O comando não reescrevia coordenadas já editadas. **Atualizado em 12/11/2026:** as 19 simuladas (REN-002 a REN-020) foram posicionadas no campus da FHO em Araras-SP como cenário HIPOTÉTICO de demonstração (pontos de blocos, restaurante e cantinas a partir de dados públicos do OpenStreetMap; REN-020 na região do Bloco A), pelo seletor do React com Admin, via `PATCH /lixeiras/{id}`; a REN-001 segue em (0, 0). São posições ilustrativas, não instalações físicas: os registros continuam `[SIMULADA]`. Espaçamento mínimo de ~49 m para os marcadores não se tocarem no zoom padrão. Cópias do banco anteriores a essa data (como a entregue ao colega em 12/11) ainda têm as coordenadas de seed.
- **Ponto de partida do seletor por NOME da organização** (`referenciaInicial`: nome com "FHO"/"Fundação Hermínio Ometto" → campus de Araras). É heurística de apresentação, só o enquadramento inicial; o dado correto seria um campo de coordenada na organização (mudança de schema, não feita).
- **Verificação:** Vitest 272 → 497 (553 depois do ajuste final; Laravel 678); o navegador foi exercitado contra um CLONE isolado (`renvia_verif`, já removido) com um roteador que força o banco; a persistência no `renvia` NÃO foi exercitada.

**Pendência (Etapa 24, não alterada de propósito):** com a ORGANIZAÇÃO desativada, os dispositivos dela **continuam enviando telemetria** e tendo leituras aceitas: `AutenticarDispositivo` confere só `dispositivos.ativo`. Login e sessões dos usuários são bloqueados corretamente (`temAcessoAtivo`, `GarantirAcessoAtivo`). Correção proposta para etapa própria: responder 403 `organizacao_inativa` (ou equivalente) no middleware do dispositivo, decidindo antes o que acontece com a fila store-and-forward do ESP32. **Banco `renvia`:** a migration da Etapa 24 já está aplicada (§6.5). **Demonstração do isolamento:** proposta de segunda organização fictícia no relatório da Etapa 24, ainda não executada.

**Pendência (Etapa 19):** `/alertas` filtrado por `situacao=resolvido` ou sem filtro faz Seq Scan. Aceitável abaixo de alguns milhares de linhas (hoje 244 e 0,3 ms). **Gatilho:** quando `alertas` passar de alguns milhares de linhas, ou quando a resposta de `/alertas` sem filtro passar a ser perceptível, avaliar índice em `(aberto_em DESC)` ou `(lixeira_id, aberto_em DESC)`. É mudança de schema: começa pelo script SQL (`database/07_alertas.sql`) e só depois a migration, com `validar_schema.sh` passando (§6.1, §6.5). Não fazer agora está certo; sem este registro virava descoberta tardia.

As etapas seguintes serão definidas conforme o projeto avançar.

**Pendente antes da apresentação:** script manual em `backend/scripts/` que dispare duas requisições de telemetria em paralelo (mesmo lote) contra `renvia_test`, para verificar empiricamente o lock do §10.3 (cada chave `aceita` uma única vez, a outra requisição recebe `duplicada`).
Trabalhamos uma etapa por vez.

## 16. Frontend (Etapa 21)

`frontend/`, criado do zero (o protótipo mockado anterior NÃO é reaproveitado; só os SVGs da marca vieram do commit 4e45cab). Detalhe em `frontend/README.md`.

- **Stack:** React 19, Vite 8, TypeScript 7, Tailwind 4 + shadcn/ui (base Radix, componentes copiados em `src/components/ui/`), TanStack Query 5, React Router 8, lucide-react, sonner. Fontes self-hosted (`@fontsource-variable`): Bricolage Grotesque (títulos) e Inter (interface, numerais tabulares). Sem axios: `fetch` num cliente único (`src/api/cliente.ts`).
- **Proxy do Vite** para `/api` e `/sanctum` → `http://127.0.0.1:8000`: mesma origem, sem CORS. O alvo é 127.0.0.1 porque o Node resolve `localhost` para ::1 primeiro (este salto é servidor → servidor; o cookie não passa por ele). `strictPort: true` na 5173: em outra porta o login daria 403 (`SANCTUM_STATEFUL_DOMAINS`). Abrir SEMPRE em `http://localhost:5173`.
- **Sessão:** só o cookie HttpOnly; NADA em localStorage/sessionStorage. `GET /auth/me` no boot decide (200 sessão, 401 login). Logout limpa o cache do TanStack Query; login também (nenhum dado de outra organização sobrevive).
- **Erros:** decisão por status + `erro.codigo`, nunca pelo texto. 401 `nao_autenticado` em qualquer consulta → sessão `null` → login (`src/app/query-client.ts`); 419 → renova CSRF e repete uma vez (`cliente.ts`); 429 → `Retry-After`.
- **Tipos** (`src/api/tipos.ts`) escritos a partir dos contratos, com todo `| null` que o contrato declara. Ao mudar um contrato, mudar o tipo.
- **Identidade:** cromo (sidebar, cabeçalho, rodapé) em verde profundo `#0B3D2C`; conteúdo em sálvia clara `#F4F7F4`; roxo `#9B2FE8` SÓ no CTA (variante `cta` do Button) e na navegação ativa; `primary` do shadcn = verde. Status como PREENCHIMENTO com texto escuro (contraste AA), nunca como cor de texto. Tokens em `src/index.css`. Dois temas, claro e escuro (Etapa 26, abaixo). O `@custom-variant dark` prende o `dark:` à classe `.dark`; sem ele o Windows em modo escuro ativava estilos `dark:` dos componentes pela metade (a causa do login cinza da Etapa 21).
- **Modelo mental que a UI não pode perder:** estado (alertas) e conectividade (`ultimo_contato_em`) são dimensões INDEPENDENTES; "em alerta + sem comunicação" é o caso mais grave, mas desde a Etapa 37 não tem banner vermelho (ver §15, item 37) e, desde a Etapa 38, a conectividade NÃO supera a ocupação na ordem "Prioridade" da listagem (§15, item 38): ela continua visível no selo Offline e só desempata ocupação igual. Origem real × simulado pela FORMA (selo sólido × selo e borda tracejados), não só pela cor. `ultima_leitura: null` → "Sem leitura", nunca 0 %. Superadmin com `organizacao: null` → "Administração institucional" (Etapa 24; antes "Todas as organizações"). Com os dispositivos calados, "nenhum alerta" aparece como aviso neutro (estado da última leitura conhecida), não como "tudo em ordem".
- **Listagem:** carrega todas as lixeiras (`por_pagina=100`, até 20 páginas) e filtra/busca/ordena no cliente, porque a API não tem busca textual e o resumo precisa do conjunto inteiro. Filtros na URL. Atualização automática a cada 30 s. **Gatilho:** acima de algumas centenas de lixeiras, passar a usar os filtros `estado`/`origem`/`ativo` do servidor.
- **Navegação** por papel em `src/components/layout/navegacao.ts`; telas futuras aparecem desabilitadas ("em breve").

**Etapa 22 (monitoramento):**
- **Rotas por chunk** (`lazy` do React Router). O Recharts (~108 kB gzip) só é baixado dentro do detalhe da lixeira (`React.lazy` em `PainelHistorico`).
- **Gráfico** (`features/lixeiras/historico/`): `GET /lixeiras/{id}/leituras` com `ordem=asc`, `por_pagina=500`, via `experimental_streamedQuery` do TanStack (a 1ª página já desenha; progresso = páginas lidas ÷ `ultima_pagina`; trocar de período cancela pelo `signal`). Eixo X = `medido_em`; lacunas maiores que 3 × `intervalo_envio_s` QUEBRAM a linha (nada de interpolar ou preencher com zero); real e simulado são séries separadas (simulado tracejado). Limiares vêm de `lixeira.limiares`. **Sem animação acima de 300 pontos** (o Recharts trava a aba com ~2 mil pontos tracejados animados) e o gráfico é `memo`: nenhum relógio que re-renderiza a cada segundo pode viver acima dele.
- **Alertas** (`features/alertas/`): todas as consultas sob `['alertas', …]`; o contador da sidebar usa `GET /alertas?situacao=aberto`. **Reconhecer ≠ resolver**: a mutação só invalida o cache, nunca edita o alerta; a UI mostra "Aberto" e "Reconhecido" como dimensões separadas.
- **Coletas** (`features/coletas/`): o servidor resolve os alertas abertos até `ocorrida_em` (`ColetaService`); a tela avisa antes e só afirma depois o que o servidor confirmou (compara os abertos antes e depois). `200` = deduplicação (60 s), não erro; `422 sem_leitura` é explicado.
- **Testes:** Vitest (`npm test`), sem rede e sem banco (`fetch` simulado em `src/test/`).

**Etapa 23 (administração):**
- **Erros** (`src/api/erros.ts`, único ponto): refletem a ordem do backend, papel (403) → validação (422) → scope (404) → Policy (403) → regra (409). 403 NUNCA mostra erro de campo; 404 tem uma mensagem só (não existe = de outra organização); 422 de id do corpo é igual para inexistente e de outra organização; 409 é decidido por `erro.codigo` e vira orientação.
- **Dispositivo simulado (16/11/2026):** a criação não mostra token nem a confirmação "Guardei o token"; abre `DispositivoSimuladoCriado` (confirmação simples, fecha com Esc, com os próximos passos: instalar em uma lixeira e abrir o Simulador manual). Se a resposta trouxer `token` mesmo assim, ele vai SEMPRE ao `ModalToken` (nunca se descarta um segredo emitido). No menu do simulado não há ação de token (a antiga "Gerar token para o simulador Python…" foi removida na Etapa 32); no real continua "Rotacionar token…". O fluxo do real não mudou.
- **Token do dispositivo:** vem só na resposta de criar (real) e de rotacionar. NÃO passa por `useMutation` (o cache de mutações o reteria): `useEmissaoDeToken` entrega o segredo a um `useState` local da página, o `ModalToken` só o monta enquanto há token (Esc e clique fora não fecham) e zerar o estado o apaga. Testado: nem cache de consultas, nem de mutações, nem storage, nem URL.
- **Geometria travada:** `altura_util_mm` e `zona_morta_mm` aparecem desabilitados, com explicação, quando a lixeira tem leituras (`ultima_leitura != null`). Não há rota nem tela para apagar leituras (de propósito).
- **Papéis:** `permissoes.ts` decide o que OFERECER (esconder não é autorização); `ExigePapel` protege a URL. Superadmin nunca é atribuível (`PAPEIS_ATRIBUIVEIS`); regra do último admin e de superadmin/próprio usuário em `usuarios/regras.ts`.
- **Mutações administrativas** (`useAcaoAdm`): invalidam, não editam o cache. Corpo de PATCH só com o que mudou. Números vão como número JSON.
- **Coleta com alertas abertos a encerrar** pede confirmação nomeando quantos e quais; sem alerta, fluxo direto.

**Etapa 24 (superadmin institucional e primeiro acesso):**
- **Shell pelo PAPEL** (`navegacaoPara`), nunca por `organizacao: null`: superadmin → menu institucional (só Organizações; sem o item Alertas, o contador da sidebar nem é montado); admin e operador → menu organizacional, igual ao de antes. `/` decide a tela inicial pelo papel (`inicioDoPapel`).
- **Guardas de rota** (`features/auth/guardas.tsx`, decidem o que MONTAR): `ExigeSenhaDefinida` (pendente → `/primeiro-acesso`, sem shell), `SomenteComSenhaPendente`, `SomenteOrganizacional` (superadmin em URL operacional vê explicação e a tela não é montada: nenhuma consulta sai). Testado com o ROTEADOR REAL (`app/rotas.test.tsx`, árvore exportada como `ROTAS`).
- **`senha_pendente` centralizado** em `app/query-client.ts`: qualquer consulta ou mutação com 403 `senha_pendente` marca a sessão como pendente (sem toast de acesso negado) e as guardas levam ao primeiro acesso. `api/erros.ts` tem a classe `senha_pendente`.
- **Segredos de uso único:** `components/credencial/ModalSegredoUnico` + `api/emissaoDeSegredo.ts` servem ao token do ESP32 (`ModalToken`) e à senha temporária (`ModalSenhaTemporaria`). Nada de `useMutation` para quem devolve segredo; testado: nem cache de consultas, nem de mutações, nem storage, nem URL. A troca da própria senha (`useTrocaDaPropriaSenha`) também não usa `useMutation`.
- **Formulários:** cadastro de usuário sem senha e sem organização; redefinição = confirmação + senha temporária; lixeira e dispositivo sem seletor de organização (`organizacao_id` nunca vai no corpo). Organizações mostram a situação administrativa e as ações do administrador inicial conforme ela.
- **Telas novas:** `/primeiro-acesso` ("Crie sua senha pessoal", layout do login, com logout) e `/minha-senha` (troca voluntária, no menu do usuário).
- **Etapa 27:** `/primeiro-acesso` pede SÓ nova senha e confirmação (`useTrocaDaPropriaSenha('primeiro_acesso')` → `PUT /auth/primeiro-acesso`, corpo montado campo a campo); `/minha-senha` (`'voluntaria'`) continua pedindo a senha atual (`PUT /auth/senha`). Validação local: 8+ caracteres e confirmação; "diferente da temporária" é só do servidor (422 em `password`). 409 `primeiro_acesso_concluido` relê a sessão e as guardas levam ao início do papel.


**Etapa 25 (mapa, esquema 2D e fila de prioridades):**
- **Mapa** (`features/mapa/`, rota `/mapa`, só papéis organizacionais; superadmin cai na explicação e nenhuma consulta sai). Leaflet 1.9.4 + react-leaflet 5, OpenStreetMap com atribuição visível, sem chave, sem pré-carregamento em massa nem cache offline. **Leaflet só nos chunks lazy** (`SeletorLocalizacao-*.js`, ~49 kB gzip, compartilhado por `/mapa` e pelo diálogo de localização); `index-*.js` e o detalhe da lixeira não o carregam (verificado no build).
- **O par EXATO (0, 0) é a sentinela "localização não cadastrada"** (`localizacao.ts`: `ehSentinelaSemLocalizacao`): sem marcador, a lixeira vai para a lista "Lixeiras sem localização". Um eixo zero com o outro diferente é localização válida. Zero marcadores é um estado normal (mensagem própria, não erro). Três estados por lixeira: localizada / sem_localizacao / desconhecida (o detalhe ainda carrega ou falhou: nunca tratar como "sem localização").
- **Marcador:** estado = forma + cor (círculo / quadrado / octógono), ocupação no centro ("–" sem leitura, nunca 0 %), origem = anel (sólido real, tracejado simulado), conectividade = selinho no canto; o rótulo completo vai em texto dentro do marcador (`REN-001 · Crítico · 95 % · Offline · Real`). Nunca só cor. Reenquadra só quando o CONJUNTO de pontos muda (assinatura), não a cada atualização de 30 s.
- **Tiles:** só `tileerror` reais contam; 4 seguidos → aviso "Mapa base indisponível" (tile lento não dispara nada), zerado por qualquer tile carregado ou pelo evento `online`; marcadores, filtros e fila seguem funcionando (`useSaudeDosTiles.ts`).
- **Localização pelo admin** (`SeletorLocalizacao`, diálogo): clique, arraste ou digitação; **nada é gravado sem "Salvar localização"** (sem autosave); corpo do PATCH = SÓ `{latitude, longitude}` como números; (0, 0) e mais de 6 casas são recusados (nunca arredondados em silêncio). Operador não vê nenhum botão de editar (testado no mapa e no detalhe). O diálogo fecha quando o servidor responde (`aguardarAtualizacao: false` em `useAcaoAdm`), sem esperar o refetch dos N detalhes.
- **Fila de prioridades** (`prioridades.ts`, `montarFila`; **desde a Etapa 36 é UMA lista**, sem os dois grupos descritos aqui, §15 item 36): UMA entrada por lixeira (crítico + atenção abertos da mesma lixeira = uma entrada crítica com os dois alertas); dois grupos (coleta × verificação, mesma regra `precisaVerificar`) e, em cada um, maior ocupação, depois alerta mais antigo (`aberto_em`), código e id (**Etapa 31**; a ordem original da Etapa 25, crítico antes de atenção, foi substituída); resolvidos fora; lê TODAS as páginas de `GET /alertas?situacao=aberto`. **Prioridade (alertas), conectividade (`ultimo_contato_em`) e atualidade da medição (`medido_em`, nunca `recebido_em`) são dimensões separadas:** lixeira offline com alerta aberto continua na fila e é marcada "precisa verificação" (a ocupação mostrada é a de antes do silêncio, nunca apresentada como atual). REAL/SIMULADO explícito ("dados simulados: não é uma demanda física confirmada"). É ordem de leitura, não rota nem ETA. Sem alerta aberto: mensagem própria, nenhum alerta inventado.
- **Esquema 2D** (`lixeiras/detalhe/geometria2d.ts` + `componentes/VisualizacaoLixeira.tsx`, seção "Como a ocupação é medida"): corte lateral que MOSTRA o HC-SR04 medindo a distância até a superfície. **O Laravel calcula a ocupação; o desenho só a representa:** a altura do preenchimento vem de `ocupacao_pct`, a distância bruta é exibida como recebida e NÃO move o desenho; fora da faixa útil (`alem_do_fundo` / `na_zona_morta`) o esquema avisa em vez de ajustar. Sem leitura: "Sem leitura" (nunca 0 %). Geometria inválida: "Geometria insuficiente", sem superfície inventada. Proporcional à `altura_util_mm` (REN-001 260 mm e REN-016 520 mm não se desenham iguais). `prefers-reduced-motion` desliga transição e onda. Texto obrigatório: a ocupação é estimada pela ALTURA, não necessariamente pelo volume; representação esquemática (CF10 afunilada).
- **Responsivo:** verificado em 375, 768 e desktop (sem rolagem horizontal). Abaixo de `lg` a legenda vai depois da fila (`contents` + `order`), e os filtros ocupam linha própria até `lg`.

**Etapa 26 (temas claro e escuro):**
- **Regra definitiva (decisão da equipe):** só existem Claro e Escuro; NÃO existe "Sistema". Sem escolha salva, ou com escolha inválida/corrompida = **claro**. O RenVia NÃO acompanha o tema do Windows; o seletor manual sempre vale. Nada no código lê `prefers-color-scheme` (travado por `src/test/tema.arquitetura.test.ts`). Não reativar o suporte automático.
- **Uma fonte de verdade: a classe `dark` no `<html>`**, aplicada só por `src/lib/tema.ts` (`definirTema`, `sincronizarTema`, hook `useTema` com `useSyncExternalStore`, sem Provider). O CSS troca as variáveis (`:root` = claro, `.dark` = escuro, em `src/index.css`) e o `color-scheme` dos controles nativos (`light` em `:root`, `dark` em `.dark`). Portais herdam por estarem dentro do `<html>`. Sem biblioteca de tema.
- **Causa do problema da Etapa 21:** o `dark:` do Tailwind 4 vale sob `prefers-color-scheme` por padrão; componentes shadcn (`dark:bg-input/30` do Input, etc.) escureciam sozinhos com o Windows em modo escuro. A Etapa 21 fixou o claro e deixou o `@custom-variant dark (&:is(.dark *))`; a Etapa 26 o ajustou para `(&:is(.dark, .dark *))` e removeu os `dark:` conflitantes dos componentes (`input`, `button`). Provado num Chrome à parte com o SO emulado em escuro (CDP): claro continua claro, campos brancos.
- **Persistência:** `localStorage`, chave `renvia:tema`, valores `claro` | `escuro`. É preferência do NAVEGADOR (não do usuário no banco; sobrevive a logout e a login de outra conta, nos três papéis). Armazenamento indisponível: vale só na aba, sem erro. Evento `storage` sincroniza abas. Isto não contradiz "nada em localStorage" da sessão (§16, Etapa 21): a sessão continua só no cookie HttpOnly.
- **Sem flash:** `<script>` síncrono no `index.html` (antes do script do app) aplica a classe e a cor da `<meta name="theme-color">`. É a MESMA regra de `lib/tema.ts` à mão; `src/lib/tema.inicial.test.ts` executa o script e confere a concordância (chave, valor, cor da barra). Se mudar a chave ou os valores, mude nos dois.
- **Tokens semânticos (nunca cor literal):** `bg-cromo`, `bg-solido`, `text-forte`, `text-marca-media`, `text-marca-suave`, `bg-tinta`, `bg-tinta-fraca`, `bg-campo`, `bg-overlay`, `ring-anel`, `text-roxo-texto`, `border-roxo-borda`, `text-atencao-fg` / `text-critico-fg` (texto sobre fundo TINGIDO `bg-status-*/15`; o texto sobre PREENCHIMENTO continua `text-status-*-texto`, escuro nos dois temas), `shadow-cartao*`. `bg-white`, `verde-50/100/800/900`, hexadecimais em TS/TSX e `var(--color-*)` no CSS do mapa são barrados pelo teste de arquitetura. **Cor nova = token em `:root` E em `.dark`** (teste confere paridade). `verde-700`, `verde-950`, `roxo*` ficam como constantes de marca.
- **Light = RenVia de antes, valor por valor** (só os nomes mudaram). Prova: snapshot de estilos computados (cor, fundo, bordas, sombra, preenchimento, traço, opacidade) por elemento, antes × depois, em login/lixeiras/detalhes (REN-001, REN-008, REN-020)/alertas/mapa/dispositivos/usuários/minha senha, via navegador real: diferenças só em ids gerados por `useId` e em estado de hover.
- **Estados continuam distinguíveis no Dark:** estado = forma + preenchimento (círculo/quadrado/octógono nos pinos; selos com ícone e texto), conectividade = selo próprio, origem = anel sólido × tracejado e selo REAL sólido × SIMULADO hachurado e tracejado. Os preenchimentos de status são os mesmos nos dois temas (texto escuro sobre preenchimento); só barras, ícones e textos sobre tinta têm versão escura.
- **Gráfico (Recharts) e esquema 2D (SVG):** as cores são `var(--grafico-*)` e `var(--esquema-*)` nos atributos; trocar o tema repinta sem re-render e sem reconstruir (testado: mesmo nó SVG, mesmos atributos). `geometria2d.ts`, consultas, períodos e dados intactos; o halo do rótulo da zona morta é `--esquema-halo`.
- **Mapa:** o mapa base (OSM) continua CLARO nos dois temas, sem filtro, tiles e política de carregamento intactos. Marcadores DENTRO do mapa não mudam (`mapa.css`: anel escuro e cortes brancos feitos para fundo claro); fora do mapa (legenda, resumo) no escuro o anel é claro e o corte tem a cor do cartão. Zoom e atribuição do Leaflet ganham estilo escuro. Mesmos 19 pontos, mesma fila, mesma sentinela (0, 0) (testado nos dois temas).
- **Contraste (WCAG 2.2 AA) travado por teste (Etapa 26.1 — Light refinado):** `src/test/contraste.test.ts` lê o `index.css` e mede, nos dois temas, 81 pares (texto 4,5:1; formas, bordas de campo, anéis de foco e gráficos 3:1), compondo transparências sobre o fundo real. **Não há mais pisos reduzidos para o claro** (`minClaro` foi removido). O que ficou sem par está listado com a justificativa no bloco "ISENÇÕES" de `src/test/contraste.ts` (componentes desabilitados, logotipos, redundâncias de texto, hairlines e hachuras decorativas). É auditoria de CONTRASTE apenas, não de conformidade WCAG completa.
- **Etapa 26.1 — o que mudou no Light (autorizado; o resto do Light continua igual ao de antes da Etapa 26):** (1) `--input` (borda de campo) `#CDD8D0` → `#80928A` (1,5:1 → 3,3:1 sobre o cartão, 3,0:1 sobre o fundo); o select de filtro de Alertas passou a usar `border-input`; o fundo do campo desabilitado é `bg-muted`. (2) Selos de estado ganham contorno interno de 1 px (`ring-1 ring-inset ring-selo-borda-*`, o tom escuro de cada estado, 3,8–5,2:1) sem mudar tamanho; no escuro o contorno tem a cor do preenchimento (nada muda). (3) Texto do cromo: títulos de seção do menu (`/45`) e rodapés (`/50`) → `text-white/55` (4,8:1; vale também no escuro). (4) "fora da faixa útil" do esquema 2D e o rótulo "Atenção" do gráfico usam texto âmbar `#9A5F00` (`--esquema-fora-texto`, `--grafico-atencao-texto`; 4,7–5,2:1; o âmbar da linha/borda não mudou). (5) Anéis de foco `ring-ring/50|60` → `ring-ring` cheio fora de `components/ui` (2,2:1 → 6,1:1), e o outline padrão `outline-ring/50` → `outline-ring`. (6) `text-muted-foreground/70|80` → cor cheia (11 px a 80 % dava 3,6:1). Regras que o teste de contraste não enxerga estão em `tema.arquitetura.test.ts` ("acessibilidade visual").
- **Controle:** `components/tema/SeletorDeTema.tsx` (radiogroup Claro/Escuro com ícones Lucide, uma parada de Tab, setas trocam, `aria-checked`, nome acessível), no cabeçalho do `AppShell` (todos os papéis) e no canto das telas de login e primeiro acesso (`sobre="conteudo"`). No escuro a moldura do conteúdo ganha uma borda fina (`dark:lg:border-*`) e a coluna de marca do login uma divisória, porque cromo e fundo são próximos.
- **Testes (Vitest):** `lib/tema.test.tsx`, `lib/tema.inicial.test.ts`, `components/tema/SeletorDeTema.test.tsx`, `test/tema.arquitetura.test.ts`, `test/contraste.test.ts`, `features/tema.componentes.test.tsx`, `app/tema.integracao.test.tsx`. `test/setup.ts` tira a classe `dark` a cada teste. Único teste antigo ajustado: `indicadores.test.tsx` (nome de classe `bg-verde-900` → `bg-solido`, mesmo comportamento). Os helpers de teste que leem arquivos usam `process.getBuiltinModule('node:fs')` (o Vitest roda com `css: false`, que esvazia até `?raw` de CSS, e o tsconfig do app não traz tipos do Node).
- **Pendências/limites:** sem transição animada ao trocar (de propósito, discreto e sem custo); o tema não é sincronizado entre dispositivos nem entre navegadores (é local); tiles do OSM não escurecem (decisão).

**Etapa 28 (cadastro de lixeiras simplificado):** `features/lixeiras/admin/` (`FormularioLixeira.tsx`, `modelos.ts`, `intervalo.ts`, `codigoSugerido.ts`) e `components/formulario/Recolhivel.tsx`.
- **O modelo do recipiente é só uma forma de PREENCHER três campos da entidade `lixeiras`** (`altura_util_mm`, `zona_morta_mm`, `volume_util_l`); a API continua recebendo os três números, nunca um "modelo". Pequeno 260/20/10, Médio 380/20/30, Grande 520/20/50 (mm/mm/L) são **configurações de REFERÊNCIA deste projeto** (as mesmas dos perfis hipotéticos com que as lixeiras simuladas foram criadas na Etapa 16, pelo comando `ProvisionarSimulados`, já removido), **não medidas padrão de mercado** para recipientes de 10, 30 e 50 L: por isso todo rótulo diz "(referência: 260 mm)" e o texto está na tela. Quem cadastra uma lixeira real precisa medir o recipiente e a posição do sensor ("Personalizado"). Não mover essas colunas para `instalacoes`.
- **Criação:** o modelo começa SEM escolha (nada decidido em silêncio) e é obrigatório. Sem localização: `latitude: 0, longitude: 0` (a sentinela, §16 Etapa 25), com o aviso "Localização não definida", sem coordenadas inventadas e sem geolocalização do navegador. Limiares 70/90/5 e intervalo 900 s são os padrões do SQL.
- **Edição (mesmo componente):** parte dos valores ATUAIS da lixeira; nunca reaplica Pequeno nem 70/90/5/900. O modelo exibido só é reconhecido quando os TRÊS valores batem exatamente (`modeloDe`); senão "Personalizado". Coordenadas não são editáveis no formulário e nunca entram no PATCH (que leva só o que mudou). Ao trocar de Personalizado para um modelo, as medidas personalizadas são guardadas e a tela avisa; escolher "Personalizado" de novo as devolve.
- **Intervalo:** a tela fala em MINUTOS (`15`), o estado guarda SEGUNDOS (`intervalo_envio_s`, a fonte da verdade). Aceita minuto decimal (0,5 = 30 s) e recusa o que não vira segundos inteiros (0,01) em vez de arredondar; um valor gravado que não é múltiplo de 60 (90 s → "1,5") é mostrado sem ser reenviado se não mexerem nele. É a frequência esperada de comunicação do dispositivo (contrato de telemetria §5.6) e a base do online/offline (§10.2).
- **Geometria bloqueada (409 `geometria_com_leituras`, proteção do backend intacta):** com leituras, o seletor e os campos altura/zona ficam desabilitados com o texto do CAMINHO: "A geometria está bloqueada porque esta lixeira já tem leituras. Para recalibrar, as leituras anteriores precisam ser removidas por quem administra o banco — é um procedimento excepcional." O RenVia NÃO tem tela, rota nem mecanismo de recalibração ou de limpeza, de propósito. Se o 409 vier mesmo assim (tela desatualizada), a mensagem é a mesma, a geometria (os três valores) volta ao gravado e trava, e o que mais foi digitado fica; nunca se repete o pedido recusado. O volume continua editável (o backend não o trava). Caso previsto: a REN-001 (260 mm é estimativa; a medida real sai com a lixeira montada, já com leituras de teste).
- **Código sugerido** (`proximoCodigo`): maior número do prefixo mais usado da lista JÁ carregada + 1 (nunca o tamanho da lista), sem endpoint novo. NÃO é reserva: duas pessoas veem o mesmo código e a segunda recebe o 422. Sem padrão reconhecível, o campo fica vazio.
- **Falha de rede na criação:** o erro vem de `descreverErro` (única fonte; a mensagem de `ErroConexao` agora diz "pode ter sido concluída mesmo sem resposta: confira a lista antes de tentar de novo"). Se a nova tentativa der 422 de código repetido depois de uma falha de conexão, a dica do campo explica que a lixeira provavelmente já foi criada.
- **Avançadas** (`Recolhivel`: botão com `aria-expanded`/`aria-controls`, painel `hidden`): recolhidas por padrão, com resumo visível; abrem sozinhas se houver erro nelas. Erros do servidor em campos escondidos (geometria de um modelo) aparecem na seção Recipiente, nunca são engolidos.

**Etapa 29 (localização opcional no cadastro):** `features/mapa/SeletorLocalizacao.tsx` e `features/lixeiras/admin/FormularioLixeira.tsx`.
- **Seleção ≠ persistência.** `SeletorLocalizacao` tem uma interface DISCRIMINADA (`PropsSeletor`): `modo: 'edicao'` (padrão; Dialog, lixeira existente, PATCH só com `latitude`/`longitude`, tudo como na Etapa 25) e `modo: 'selecao'` (PAINEL, sem id, sem PATCH e sem POST; só chama `aoConfirmar(par)`). Misturar os modos é erro de TIPO (`SeletorLocalizacao.tipos.test.tsx`, verificado pelo `tsc -b`). O bloco comum é `EscolhaDeCoordenadas` (mapa, campos, prévia, tiles); a validação é `lerPar` de sempre: faixas, 6 casas sem arredondar, (0,0) recusado. Sem restrição regional (multi-organização) e sem "coordenadas invertidas" por palpite.
- **Um único Dialog, painel no lugar do conteúdo.** "Definir agora" esconde o `<form>` (continua MONTADO, só `hidden`: nada reinicia) e mostra o painel; Esc e clique fora, no painel, só saem do painel (tratados em `FormularioLixeira`, que é dono do Dialog); "Cancelar" e "Fechar" continuam fechando o cadastro todo. Foco: no título do painel ao entrar, de volta ao rádio ou ao botão que abriu ao sair. "Voltar" descarta o rascunho do mapa e mantém o ponto já confirmado.
- **O que vai no POST depende do MODO no momento de criar:** "agora" com ponto confirmado → esse ponto; "depois" → (0, 0), nunca um ponto antigo guardado; "agora" sem ponto → erro, nunca (0, 0) por engano. O ponto confirmado só existe no estado do formulário até "Criar lixeira" (cancelar não persiste nada).
- **Leaflet sob demanda:** o formulário importa o seletor por `React.lazy`, só entra no painel quem escolhe "Definir agora" (build verificado no navegador: sem `SeletorLocalizacao-*.js` nem tiles ao abrir o cadastro; carregam ao entrar no painel). Nada no formulário importa o Leaflet de forma estática (só tipos), e o seletor não importa o formulário (sem ciclo). `FormularioLixeira.leaflet.test.tsx` conta as avaliações do módulo.
- **Edição:** sem as duas opções; mostra a localização atual (ou "não definida") e nunca envia coordenadas; alterar continua sendo o seletor de edição da Etapa 25 (detalhe, mapa, lista sem localização).
- **Nome acessível do mapa:** o `MapContainer` não repassa `aria-*`; o `role="group"` e o `aria-label` entram pelo contêiner do Leaflet (corrige o nome que o código antigo declarava e nunca chegava ao DOM).
- **Avisos de geometria:** modelo predefinido mantém a nota discreta; Personalizado tem UM aviso só (conferir as medidas + bloqueio depois das leituras).

**Etapa 30 (simulador manual):** `features/simulacao/` (`SimulacaoPage`, `ControleDeOcupacao`, `SituacaoDosAlertas`, `consulta.ts`, `ocupacao.ts`; a `ProgressoDoDebounce` e o `progresso.ts` saíram na Etapa 34), rota `/simulacao` e item "Simulador" no menu, SÓ do admin (`ExigePapel` + `SomenteOrganizacional`; superadmin e operador não montam a tela nem consultam).
- O corpo do POST é SÓ `{ ocupacao_pct }`. A ocupação é a PEDIDA (rotulada assim), nunca o estado: o estado e a situação dos alertas vêm do Laravel (`alertas.estado` e o Aberto/Fechado de cada nível, com os limites de abertura e de fechamento e a explicação da histerese em texto, sem depender de cor; a tela nunca deriva o estado da ocupação pedida). Até a Etapa 33 mostrava "faltam N leituras seguidas"; desde a Etapa 34 uma leitura válida muda o alerta na hora. Resultado com Pedida, Gravada e Distância, e aviso "Ocupação aproximada" quando `exata = false`. Dados SIMULADOS identificados (selo de origem, banner, "simulada" no resultado).
- Sem lixeira elegível, a tela diz exatamente: "Não há lixeiras com dispositivos simulados ativos. Cadastre um dispositivo simulado e instale-o em uma lixeira para começar." (sem instrução de `.env` nem de servidor). Nada vem escolhido com várias lixeiras (nenhum envio acidental). Botão desabilitado enquanto envia (uma requisição por clique). O envio invalida `['simulacao']`, `['lixeiras']` e `['alertas']`.
- Histórico longo NÃO pede confirmação nem bloqueia: o envio é direto, e a tela só informa a contagem e que nenhuma leitura existente é alterada.


**Etapa 31 (prioridades por ocupação e ligação indicativa no mapa; pedida como "Etapa 28", renumerada porque 28 a 30 já existem):** só frontend (`features/mapa/`). Backend, schema, contratos, banco `renvia`, simuladores e firmware não foram tocados.
- **Por que NÃO há roteamento (investigação feita antes de implementar, 17/11/2026):** a cobertura de caminhos do campus da FHO no OpenStreetMap é insuficiente. Medido no OSRM público do FOSSGIS (perfil `foot`, mesmos dados do OSM que o openrouteservice usa; a API autenticada do ORS NÃO foi testada, sem chave): REN-002 → REN-008 (93 m em linha reta) deu 282 m; REN-002 → REN-004 (246 m) deu 416 m; Portaria II (estimada) → REN-008 (202 m) deu 379 m. As rotas não atravessam edifícios nem saem do campus, mas seguem só vias de serviço e corredores de estacionamento (a área tem 1 `footway` real e nenhum `path`/`pedestrian`), e origem e destino são deslocados 25 a 38 m para a via mais próxima (as lixeiras ficam entre edifícios). O resultado é uma rota plausível e enganosa. Alternativas registradas: mapear os caminhos internos no OSM (ou um grafo próprio e verificado) e só então rotear; recusar rotas cujo ponto fique a mais de N m de via mapeada. **Não integrar ORS/OSRM/Google nem mostrar percurso, tempo de caminhada ou "melhor rota" sem decisão nova.** Travado por `ligacao.arquitetura.test.ts`.
- **[SUBSTITUÍDO pela Etapa 36: lista única, §15 item 36; o texto abaixo é o histórico da decisão de dois grupos.] Fila: dois grupos, ordem por ocupação** (`prioridades.ts;`prioridades.ts`; substitui a ordem "crítico primeiro, alerta mais antigo" da Etapa 25). A elegibilidade NÃO mudou (só alerta aberto de atenção ou crítico; uma lixeira por entrada). Grupo pela MESMA regra de `precisaVerificar`, agora `grupoDe(conectividade)`: **Precisam de coleta** (online) e **Precisam de verificação** (offline, nunca comunicou, sem dispositivo; a ocupação é a ÚLTIMA registrada, nunca apresentada como medição atual). Ordem, igual nos dois grupos: maior `ocupacao_pct` da última leitura (sem leitura por último, nunca vira 0 %), alerta aberto mais antigo, código, id. A severidade deixou de ser critério de ordem e continua visível. Um comparador só (`montarFila`), `dividirFila` e `destinoPrioritario` derivam dele. **Limitação herdada da regra existente:** "online" vem de `ultimo_contato_em`, não de `medido_em`; um dispositivo online com a última leitura antiga fica em "coleta" (a tela mostra a idade da medição). Não foi inventado período de frescor. **Decisão da equipe (alternativa A, 18/11/2026):** manter a classificação por conectividade; "online" significa comunicação recente do dispositivo, NÃO medição recente, e a tela diz isso ("Estar online indica comunicação recente do dispositivo, mas não garante que a última medição seja recente", na descrição de "Precisam de coleta"; o painel da ligação rotula "Última medição", nunca "Recente"). **Por que não há critério agora:** a listagem `GET /lixeiras` não traz `intervalo_envio_s` (só o detalhe traz), o fator 3× existente (`FATOR_OFFLINE`, `FATOR_LACUNA`) mede contato/lacunas e não a idade de `medido_em`, uma comparação com o relógio do navegador não é confiável e a estratégia de relógio do ESP32 (§11.3) está em aberto. **Pendência (backend, não implementar antes da decisão):** a classificação por frescor de `medido_em` depende de uma futura definição no backend, de preferência calculada no servidor e exposta de forma aditiva na listagem (por exemplo na `ultima_leitura`), preferencialmente DEPOIS dos testes com o ESP32 real, quando o fator 3× e o relógio do dispositivo estiverem validados. Até lá, nenhum limite fixo (como 24 h) deve ser usado.
- **Ligação indicativa** (`ligacao.ts`, `distancia.ts`, `PainelLigacao.tsx`, camadas em `MapaLeaflet.tsx`): linha reta de DOIS pontos entre uma origem escolhida no mapa e a lixeira de destino; mostra a direção, não um percurso. Distância em linha reta por Haversine (metro inteiro; km com uma casa a partir de 1 km); sem tempo de caminhada. Aviso obrigatório sempre junto às informações: "Ligação indicativa: esta linha mostra a direção até a lixeira, mas não representa um percurso pelas ruas ou caminhos do campus." Tudo só em estado do React: origem e destino nunca vão ao Laravel nem ao armazenamento do navegador, sem geolocalização.
- **Origem:** botão "Selecionar ponto de partida" (modo com banner, cursor de mira, Esc cancela); um clique no mapa define; clique em marcador ou em controle não define (os controles ficam fora do contêiner do mapa e o marcador do Leaflet não propaga o clique); alternativa de teclado "Usar o centro do mapa". Abrir o seletor administrativo de localização cancela o modo (os dois nunca ficam ativos juntos). Operador e Admin usam; só o Admin edita coordenadas.
- **Destino:** "Traçar ligação até a mais prioritária" usa a fila INTEIRA (um filtro da tela não muda qual é a mais prioritária): o primeiro de "coleta" ou, sem coleta, o primeiro de "verificação", com a finalidade explícita. Qualquer outro ponto localizado: "Traçar ligação" na própria entrada. Sem localização: avisa e NÃO troca em silêncio por outra lixeira; sem origem: guarda o destino e inicia a escolha. O destino é guardado por **id** (o código só é único dentro da organização). Se a fila mudar, a linha NÃO salta para a nova prioritária: o painel diz que o destino já não é o mais prioritário e recalcular é ação explícita; uma escolha manual continua manual.
- **Desenho:** halo branco + tracejado roxo (`dashArray` "10 9"), anel de realce no destino, marcador azul "Origem" com rótulo em texto e rótulo "N m em linha reta" sobre a linha; `interactive={false}` em tudo (a linha nunca captura o ponteiro). As cores ficam em `mapa.css` e valem nos dois temas porque o mapa base é claro (Etapa 26). O Leaflet NÃO reposiciona um tooltip permanente quando a polyline muda: as camadas têm `key` = geometria (defeito visto no navegador). `fitBounds` (padding 56, zoom máximo 18) só roda quando a geometria muda, nunca a cada atualização de 30 s.
- **Painel e fila:** a aba da lateral passou a "Prioridades" (o rótulo longo estourava a coluna); o painel "Ligação até a lixeira" fica entre o mapa e a legenda (no mobile, logo abaixo do mapa).
- **Verificação:** Vitest 1215 → 1311 (59 arquivos), `tsc -b` e `vite build` limpos, lint sem erros (um aviso antigo em `ui/button.tsx`). No navegador, contra um CLONE isolado do banco (`renvia_verif`, já removido; três dispositivos foram marcados online SÓ no clone para exercitar os dois grupos, pois no `renvia` todos estão offline desde 11/11): Light e Dark, 372 px sem rolagem horizontal, Admin e Operador. O banco `renvia` não foi alterado.

**Formulário "Instalar dispositivo" sem peso (decisão da equipe, 16/11/2026):** `features/instalacoes/FormularioInstalacao.tsx` pede só Lixeira, Dispositivo e Observação (opcional). O MVP mede ocupação (HC-SR04); a balança (célula de carga + HX711) é evolução futura e ainda não faz parte da integração física.
- **Só apresentação e envio:** o POST de `/instalacoes` leva `dispositivo_id`, `lixeira_id` e, se preenchida, `observacao`; NUNCA `peso_offset` nem `peso_escala`. O backend segue aceitando a calibração (juntos ou nenhum, `nullable`) e tratando a ausência como "módulo não instalado ou não calibrado" (`peso_kg = NULL`, §11.4). Nada foi removido do backend, do banco, dos contratos nem da telemetria.
- **Instalações existentes com calibração continuam intactas** (colunas, histórico e `peso_kg` já gravado). Uma instalação nova sem calibração é válida. A calibração continua imutável por instalação; a tela comum não a pede nem a edita.
- **Não há, hoje, nenhuma tela para informar ou corrigir calibração** (nem na instalação atual): uma futura integração com o HX711 exigirá um fluxo de calibração separado, ainda NÃO implementado e não prometido. O peso não é funcionalidade operacional completa do MVP.
- **Componente genérico mantido:** `components/formulario/AjudaDoCampo.tsx`, `components/ui/popover.tsx` e a prop `ajuda` de `Campo` (ícone "i" que abre um popover por clique, toque ou teclado, nunca só hover) ficaram SEM uso em telas, com testes próprios (`AjudaDoCampo.test.tsx`), como base para uma futura tela técnica. Se não forem usados, removê-los é seguro (não há outro consumidor).
