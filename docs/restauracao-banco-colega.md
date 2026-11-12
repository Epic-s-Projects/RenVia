# RenVia — Restaurar o banco `renvia` no seu computador

Este guia cria, no PostgreSQL local do seu computador, uma cópia **independente** do banco `renvia` (organização, usuários, lixeiras, dispositivos, instalações, leituras, alertas, coletas). Não há nuvem nem acesso remoto: cada um fica com a sua cópia.

> **Segurança antes de tudo**
> - O arquivo `.dump` contém dados de autenticação protegidos por hash (senhas de usuários e tokens de dispositivos, só os hashes). Receba-o por canal privado e **não o publique** (Git, grupo aberto, nuvem pública).
> - **Não abra a porta 5432 do PostgreSQL para a internet nem para a rede.** Tudo acontece em `127.0.0.1`.
> - **Não existe `.env` neste pacote**: você cria o seu. Nunca peça nem envie o `.env` de outra pessoa.
> - Este procedimento **nunca apaga nem substitui um banco existente**. Se algo der erro por "já existe", pare e pergunte (veja o passo 3).

## 1. Pré-requisitos

| Item | Requisito |
|---|---|
| PostgreSQL | **Versão 18** (o dump foi gerado pelo `pg_dump` 18.6; o `pg_restore` precisa ser 18 ou mais novo, senão não lê o arquivo). Restaurar em servidor 17 provavelmente funciona, mas não foi testado; abaixo de 17 não é garantido. |
| Ferramentas | `psql`, `pg_restore`, `createdb` (vêm com o instalador do PostgreSQL) |
| Espaço | ~50 MB livres (o banco ocupa ~21 MB; o arquivo, ~0,9 MB) |
| Senha | A senha do **seu** usuário `postgres` local (definida por você na instalação) |
| Código | Repositório RenVia atualizado até a Etapa 25 (precisa conter a migration `2026_11_10_000001_add_senha_definida_em_to_usuarios_table.php`) |
| Outros | PHP 8.4 + Composer (backend) e Node 24 (frontend), conforme o `CLAUDE.md` §4 |

Nenhuma extensão do PostgreSQL é necessária (só `plpgsql`, que já vem em todo banco). Não há funções, triggers, schemas extras nem roles específicas: o dump restaura sem depender de usuários do computador de origem.

## 2. Conferir o arquivo recebido

Ajuste o caminho para onde você salvou o arquivo. Os comandos abaixo valem para o **PowerShell**.

```powershell
$PG      = "C:\Program Files\PostgreSQL\18\bin"      # ajuste se instalou em outro lugar
$ARQUIVO = "$HOME\Downloads\renvia_2026-11-12_1226_completo-para-transferencia.dump"

# versões
& "$PG\psql.exe" --version
& "$PG\pg_restore.exe" --version        # deve ser 18.x

# integridade: o SHA256 TEM de ser igual ao informado por quem enviou
Get-FileHash $ARQUIVO -Algorithm SHA256
# esperado: E73A82F861067684A1A2103EF745766E69B6551EC374A5C9CB42D7740672BB53

# o arquivo é legível? (lista o conteúdo; não toca em banco nenhum)
& "$PG\pg_restore.exe" --list $ARQUIVO | Select-Object -First 15
```

Se o SHA256 for diferente, o arquivo foi corrompido ou alterado no caminho: peça de novo, não restaure.

## 3. Escolher o nome do banco de destino (sem tocar em nada existente)

```powershell
& "$PG\psql.exe" -h 127.0.0.1 -U postgres -d postgres -c "\l"
```

(o PowerShell pedirá a senha do `postgres`)

- Se **não existe** um banco chamado `renvia`: use `renvia`.
- Se **já existe** um `renvia` com os seus próprios dados: **não o substitua**. Use outro nome (por exemplo `renvia_importado`) e ajuste o `DB_DATABASE` do Laravel no passo 6. Só apague ou sobrescreva um banco se você mesmo decidir e tiver certeza de que não precisa dele.

```powershell
$BANCO = "renvia"      # ou "renvia_importado", conforme acima
```

## 4. Criar o banco novo e vazio

```powershell
& "$PG\createdb.exe" -h 127.0.0.1 -U postgres -T template0 -E UTF8 $BANCO
```

- `-T template0` e `-E UTF8` garantem um banco limpo em UTF-8, independente do idioma do Windows.
- Se o PostgreSQL responder "database ... already exists", **nada foi alterado**: volte ao passo 3 e escolha outro nome.

## 5. Restaurar

```powershell
& "$PG\pg_restore.exe" -h 127.0.0.1 -U postgres -d $BANCO `
    --no-owner --no-privileges --exit-on-error --verbose $ARQUIVO
