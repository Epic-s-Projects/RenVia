#!/usr/bin/env bash
#
# Fumaça do Sanctum SPA: CORS, cookies de sessão e CSRF, contra um servidor REAL.
#
# POR QUE EXISTE
#   O Laravel DESLIGA a verificação de CSRF durante os testes (runningUnitTests()), e o guard
#   guarda o usuário entre requisições do mesmo teste. Por isso o PHPUnit não consegue provar o
#   fluxo completo de cookie + CSRF (ver CLAUDE.md §9.1). Esta fumaça sobe um servidor de verdade,
#   fala com ele por HTTP (curl, com um "navegador" que guarda cookies) e CONFERE os resultados.
#
# O QUE VERIFICA (24 passos; cada um compara o código HTTP e o erro.codigo esperados)
#    1. preflight CORS (OPTIONS) libera a origem do React, com credenciais
#    2. /sanctum/csrf-cookie grava XSRF-TOKEN e o cookie de sessão
#    3. login SEM X-XSRF-TOKEN          -> 419 csrf_invalido
#    4. login com X-XSRF-TOKEN          -> 200
#    5. /auth/me com o cookie de sessão -> 200
#    6. logout SEM X-XSRF-TOKEN         -> 419 csrf_invalido
#    7. logout com X-XSRF-TOKEN         -> 204
#    8. /auth/me depois do logout       -> 401 nao_autenticado
#    9. login com Origin fora de SANCTUM_STATEFUL_DOMAINS (localhost x 127.0.0.1) -> 403 acesso_negado
#   10. /auth/me sem Accept: application/json -> 401 (e não redirecionamento nem 500)
#   11. /telemetria com Origin de domínio stateful -> 401 do dispositivo (e não 419): o stateful
#       do Sanctum não pode vazar para as rotas de dispositivo
#   Etapa 24:
#    5b. /lixeiras do admin com senha definida -> 200
#   12. login de conta PENDENTE (senha gerada por outra pessoa) -> 200, precisa_trocar_senha
#   13. /lixeiras com a senha pendente -> 403 senha_pendente
#   14. PUT /auth/senha SEM X-XSRF-TOKEN -> 419
#   15. PUT /auth/senha com X-XSRF-TOKEN -> 204 (senha pessoal criada)
#   16. /lixeiras na MESMA sessão -> 200
#   Etapa 27 (primeiro acesso SEM redigitar a temporária, PUT /auth/primeiro-acesso):
#   17. login de OUTRA conta pendente -> 200, precisa_trocar_senha
#   18. PUT /auth/primeiro-acesso SEM X-XSRF-TOKEN -> 419 (o CSRF continua valendo)
#   19. PUT /auth/primeiro-acesso com X-XSRF-TOKEN, só nova senha + confirmação -> 204
#   20. /lixeiras na MESMA sessão -> 200
#   21. PUT /auth/primeiro-acesso de novo (conta já configurada) -> 409 primeiro_acesso_concluido
#   22. PUT /auth/primeiro-acesso SEM sessão (só o cookie CSRF) -> 401
#   23. login com a senha temporária depois de concluir -> 401 (a temporária morreu)
#   24. login com a senha pessoal -> 200, precisa_trocar_senha false
#
# QUANDO RODAR
#   Depois de mexer em sessão, CORS, CSRF, SANCTUM_STATEFUL_DOMAINS/FRONTEND_URL, no grupo de
#   rotas de usuário (routes/api.php) ou nos middlewares de autenticação.
#
# SEGURANÇA
#   - TRAVA DE BANCO: o servidor sobe com o banco forçado em renvia_test (roteador.php) e o script
#     pergunta a ELE qual banco o PostgreSQL diz estar conectado (current_database()). Se não for
#     renvia_test, aborta antes de criar qualquer dado. O preparar.php tem a mesma trava.
#   - Os dados são criados e APAGADOS por este script, inclusive se ele for interrompido
#     (trap em EXIT): uma organização e um admin com e-mail fumaca-*@teste.invalid, só em renvia_test.
#     O banco renvia_test precisa estar migrado (php scripts/validacao/migrar_teste.php).
#   - Não apaga: arquivos de sessão em storage/framework/sessions e do limitador de login em
#     storage/framework/cache (expiram sozinhos; o e-mail é novo a cada execução, então não acumulam bloqueio).
#
# Uso (Git Bash, de qualquer pasta): bash backend/scripts/fumaca/fumaca_sanctum.sh
# Porta alternativa: FUMACA_PORTA=8011 bash backend/scripts/fumaca/fumaca_sanctum.sh

set -u

DIR_SCRIPT="$(cd "$(dirname "$0")" && pwd)"
DIR_BACKEND="$(cd "$DIR_SCRIPT/../.." && pwd)"
PORTA="${FUMACA_PORTA:-8010}"
API="http://127.0.0.1:$PORTA"

