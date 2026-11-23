"""Reconstrói os alertas de nível esperados a partir das LEITURAS gravadas e compara com os ALERTAS
persistidos. Só lê o JSON gerado por exportar_leituras_alertas.php; não acessa o banco.

Uso (a partir de backend/):
    php scripts/alertas/exportar_leituras_alertas.php
    python scripts/alertas/reconstruir_alertas.py [--export CAMINHO.json] [--log historico.log]

Saída: contagem de episódios esperados e persistidos, quantos são idênticos e as diferenças
(transição esperada SEM registro, registro SEM transição esperada, campos divergentes). Código de saída:
0 = tudo idêntico; 1 = há diferenças; 2 = erro de uso ou de arquivo. Só biblioteca padrão (Python 3.11+).

O QUE FAZ
    Para cada lixeira simulada, varre as leituras em ordem de medido_em e aplica a regra do CLAUDE.md §12.1:
    dois comparadores independentes (atenção e crítico), cada um com histerese e debounce de N leituras
    seguidas para abrir (>= limiar) e para fechar (< limiar - histerese_pct). Compara o resultado com a
    tabela `alertas` em quatro campos: aberto_em, resolvido_em, valor_disparo e leitura_abertura_id.

O QUE PROVA
    Que, para esta série de leituras, o AlertaService gravou exatamente os episódios que a regra do §12.1
    manda gravar: nenhum a menos (transição esperada sem registro), nenhum a mais, e todos com os mesmos
    instantes, valor e leitura de abertura. Cobre qualquer falha de gravação no meio da campanha, por
    exemplo lotes com timeout e retentativa, porque compara a campanha inteira, não só o trecho afetado.

O QUE NÃO PROVA
    NÃO é um oráculo independente da especificação. É uma segunda implementação da MESMA regra (§12.1),
    escrita por quem leu o mesmo documento. Se o §12.1 estiver errado, ou se as duas implementações
    interpretarem o mesmo trecho do mesmo jeito errado, ela concorda com o AlertaService e não acusa nada.
    Confere a implementação CONTRA a especificação, não a especificação contra o mundo. Também não vale
    como prova de desempenho nem de concorrência.

QUANDO A COMPARAÇÃO VALE
    Só para histórico enviado em UMA passada cronológica (como o histórico simulado de 30 dias, gerado
    pelo simulador Python já removido do projeto). O AlertaService não avalia leitura com medido_em anterior ao maior já gravado da lixeira
    (contrato §5.4, regra c), então um histórico enviado fora de ordem diverge POR DESIGN, e isso não é
    bug. Também não há modelo de reconhecimento nem de coleta: um alerta reconhecido antes de a fila
    retroativa fechá-lo (resolvido_em = GREATEST(medido_em, reconhecido_em)) ou resolvido por coleta
    aparece como campo divergente em resolvido_em. A constante N abaixo espelha AlertaService::N
    (CLAUDE.md §12.1); se uma mudar, mude a outra.

--log (opcional): log de envio no formato do simulador Python, já removido do projeto (só serve para um
log antigo guardado; sem ele o resto da comparação funciona igual). Lista os
lotes que voltaram `duplicada` e se algum tinha transição esperada dentro do intervalo de medido_em deles.
"""

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

# ATENÇÃO (Etapa 34): este valor espelha a regra ANTIGA (debounce de 3 leituras seguidas), que o AlertaService
# deixou de usar: desde a Etapa 34 UMA leitura abre e UMA fecha, e a constante AlertaService::N não existe mais.
# Este script só audita corretamente alertas gravados ANTES da Etapa 34; para dados novos ele aponta diferenças
# esperadas (a abertura vem da 1ª leitura, não da 3ª). Não foi adaptado de propósito (fora do escopo da Etapa 34).
N = 3  # regra até a Etapa 33 (CLAUDE.md §12.1, histórico)
EXPORT_PADRAO = Path(__file__).resolve().parents[2] / "storage" / "app" / "private" / "export-alertas.json"
CAMPOS = ("aberto_em", "resolvido_em", "valor_disparo", "leitura_abertura_id")
TIPOS = (("nivel_atencao", "la"), ("nivel_critico", "lc"))