```

- `--no-owner --no-privileges`: ignora os donos e permissões do computador de origem. Tudo fica pertencendo ao `postgres` local.
- `--exit-on-error`: para no primeiro erro, sem deixar a restauração pela metade em silêncio.
- **Não use** `--clean` nem `--create`: eles apagam/recriam bancos e objetos. Este guia só restaura em banco novo e vazio.
- Leva alguns segundos. Termina sem mensagem de erro; no PowerShell, `$LASTEXITCODE` deve ser `0`.

Se der erro, não tente "consertar" no banco de outra pessoa: apague **somente o banco novo que você acabou de criar** (`dropdb $BANCO`, que só existe por causa deste guia), corrija a causa e repita a partir do passo 4.

## 6. Verificar se os registros chegaram

```powershell
& "$PG\psql.exe" -h 127.0.0.1 -U postgres -d $BANCO -c @"
select 'organizacoes' tabela, count(*) from organizacoes union all
select 'usuarios', count(*) from usuarios union all
select 'lixeiras', count(*) from lixeiras union all
select 'dispositivos', count(*) from dispositivos union all
select 'instalacoes', count(*) from instalacoes union all
select 'leituras', count(*) from leituras union all
select 'alertas', count(*) from alertas union all
select 'eventos', count(*) from eventos union all
select 'coletas', count(*) from coletas union all
select 'migrations', count(*) from migrations;
"@
```

Resultado esperado (estado do dump de 12/11/2026 12:26):

| tabela | registros |
|---|---|
| organizacoes | 1 |
| usuarios | 4 |
| lixeiras | 20 |
| dispositivos | 22 |
| instalacoes | 21 |
| leituras | 59720 |
| alertas | 261 |
| eventos | 0 |
| coletas | 5 |
| migrations | 10 |

Conferências extras:

```powershell
# coluna da Etapa 24 e última migration
& "$PG\psql.exe" -h 127.0.0.1 -U postgres -d $BANCO -c "select column_name, data_type from information_schema.columns where table_name='usuarios' and column_name='senha_definida_em';"
& "$PG\psql.exe" -h 127.0.0.1 -U postgres -d $BANCO -c "select migration from migrations order by id desc limit 1;"
# esperado: 2026_11_10_000001_add_senha_definida_em_to_usuarios_table

# conteúdo (valores independentes de fuso horário)
& "$PG\psql.exe" -h 127.0.0.1 -U postgres -d $BANCO -c "select min(medido_em at time zone 'UTC') as primeira_utc, max(medido_em at time zone 'UTC') as ultima_utc, sum(ocupacao_pct) as soma_ocupacao from leituras;"
# esperado: 2026-10-03 18:59:57 | 2026-11-11 19:20:03 | 2265271

& "$PG\psql.exe" -h 127.0.0.1 -U postgres -d $BANCO -c "select count(*) as alertas_abertos from alertas where resolvido_em is null;"
# esperado: 9
```

## 7. Configurar o Laravel local

Faça isso na **sua** cópia do repositório, na pasta `backend/`. O `.env` é seu e não vai para o Git (já está no `.gitignore`).

```powershell
cd <caminho-do-repositorio>\backend
composer install
Copy-Item .env.example .env
php artisan key:generate
```

Edite o `.env` (num editor de texto) e ajuste **somente** estas linhas:

```
DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5432
DB_DATABASE=renvia            # o nome escolhido no passo 3
DB_USERNAME=postgres
DB_PASSWORD=<a senha do SEU postgres local>
```

Mantenha o restante do `.env.example`: `SESSION_DRIVER=file`, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`, `FRONTEND_URL=http://localhost:5173` e `SANCTUM_STATEFUL_DOMAINS=localhost:5173`. Use **o mesmo nome de host** (`localhost`) no navegador e nessas variáveis (`CLAUDE.md` §9.1: `localhost` e `127.0.0.1` são sites diferentes para o cookie de sessão).

Confirme que o Laravel enxerga o banco importado **sem alterar nada**:

```powershell
php artisan migrate:status
```

Todas as 10 migrations devem aparecer como `Ran`. Se alguma aparecer `Pending`, o seu código está desatualizado em relação ao dump: faça `git pull` em vez de rodar migrations no banco importado.

> **Não rode** `migrate:fresh`, `migrate:refresh`, `db:wipe` nem `db:seed` neste banco: eles apagam ou duplicam os dados importados. `php artisan migrate` só é necessário quando `migrate:status` mostrar `Pending`.

## 8. Verificar a API e o dashboard

Em um terminal (API; o repositório documenta a porta 8000):

```powershell
cd <caminho-do-repositorio>\backend
php artisan serve
```

Em outro terminal, o teste da API:

```powershell
curl.exe -s http://127.0.0.1:8000/api/v1/health
```

Deve responder com sucesso (JSON de saúde). Em um terceiro terminal, o frontend:

```powershell
cd <caminho-do-repositorio>\frontend
npm install
npm run dev
```

Abra **sempre** `http://localhost:5173` e entre com uma conta do banco importado (as senhas **não** estão neste guia: peça à pessoa que enviou o dump, por canal privado). Confira:

- A tela de lixeiras lista 20 lixeiras (REN-001 a REN-020), com origem real/simulada.
- A central de alertas mostra 9 alertas abertos.
- O detalhe de uma lixeira mostra o gráfico histórico (3/10/2026 a 11/11/2026).

**Esperado e normal:** como a cópia é do dia 12/11/2026, as lixeiras aparecem **sem comunicação** (offline), porque nenhum dispositivo está enviando telemetria para o seu computador. O dashboard mostra o estado da última leitura conhecida, não "tudo em ordem".

## 9. O que NÃO vem no pacote

- **Tokens dos dispositivos em claro:** o banco guarda só `token_hash`. O simulador e o ESP32 não conseguem enviar telemetria para a sua cópia sem tokens novos. Quando for necessário, o admin gera tokens novos pela tela de dispositivos (ação que só existe no seu banco local; não afeta o banco original).
- **Sessões de login, `.env`, `APP_KEY`:** cada computador tem os seus. Sessões ficam em arquivos locais (`storage/framework/sessions/`), não no banco.

## 10. Cuidados ao terminar

- Apague o `.dump` do computador (ou guarde em local privado) quando não precisar mais dele.
- Nunca commite o `.dump` nem o `.env`.
- Senhas deste banco são conhecidas pelo grupo: se o banco for algum dia exposto fora do ambiente acadêmico, troque-as.
