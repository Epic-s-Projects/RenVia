#!/usr/bin/env bash
#
# Compara o schema gerado pelas migrations (renvia_test) com o schema de
# referência gerado pelos scripts SQL oficiais (renvia_ref).
#
# Uso (Git Bash, de qualquer pasta): bash backend/scripts/validacao/validar_schema.sh
#
# - renvia_ref é recriado do zero a cada execução e nunca recebe migrations.
# - renvia_test é zerado e migrado via migrar_teste.php (trava de segurança).
# - A única diferença aceita é a tabela "migrations", exclusiva de renvia_test.

set -euo pipefail

DIR_SCRIPT="$(cd "$(dirname "$0")" && pwd)"
DIR_BACKEND="$(cd "$DIR_SCRIPT/../.." && pwd)"
DIR_SQL="$(cd "$DIR_BACKEND/../database" && pwd)"

BANCO_REF="renvia_ref"
BANCO_TESTE="renvia_test"

# Scripts oficiais aplicados na referência, em ordem.
SCRIPTS_SQL=(
    01_organizacoes.sql
    02_usuarios.sql
    03_lixeiras.sql
    04_dispositivos.sql
    05_instalacoes.sql
    06_leituras.sql
    07_alertas.sql
    08_eventos.sql
    09_coletas.sql
)

# Credenciais lidas do backend/.env (não são impressas).
ler_env() {
    grep -E "^$1=" "$DIR_BACKEND/.env" | tail -n 1 | cut -d= -f2- | tr -d '\r"'"'"
}
export PGHOST="$(ler_env DB_HOST)"
export PGPORT="$(ler_env DB_PORT)"
export PGUSER="$(ler_env DB_USERNAME)"
export PGPASSWORD="$(ler_env DB_PASSWORD)"
export PGCLIENTENCODING=UTF8

PSQL=(psql -X -q -v ON_ERROR_STOP=1)

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "== 1. Recriando $BANCO_REF a partir dos scripts SQL"
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $BANCO_REF"
"${PSQL[@]}" -d postgres -c "CREATE DATABASE $BANCO_REF"
for script in "${SCRIPTS_SQL[@]}"; do
    echo "   aplicando $script"
    "${PSQL[@]}" -d "$BANCO_REF" -f "$DIR_SQL/$script"
done

echo "== 2. Migrando $BANCO_TESTE (com trava de segurança)"
(cd "$DIR_BACKEND" && php scripts/validacao/migrar_teste.php)

echo "== 3. Extraindo schemas"
extrair() {
    "${PSQL[@]}" -d "$1" -A -t -F '|' -f "$DIR_SCRIPT/extrair_schema.sql" | tr -d '\r'
}
extrair "$BANCO_REF" > "$TMP/ref.txt"
extrair "$BANCO_TESTE" > "$TMP/teste_completo.txt"

# Separa a tabela de controle do Laravel (2º campo = nome da tabela).
awk -F'|' '$2 == "migrations"' "$TMP/teste_completo.txt" > "$TMP/teste_migrations.txt"
awk -F'|' '$2 != "migrations"' "$TMP/teste_completo.txt" > "$TMP/teste.txt"

echo "   $BANCO_REF:  $(wc -l < "$TMP/ref.txt") linhas"
echo "   $BANCO_TESTE: $(wc -l < "$TMP/teste.txt") linhas (+ $(wc -l < "$TMP/teste_migrations.txt") da tabela migrations, ignoradas)"

echo "== 4. Comparando"
if diff -u --label "$BANCO_REF (scripts SQL)" --label "$BANCO_TESTE (migrations)" \
        "$TMP/ref.txt" "$TMP/teste.txt"; then
    echo
    echo "RESULTADO: PASSOU — schemas idênticos (exceto a tabela migrations)."
else
    echo
    echo "RESULTADO: FALHOU — veja o diff acima."
    exit 1
fi