def reconstruir(leituras, abre, fecha):
    """Episódios esperados de UM tipo numa lixeira. Os instantes são texto ISO com "Z" de largura fixa,
    então a ordem alfabética é a cronológica."""
    episodios, acima, abaixo, aberto, atual = [], 0, 0, False, None

    for r in sorted(leituras, key=lambda r: (r["medido_em"], r["id"])):
        ocupacao = r["ocupacao_pct"]
        # Uma leitura do lado oposto do limite zera o contador (CLAUDE.md §12.1).
        acima = acima + 1 if ocupacao >= abre else 0
        abaixo = abaixo + 1 if ocupacao < fecha else 0

        if not aberto and acima >= N:
            aberto = True
            atual = {"aberto_em": r["medido_em"], "valor_disparo": ocupacao, "leitura_abertura_id": r["id"]}
        elif aberto and abaixo >= N:
            aberto = False
            atual["resolvido_em"] = r["medido_em"]
            episodios.append(atual)
            atual = None

    if aberto:
        atual["resolvido_em"] = None
        episodios.append(atual)

    return episodios


def iguais(esperado, persistido):
    for campo in CAMPOS:
        if campo == "valor_disparo":
            # BUG JÁ ENCONTRADO (2026-11-02): alertas.valor_disparo é NUMERIC(8,2) e o PostgreSQL devolve o
            # TEXTO '71.00', enquanto a reconstrução tem o inteiro 71. Comparar direto dá 71 != '71.00' e
            # marca TODOS os alertas como divergentes (244 de 244), sem nenhuma diferença real. Por isso a
            # comparação numérica com float(), só neste campo.
            if float(esperado[campo]) != float(persistido[campo]):
                return False
        elif esperado[campo] != persistido[campo]:
            return False

    return True


def comparar(dados):
    por_lixeira = defaultdict(list)
    for r in dados["leituras"]:
        por_lixeira[r["lixeira_id"]].append(r)

    esperado = {}
    for lixeira in dados["lixeiras"]:
        for tipo, chave in TIPOS:
            abre = lixeira[chave]
            esperado[(lixeira["id"], tipo)] = reconstruir(por_lixeira[lixeira["id"]], abre, abre - lixeira["h"])

    persistido = defaultdict(list)
    for a in dados["alertas"]:
        persistido[(a["lixeira_id"], a["tipo"])].append(a)

    sem_registro, sem_transicao, divergentes, identicos = [], [], [], 0
    for chave in sorted(set(esperado) | set(persistido)):
        # Casa por aberto_em (um alerta abre uma vez por instante, por lixeira e tipo), e não por posição:
        # com pareamento por posição, um alerta faltando no meio desalinharia todos os seguintes e
        # apareceria como uma enxurrada de "divergentes" falsos.
        e = {x["aberto_em"]: x for x in esperado.get(chave, [])}
        p = {x["aberto_em"]: x for x in persistido.get(chave, [])}

        for instante in sorted(set(e) | set(p)):
            if instante not in p:
                sem_registro.append((chave, e[instante]))
            elif instante not in e:
                sem_transicao.append((chave, p[instante]))
            elif iguais(e[instante], p[instante]):
                identicos += 1
            else:
                divergentes.append((chave, e[instante], p[instante]))

    return esperado, identicos, sem_registro, sem_transicao, divergentes


def lotes_duplicados(caminho_log):
    """(dispositivo, boot_count, seq_ini, seq_fim) dos lotes que voltaram com duplicadas > 0, e os
    dispositivos que tiveram 'sem resposta' (timeout) no log de envio (formato do simulador Python removido)."""
    lote = re.compile(r"(SIM-\d+): lote boot_count=(\d+) sequencia (\d+)\.\.(\d+): \d+ itens, aceitas=\d+ duplicadas=(\d+)")
    sem_resposta = re.compile(r"WARNING (SIM-\d+): sem resposta")
    duplicados, timeouts = [], set()

    for linha in open(caminho_log, encoding="utf-8", errors="replace"):
        m = lote.search(linha)
        if m and int(m.group(5)) > 0:
            duplicados.append((m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4))))
        m = sem_resposta.search(linha)
        if m:
            timeouts.add(m.group(1))

    return duplicados, sorted(timeouts)