# Valor de FRONTEND_URL no backend/.env (é a origem que o React usa); padrão do Vite se ausente.
ORIGEM="$(grep -E '^FRONTEND_URL=' "$DIR_BACKEND/.env" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '\r"'"'" || true)"
ORIGEM="${ORIGEM:-http://localhost:5173}"
# Mesma porta, outro nome de host: é o erro clássico localhost x 127.0.0.1.
if [[ "$ORIGEM" == *localhost* ]]; then ORIGEM_ERRADA="${ORIGEM/localhost/127.0.0.1}"; else ORIGEM_ERRADA="${ORIGEM/127.0.0.1/localhost}"; fi

EMAIL="fumaca-$$-$RANDOM@teste.invalid"
EMAIL_PENDENTE="fumaca-pendente-$$-$RANDOM@teste.invalid"
EMAIL_PENDENTE2="fumaca-pendente2-$$-$RANDOM@teste.invalid"
SENHA="senha-da-fumaca-1"
SENHA_PESSOAL="senha-pessoal-da-fumaca-2"

TMP="$(mktemp -d)"
JAR="$TMP/cookies.txt"
PID_SERVIDOR=""
FALHAS=0
LIMPEZA_STATUS=0

limpar_tudo() {
    local status=$?
    trap - EXIT
    if [ -n "$PID_SERVIDOR" ]; then
        kill "$PID_SERVIDOR" 2>/dev/null
        # No Windows o kill do Git Bash às vezes não alcança o php.exe nativo.
        command -v taskkill >/dev/null 2>&1 && taskkill //F //PID "$PID_SERVIDOR" >/dev/null 2>&1
    fi
    echo "== Limpeza dos dados da fumaça"
    (cd "$DIR_BACKEND" && php scripts/fumaca/preparar.php limpar) || LIMPEZA_STATUS=1
    rm -rf "$TMP"
    if [ "$LIMPEZA_STATUS" -ne 0 ]; then
        echo "ATENÇÃO: a limpeza falhou; confira renvia_test (usuários fumaca-*@teste.invalid)." >&2
        [ "$status" -eq 0 ] && status=1
    fi
    exit "$status"
}
trap limpar_tudo EXIT

abortar() { echo "ABORTADO: $1" >&2; exit 1; }

# chamar <args do curl>: preenche CODIGO (HTTP) e CORPO (resposta) e guarda cookies no JAR.
chamar() {
    local resposta
    resposta="$(curl -s -w $'\n%{http_code}' -c "$JAR" -b "$JAR" "$@")"
    CODIGO="${resposta##*$'\n'}"
    CORPO="${resposta%$'\n'*}"
}

# xsrf: valor atual do cookie XSRF-TOKEN, decodificado (o fetch/axios do React faz o mesmo).
xsrf() {
    local bruto
    bruto="$(awk -F'\t' '$6 == "XSRF-TOKEN" { v = $7 } END { print v }' "$JAR" | tr -d '\r')"
    printf '%b' "${bruto//%/\\x}"
}

# conferir "descrição" <código esperado> [trecho esperado no corpo]
conferir() {
    local descricao="$1" esperado="$2" trecho="${3:-}" ok=1
    [ "$CODIGO" = "$esperado" ] || ok=0
    [ -z "$trecho" ] || [[ "$CORPO" == *"$trecho"* ]] || ok=0
    if [ "$ok" = 1 ]; then
        printf '  OK     %-62s [%s]\n' "$descricao" "$CODIGO"
    else
        printf '  FALHOU %-62s [%s, esperado %s%s]\n' "$descricao" "$CODIGO" "$esperado" "${trecho:+ com \"$trecho\"}"
        printf '         corpo: %s\n' "${CORPO:0:200}"
        FALHAS=$((FALHAS + 1))
    fi
}

H=(-H "Origin: $ORIGEM" -H "Referer: $ORIGEM/" -H "Accept: application/json" -H "Content-Type: application/json")
LOGIN="{\"email\":\"$EMAIL\",\"password\":\"$SENHA\"}"

echo "== 1. Servidor (php -S, banco forçado em renvia_test) em $API"
curl -s -o /dev/null --max-time 2 "$API/" && abortar "a porta $PORTA já está em uso; use FUMACA_PORTA=<outra>."
# O server.php do Laravel acha o index.php pelo diretório atual: como o `artisan serve`, roda dentro de public/.
(cd "$DIR_BACKEND/public" && exec php -S "127.0.0.1:$PORTA" -t . "$DIR_SCRIPT/roteador.php") >"$TMP/servidor.log" 2>&1 &
PID_SERVIDOR=$!
BANCO=""
for _ in $(seq 1 30); do
    BANCO="$(curl -s --max-time 5 "$API/__banco" || true)"
    [ -n "$BANCO" ] && break
    sleep 0.5