def relatorio_do_log(dados, esperado, caminho_log):
    duplicados, timeouts = lotes_duplicados(caminho_log)
    print(f"\nLog: {len(timeouts)} dispositivos com timeout; {len(duplicados)} lotes voltaram duplicados.")
    print("Mesmo conjunto de dispositivos nos dois?", timeouts == sorted({d[0] for d in duplicados}))

    por_codigo = {d["codigo"]: d for d in dados["dispositivos"]}
    total = 0
    for codigo, boot, s0, s1 in sorted(duplicados):
        disp = por_codigo.get(codigo)
        leituras = [] if disp is None else [
            r for r in dados["leituras"]
            if r["dispositivo_id"] == disp["id"] and r["boot_count"] == boot and s0 <= r["sequencia"] <= s1
        ]
        if not leituras:
            print(f"  {codigo} sequencia {s0}..{s1}: sem leituras no export; intervalo não verificável")
            continue

        t0, t1 = min(r["medido_em"] for r in leituras), max(r["medido_em"] for r in leituras)
        confirmadas, atravessando = [], []
        for tipo, _ in TIPOS:
            for e in esperado[(disp["lixeira_id"], tipo)]:
                for evento in ("aberto_em", "resolvido_em"):
                    if e[evento] and t0 <= e[evento] <= t1:
                        confirmadas.append((tipo, evento))
                if e["aberto_em"] < t0 and (e["resolvido_em"] is None or e["resolvido_em"] > t1):
                    atravessando.append(tipo)

        total += len(confirmadas)
        print(f"  {codigo} sequencia {s0}..{s1} ({t0} .. {t1}): {len(confirmadas)} transições esperadas confirmadas no "
              f"intervalo {confirmadas}; episódios que o atravessam: {atravessando}")

    print(f"Transições esperadas confirmadas dentro dos intervalos afetados: {total}")
    print("(Se for 0, a ausência de alertas novos nesses intervalos é correta. Se for > 0, essas transições já "
          "entraram na comparação da campanha inteira acima; qualquer uma sem registro seria apontada lá.)")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # o console do Windows (cp1252) estraga os acentos

    parser = argparse.ArgumentParser(description="Reconstrói os alertas de nível a partir das leituras e compara com os persistidos.")
    parser.add_argument("--export", type=Path, default=EXPORT_PADRAO, help=f"JSON do exportador (padrão: {EXPORT_PADRAO})")
    parser.add_argument("--log", type=Path, help="log de envio antigo (formato do simulador Python removido), para relatar os lotes com timeout/retentativa")
    argumentos = parser.parse_args()

    for caminho in (argumentos.export, argumentos.log):
        if caminho is not None and not caminho.is_file():
            print(f"Arquivo não encontrado: {caminho}", file=sys.stderr)
            return 2

    dados = json.loads(argumentos.export.read_text(encoding="utf-8"))
    esperado, identicos, sem_registro, sem_transicao, divergentes = comparar(dados)

    print(f"Banco: {dados.get('banco', '?')}")
    print(f"Episódios esperados: {sum(len(v) for v in esperado.values())}  |  persistidos: {len(dados['alertas'])}")
    print(f"Idênticos nos 4 campos ({', '.join(CAMPOS)}): {identicos}")
    print(f"Transição esperada SEM registro: {len(sem_registro)}  |  registro SEM transição esperada: "
          f"{len(sem_transicao)}  |  campos divergentes: {len(divergentes)}")

    for item in (sem_registro + sem_transicao + divergentes)[:10]:
        print("  ", item)

    if argumentos.log is not None:
        relatorio_do_log(dados, esperado, argumentos.log)

    return 0 if not (sem_registro or sem_transicao or divergentes) else 1


if __name__ == "__main__":
    sys.exit(main())