done
echo "   banco conectado: ${BANCO:-<servidor não respondeu>}"
if [ "$BANCO" != "renvia_test" ]; then
    cat "$TMP/servidor.log" >&2
    abortar "o banco conectado não é renvia_test."
fi

echo "== 2. Preparando dados (só em renvia_test)"
(cd "$DIR_BACKEND" && php scripts/fumaca/preparar.php criar "$EMAIL" "$SENHA" "$EMAIL_PENDENTE" "$EMAIL_PENDENTE2") || abortar "não foi possível criar os dados da fumaça."

echo "== 3. Verificações (origem do React: $ORIGEM)"

# 1. preflight CORS
CABECALHOS="$(curl -s -o /dev/null -D - -X OPTIONS "$API/api/v1/auth/login" -H "Origin: $ORIGEM" \
    -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type,x-xsrf-token" | tr -d '\r')"
CODIGO="$(printf '%s\n' "$CABECALHOS" | awk 'NR == 1 { print $2 }')"
CORPO="$(printf '%s\n' "$CABECALHOS" | grep -iE '^access-control-allow-(origin|credentials):' | tr '\n' ' ')"
if [[ "$CORPO" == *"$ORIGEM"* && "$CORPO" == *"true"* ]]; then
    conferir "1. OPTIONS login: preflight CORS libera a origem com credenciais" 204
else
    CODIGO="$CODIGO sem CORS"
    conferir "1. OPTIONS login: preflight CORS libera a origem com credenciais" 204 "<cabeçalhos CORS>"
fi

# 2. cookie CSRF
chamar "${H[@]}" "$API/sanctum/csrf-cookie"
if grep -q $'\tXSRF-TOKEN\t' "$JAR" && grep -q $'\trenvia-session\t' "$JAR"; then
    conferir "2. GET /sanctum/csrf-cookie grava XSRF-TOKEN e renvia-session" 204
else
    CODIGO="$CODIGO sem cookies"
    conferir "2. GET /sanctum/csrf-cookie grava XSRF-TOKEN e renvia-session" 204 "<cookies>"
fi

chamar "${H[@]}" -d "$LOGIN" "$API/api/v1/auth/login"
conferir "3. POST login SEM X-XSRF-TOKEN" 419 '"csrf_invalido"'

chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -d "$LOGIN" "$API/api/v1/auth/login"
conferir "4. POST login com X-XSRF-TOKEN" 200 '"papel":"admin"'

chamar "${H[@]}" "$API/api/v1/auth/me"
conferir "5. GET /auth/me com o cookie de sessão" 200 "\"email\":\"$EMAIL\""

# 5b (Etapa 24): admin com a senha definida passa por senha.definida e papel.organizacional.
chamar "${H[@]}" "$API/api/v1/lixeiras"
conferir "5b. GET /lixeiras (admin com senha definida)" 200 '"lixeiras"'

chamar "${H[@]}" -X POST "$API/api/v1/auth/logout"
conferir "6. POST logout SEM X-XSRF-TOKEN" 419 '"csrf_invalido"'

chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -X POST "$API/api/v1/auth/logout"
conferir "7. POST logout com X-XSRF-TOKEN" 204

chamar "${H[@]}" "$API/api/v1/auth/me"
conferir "8. GET /auth/me depois do logout" 401 '"nao_autenticado"'

# 9. outra origem, sem cookies: só o Origin interessa
CODIGO_E_CORPO="$(curl -s -w $'\n%{http_code}' -H "Origin: $ORIGEM_ERRADA" -H "Accept: application/json" \
    -H "Content-Type: application/json" -d "$LOGIN" "$API/api/v1/auth/login")"
CODIGO="${CODIGO_E_CORPO##*$'\n'}"; CORPO="${CODIGO_E_CORPO%$'\n'*}"
conferir "9. POST login com Origin $ORIGEM_ERRADA" 403 '"acesso_negado"'

# 10. curl puro: sem Accept, sem cookies
CODIGO_E_CORPO="$(curl -s -w $'\n%{http_code}' "$API/api/v1/auth/me")"
CODIGO="${CODIGO_E_CORPO##*$'\n'}"; CORPO="${CODIGO_E_CORPO%$'\n'*}"
conferir "10. GET /auth/me sem Accept: application/json" 401

# 11. dispositivo com Origin stateful e token inválido: 401 do dispositivo, não 419
CODIGO_E_CORPO="$(curl -s -w $'\n%{http_code}' -H "Origin: $ORIGEM" -H "Accept: application/json" \
    -H "Authorization: Bearer 0.token-invalido-da-fumaca" -H "Content-Type: application/json" -d '{}' "$API/api/v1/telemetria")"
CODIGO="${CODIGO_E_CORPO##*$'\n'}"; CORPO="${CODIGO_E_CORPO%$'\n'*}"
conferir "11. POST /telemetria com Origin stateful (token inválido)" 401

# 12-16 (Etapa 24): primeiro acesso de uma conta pendente, em OUTRO "navegador" (cookie jar novo),
# com CSRF de verdade: o bloqueio senha_pendente e a troca pela rota PUT /auth/senha.
JAR="$TMP/cookies-pendente.txt"
LOGIN_PENDENTE="{\"email\":\"$EMAIL_PENDENTE\",\"password\":\"$SENHA\"}"
chamar "${H[@]}" "$API/sanctum/csrf-cookie"
chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -d "$LOGIN_PENDENTE" "$API/api/v1/auth/login"
conferir "12. POST login de conta pendente" 200 '"precisa_trocar_senha":true'

chamar "${H[@]}" "$API/api/v1/lixeiras"
conferir "13. GET /lixeiras com a senha pendente" 403 '"senha_pendente"'

chamar "${H[@]}" -X PUT -d "{\"senha_atual\":\"$SENHA\",\"password\":\"$SENHA_PESSOAL\",\"password_confirmation\":\"$SENHA_PESSOAL\"}" "$API/api/v1/auth/senha"
conferir "14. PUT /auth/senha SEM X-XSRF-TOKEN" 419 '"csrf_invalido"'

chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -X PUT -d "{\"senha_atual\":\"$SENHA\",\"password\":\"$SENHA_PESSOAL\",\"password_confirmation\":\"$SENHA_PESSOAL\"}" "$API/api/v1/auth/senha"
conferir "15. PUT /auth/senha com X-XSRF-TOKEN (cria a senha pessoal)" 204

chamar "${H[@]}" "$API/api/v1/lixeiras"
conferir "16. GET /lixeiras na MESMA sessão, depois da troca" 200 '"lixeiras"'

# 17-24 (Etapa 27): primeiro acesso SEM redigitar a temporária, em OUTRO navegador, CSRF de verdade.
JAR="$TMP/cookies-pendente2.txt"
chamar "${H[@]}" "$API/sanctum/csrf-cookie"
chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -d "{\"email\":\"$EMAIL_PENDENTE2\",\"password\":\"$SENHA\"}" "$API/api/v1/auth/login"
conferir "17. POST login da 2ª conta pendente" 200 '"precisa_trocar_senha":true'

NOVA="{\"password\":\"$SENHA_PESSOAL\",\"password_confirmation\":\"$SENHA_PESSOAL\"}"
chamar "${H[@]}" -X PUT -d "$NOVA" "$API/api/v1/auth/primeiro-acesso"
conferir "18. PUT /auth/primeiro-acesso SEM X-XSRF-TOKEN" 419 '"csrf_invalido"'

chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -X PUT -d "$NOVA" "$API/api/v1/auth/primeiro-acesso"
conferir "19. PUT /auth/primeiro-acesso só com nova senha + confirmação" 204

chamar "${H[@]}" "$API/api/v1/lixeiras"
conferir "20. GET /lixeiras na MESMA sessão, depois de concluir" 200 '"lixeiras"'

chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -X PUT -d "$NOVA" "$API/api/v1/auth/primeiro-acesso"
conferir "21. PUT /auth/primeiro-acesso de novo (conta já configurada)" 409 '"primeiro_acesso_concluido"'

JAR="$TMP/cookies-sem-sessao.txt"
chamar "${H[@]}" "$API/sanctum/csrf-cookie"
chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -X PUT -d "$NOVA" "$API/api/v1/auth/primeiro-acesso"
conferir "22. PUT /auth/primeiro-acesso SEM sessão" 401 '"nao_autenticado"'

chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -d "{\"email\":\"$EMAIL_PENDENTE2\",\"password\":\"$SENHA\"}" "$API/api/v1/auth/login"
conferir "23. login com a senha TEMPORÁRIA depois de concluir" 401 '"credenciais_invalidas"'
chamar "${H[@]}" -H "X-XSRF-TOKEN: $(xsrf)" -d "{\"email\":\"$EMAIL_PENDENTE2\",\"password\":\"$SENHA_PESSOAL\"}" "$API/api/v1/auth/login"
conferir "24. login com a senha PESSOAL" 200 '"precisa_trocar_senha":false'

echo
if [ "$FALHAS" -eq 0 ]; then
    echo "RESULTADO: PASSOU — 24 verificações."
else
    echo "RESULTADO: FALHOU — $FALHAS verificação(ões) com problema (veja acima)."
    exit 1
fi
