"""Carga CONTROLADA de dados simulados para demonstração (11/2026).

O QUE FAZ. Preenche o intervalo que o histórico simulado deixou em aberto (2026-11-02 18:45Z até agora)
das lixeiras REN-002..REN-015 com cenários variados: enchimento, alertas abertos e resolvidos, coletas
simuladas e quedas depois da coleta.

COMO. Pelo fluxo OFICIAL, nada por SQL:
- as leituras vão pelo `Emissor` do simulador (campanhas, boot_count, idempotência, ritmo, retentativas)
  para `POST /api/v1/telemetria`, com os tokens que já existem. O ÚNICO ponto trocado é a função de nível
  (`mundo`): em vez do modelo aleatório, uma curva de cenário. O simulador continua mandando só a DISTÂNCIA
  bruta; o Laravel calcula `ocupacao_pct` e a máquina de alertas abre e fecha os alertas (histerese, N = 3);
- as coletas vão pelo serviço oficial (`ColetaService::registrarManual`, via
  `backend/scripts/demonstracao/registrar_coleta_demo.php`), no instante certo ENTRE os lotes de leituras, e
  é ele quem resolve os alertas abertos com motivo 'coleta'.

O QUE NUNCA FAZ. Não toca na REN-001 (ESP32 real), não altera dispositivo, coordenada, conta, token ou
schema, não apaga nada, não escreve alerta nem coleta por SQL. Só dispositivos `simulado` (a credencial já
recusa outro tipo; o PHP confere no banco).

REPETIR SEM DUPLICAR.
- A âncora de tempo (o "agora" da carga) fica em <estado>/demo-carga-2026-11.json na primeira execução e é
  reutilizada: a mesma curva, os mesmos instantes. O simulador registra o que a API já confirmou
  (cobertura) e só reenvia o que falta. Rodar de novo depois de completa não envia nada.
- Antes de enviar, confere no banco (somente leitura) que cada lixeira ainda termina na fronteira esperada
  (2026-11-02 18:45Z) ou, numa retomada, que o que existe vem desta carga. Qualquer outra coisa: aborta.
- Coletas: o serviço deduplica numa janela de 60 s, e o estado guarda as já registradas.

Sem `--executar` só PLANEJA: mostra, por lixeira, quantas leituras seriam enviadas e os alertas previstos
(simulando a regra do backend). Uso, a partir de simulador/:  python demonstracao/carga_demo.py [--executar]
"""

import argparse
import json
import logging
import math
import os
import random
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

PASTA_SIMULADOR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PASTA_SIMULADOR))

from renvia_sim import config as modulo_config  # noqa: E402
from renvia_sim import credenciais as modulo_credenciais  # noqa: E402
from renvia_sim import sensor, tempo  # noqa: E402
from renvia_sim.cliente_api import ClienteApi, RegistroDeLatencia  # noqa: E402
from renvia_sim.emissor import LOTE_MAX, Emissor, Interrompido, ParadaDoDispositivo  # noqa: E402
from renvia_sim.estado import Campanha, EstadoDispositivo, TravaDeProcesso  # noqa: E402

PASTA_BACKEND = PASTA_SIMULADOR.parent / "backend"
ARQUIVO_ESTADO = "demo-carga-2026-11.json"

# Última leitura de TODAS as lixeiras simuladas: o histórico de 30 dias terminou aqui.
FRONTEIRA_S = tempo.epoch("2026-11-02T18:45:00Z")
TOLERANCIA_FRONTEIRA_S = 10  # o jitter do simulador desloca cada leitura em até 3 s

GRADE_S = 1200  # a campanha desta carga: um instante a cada 20 min
RECENTE_S = 36 * 3600  # as últimas 36 h usam toda a grade (20 min); antes disso, uma a cada 2 (40 min)
# 40 min < 3 x intervalo_envio_s (45 min): o gráfico não quebra a linha entre leituras vizinhas.

LIMITE_ATENCAO, LIMITE_CRITICO, HISTERESE, N = 70, 90, 5, 3  # lixeiras.limiar_*, histerese_pct e AlertaService::N


# ── Cenários ────────────────────────────────────────────────────────────────────────────────
# `trechos`: curva de ocupação % como (dias antes do fim da carga, %), interpolada linearmente. O primeiro
# ponto, com `None`, é a fronteira (continua de onde o histórico parou). Uma coleta divide a curva em dois
# trechos: o primeiro vale até o instante da coleta, o segundo depois. Os percentuais são METAS da curva
# "verdadeira": o que vai para o banco é a DISTÂNCIA medida com o ruído do sensor simulado, e quem calcula a
# ocupação é o Laravel.

@dataclass(frozen=True)
class Cenario:
    lixeira: str
    dispositivo: str
    descricao: str
    trechos: tuple
    coletas: tuple = ()  # dias antes do fim da carga


CENARIOS = [
    Cenario("REN-002", "SIM-002", "crítico ~95 %, com um episódio anterior de atenção",
            (((None, 27), (7.4, 55), (6.9, 76), (6.6, 78), (6.3, 50), (5.8, 14), (4.0, 30), (2.6, 52), (1.8, 70), (1.1, 84), (0.5, 93), (0, 95)),)),
    Cenario("REN-003", "SIM-003", "atenção ~82 %",
            (((None, 23), (7.0, 50), (5.6, 18), (4.2, 38), (3.0, 58), (2.2, 72), (1.4, 78), (0.6, 81), (0, 82)),)),
    Cenario("REN-004", "SIM-004", "crítico ~92 %",
            (((None, 5), (7.0, 22), (5.2, 48), (4.0, 9), (2.8, 36), (1.8, 64), (1.1, 82), (0.6, 91), (0.3, 92), (0, 92.5)),)),
    Cenario("REN-005", "SIM-005", "atenção ~75 %",
            (((None, 6), (7.0, 30), (5.0, 10), (3.5, 40), (2.4, 60), (1.2, 72), (0.5, 75), (0, 75)),)),
    Cenario("REN-006", "SIM-006", "enchimento até crítico, coleta simulada e queda",
            (((None, 26), (7.6, 46), (6.5, 72), (5.9, 90), (5.5, 93), (5.2, 93)),
             ((5.1, 4), (4.0, 9), (2.5, 24), (1.2, 40), (0, 52))), (5.15,)),
    Cenario("REN-007", "SIM-007", "alerta de atenção resolvido pela histerese (sem coleta)",
            (((None, 6), (7.0, 33), (5.8, 74), (5.3, 80), (4.8, 76), (4.3, 52), (3.6, 30), (2.0, 20), (0.8, 32), (0, 38)),)),
    Cenario("REN-008", "SIM-008", "crítico ~97 %, com um episódio anterior de atenção",
            (((None, 19), (6.8, 38), (5.4, 62), (4.4, 79), (3.8, 66), (3.2, 28), (2.2, 52), (1.4, 80), (0.7, 93), (0.2, 96), (0, 97)),)),
    Cenario("REN-009", "SIM-009", "normal ~30 %",
            (((None, 31), (7.0, 22), (5.5, 40), (4.0, 28), (2.5, 46), (1.2, 34), (0, 30)),)),
    Cenario("REN-010", "SIM-010", "ocupação crescente recente, ~66 % (ainda abaixo da atenção)",
            (((None, 5), (6.0, 12), (4.5, 20), (3.0, 30), (1.8, 41), (0.9, 52), (0.3, 61), (0, 66)),)),
    Cenario("REN-011", "SIM-011", "atenção ~85 %",
            (((None, 15), (6.5, 35), (4.8, 12), (3.4, 34), (2.2, 55), (1.3, 73), (0.7, 82), (0, 85)),)),
    Cenario("REN-012", "SIM-012", "atenção, coleta simulada e queda posterior",
            (((None, 17), (7.2, 36), (6.0, 62), (5.2, 80), (4.7, 88), (4.45, 88)),
             ((4.4, 7), (3.2, 18), (1.8, 34), (0.6, 47), (0, 52))), (4.42,)),
    Cenario("REN-013", "SIM-013", "atenção, coleta simulada, depois ocupação baixa",
            (((None, 3), (7.0, 26), (5.0, 45), (3.6, 64), (2.9, 78), (2.7, 80)),
             ((2.6, 8), (1.5, 16), (0.6, 24), (0, 28))), (2.65,)),
    Cenario("REN-014", "SIM-014", "atenção, coleta simulada nas últimas 36 h",
            (((None, 12), (6.0, 34), (4.2, 60), (3.0, 28), (2.0, 56), (1.4, 76), (1.1, 84)),
             ((1.05, 6), (0.6, 12), (0, 19))), (1.08,)),
    Cenario("REN-015", "SIM-015", "normal, a menor ocupação (~12 %)",
            (((None, 21), (6.5, 14), (4.5, 36), (2.5, 22), (1.0, 41), (0, 12)),)),
]


class MundoDeCenario:
    """No lugar do `Mundo` do simulador: a distância verdadeira vem da curva do cenário."""

    def __init__(self, cenario: Cenario, ancora_s: int, altura_mm: int, zona_morta_mm: int):
        self.c, self.ancora, self.altura, self.zona = cenario, ancora_s, altura_mm, zona_morta_mm
        rng = random.Random(f"demo-2026-11|{cenario.lixeira}|fase")
        self._fase = (rng.uniform(0, 2 * math.pi), rng.uniform(0, 2 * math.pi))
        self.coletas_s = [ancora_s - int(d * 86400) for d in cenario.coletas]

    def _instante(self, dias) -> int:
        return FRONTEIRA_S if dias is None else self.ancora - int(dias * 86400)

    def pct(self, t_s: float) -> float:
        trecho = self.c.trechos[sum(1 for limite in self.coletas_s if t_s > limite)]
        pontos = [(self._instante(d), p) for d, p in trecho]

        if t_s <= pontos[0][0]:
            base = pontos[0][1]
        elif t_s >= pontos[-1][0]:
            base = pontos[-1][1]
        else:
            base = next(p0 + (p1 - p0) * (t_s - t0) / (t1 - t0) for (t0, p0), (t1, p1) in zip(pontos, pontos[1:]) if t0 <= t_s <= t1)

        # Variação lenta (a lixeira não enche em linha reta): ±1 p.p., deterministica.
        onda = 0.7 * math.sin(2 * math.pi * t_s / (5.3 * 3600) + self._fase[0]) + 0.4 * math.sin(2 * math.pi * t_s / (2.1 * 3600) + self._fase[1])

        return min(99.5, max(1.0, base + onda))

    def distancia_verdadeira_mm(self, t_s: float) -> float:
        return self.altura - self.pct(t_s) / 100 * (self.altura - self.zona)


def ocupacao_do_backend(distancia_mm: int, altura: int, zona: int) -> int:
    """A fórmula de CLAUDE.md §11.4, só para PREVER o que o Laravel vai gravar (o simulador não a usa)."""
    bruto = (altura - distancia_mm) / (altura - zona) * 100

    return min(100, max(0, math.floor(bruto + 0.5)))


def prever_alertas(leituras: list[tuple[int, int]], coletas_s: list[int]) -> tuple[list, dict]:
    """Os episódios que a máquina de estados do backend deve produzir (debounce N = 3, histerese).

    Devolve (episódios fechados, abertos no fim). É uma PREVISÃO a conferir com o banco depois da carga.
    """
    limiares = {"atencao": LIMITE_ATENCAO, "critico": LIMITE_CRITICO}
    seguidas = {tipo: {"alto": 0, "baixo": 0} for tipo in limiares}
    abertos: dict[str, int] = {}
    fechados: list[tuple[str, int, int, str]] = []
    pendentes = sorted(coletas_s)

    for t, ocupacao in leituras:
        while pendentes and pendentes[0] < t:
            instante = pendentes.pop(0)

            for tipo in list(abertos):
                if abertos[tipo] <= instante:
                    fechados.append((tipo, abertos.pop(tipo), instante, "coleta"))

        for tipo, limiar in limiares.items():
            s = seguidas[tipo]
            s["alto"] = s["alto"] + 1 if ocupacao >= limiar else 0
            s["baixo"] = s["baixo"] + 1 if ocupacao < limiar - HISTERESE else 0

            if tipo not in abertos and s["alto"] >= N:
                abertos[tipo] = t
            elif tipo in abertos and s["baixo"] >= N:
                fechados.append((tipo, abertos.pop(tipo), t, "histerese"))

    return fechados, abertos


# ── Banco (SOMENTE LEITURA, para as travas) e coleta (serviço oficial) ───────────────────────

def ler_env() -> dict:
    valores = {}

    for linha in (PASTA_BACKEND / ".env").read_text(encoding="utf-8").splitlines():
        if "=" in linha and not linha.lstrip().startswith("#"):
            chave, _, valor = linha.partition("=")
            valores[chave.strip()] = valor.strip().strip("\"'")

    return valores


def psql(banco: str, sql: str) -> list[list[str]]:
    env = ler_env()
    executavel = os.environ.get("PSQL_BIN") or shutil.which("psql") or r"C:\Program Files\PostgreSQL\18\bin\psql.exe"
    saida = subprocess.run(
        [executavel, "-h", env.get("DB_HOST", "127.0.0.1"), "-p", env.get("DB_PORT", "5432"), "-U", env["DB_USERNAME"], "-d", banco, "-At", "-F", "|", "-c", sql],
        env={**os.environ, "PGPASSWORD": env["DB_PASSWORD"]}, capture_output=True, text=True, check=True,
    )

    return [linha.split("|") for linha in saida.stdout.splitlines() if linha]


def fronteiras_no_banco(banco: str, codigos: list[str]) -> dict[str, tuple[int, int]]:
    lista = ",".join(f"'{c}'" for c in codigos)
    linhas = psql(banco, f"""select l.codigo, extract(epoch from max(r.medido_em))::bigint, count(*)
        from lixeiras l join instalacoes i on i.lixeira_id = l.id join leituras r on r.instalacao_id = i.id
        where l.codigo in ({lista}) group by l.codigo""")

    return {codigo: (int(maximo), int(n)) for codigo, maximo, n in linhas}


def registrar_coleta(banco: str, lixeira: str, instante_s: int) -> dict:
    php = os.environ.get("PHP_BIN") or shutil.which("php") or r"C:\php84\php.exe"
    saida = subprocess.run(
        [php, str(PASTA_BACKEND / "scripts" / "demonstracao" / "registrar_coleta_demo.php"), f"--banco={banco}", f"--lixeira={lixeira}", f"--ocorrida-em={tempo.iso(instante_s)}"],
        capture_output=True, text=True, cwd=PASTA_BACKEND,
    )

    if saida.returncode != 0:
        raise RuntimeError(f"coleta de {lixeira} recusada: {saida.stderr.strip() or saida.stdout.strip()}")

    return json.loads(saida.stdout.strip().splitlines()[-1])


# ── Plano e execução ────────────────────────────────────────────────────────────────────────

class Plano:
    def __init__(self, cenario: Cenario, credencial, ancora_s: int, semente_global: str):
        self.cenario, self.cred, self.ancora = cenario, credencial, ancora_s
        self.mundo = MundoDeCenario(cenario, ancora_s, credencial.altura_util_mm, credencial.zona_morta_mm)
        recente = ancora_s - RECENTE_S
        self.slots = [
            s for s in range((FRONTEIRA_S // GRADE_S + 1) * GRADE_S, ancora_s + 1, GRADE_S)
            if s > FRONTEIRA_S + TOLERANCIA_FRONTEIRA_S and (s >= recente or (s // GRADE_S) % 2 == 0)
        ]
        # Um emissor "seco" (sem rede, sem estado) só para gerar os mesmos itens que o real gerará.
        self._seco = Emissor(credencial, EstadoDispositivo(Path("/nao-grava"), credencial.dispositivo_codigo, somente_leitura=True),
                             ClienteApi("http://sem-rede", None, 1), semente_global=semente_global, sem_enviar=True)
        self._seco.mundo = self.mundo

    def leituras_previstas(self) -> list[tuple[int, int]]:
        campanha = Campanha(1, self.slots[0], GRADE_S)
        previstas = []

        for s in self.slots:
            item = self._seco._item(campanha, campanha.sequencia(s))

            if item is not None:
                t = tempo.epoch(item["medido_em"])
                previstas.append((t, ocupacao_do_backend(item["distancia_mm"], self.cred.altura_util_mm, self.cred.zona_morta_mm)))

        return previstas


def relatorio_do_plano(planos: list[Plano]) -> None:
    print(f"{'lixeira':8} {'leituras':>8} {'início (UTC)':16} {'fim (UTC)':16} {'ocup. final':>11}  abertos (A/C)  fechados (histerese/coleta)  coletas  cenário")

    for p in planos:
        leituras = p.leituras_previstas()
        fechados, abertos = prever_alertas(leituras, p.mundo.coletas_s)
        h = sum(1 for f in fechados if f[3] == "histerese")
        c = sum(1 for f in fechados if f[3] == "coleta")
        a = "A" if "atencao" in abertos else "-"
        k = "C" if "critico" in abertos else "-"
        print(f"{p.cenario.lixeira:8} {len(leituras):8} {tempo.iso(leituras[0][0])[5:16]:16} {tempo.iso(leituras[-1][0])[5:16]:16} {leituras[-1][1]:10}%  {a}/{k:<12}  {h}/{c:<25}  {len(p.mundo.coletas_s):<7}  {p.cenario.descricao}")

    total = sum(len(p.leituras_previstas()) for p in planos)
    print(f"\ntotal previsto: {total} leituras em {len(planos)} lixeiras (o simulador pode omitir ~0,5 % por falha de sensor simulada)")


class Estado:
    """Âncora de tempo e coletas já registradas: o que torna a carga retomável sem duplicar."""

    def __init__(self, diretorio: Path):
        self._caminho = diretorio / ARQUIVO_ESTADO
        self._trava = threading.Lock()
        self.dados = json.loads(self._caminho.read_text(encoding="utf-8")) if self._caminho.is_file() else None

    def iniciar(self, ancora_s: int, semente: str) -> None:
        if self.dados is None:
            self.dados = {"ancora_s": ancora_s, "semente": semente, "criado_em": tempo.iso(int(time.time())), "coletas": {}}
            self._salvar()

    def _salvar(self) -> None:
        self._caminho.parent.mkdir(parents=True, exist_ok=True)
        temporario = self._caminho.with_suffix(".tmp")
        temporario.write_text(json.dumps(self.dados, indent=1), encoding="utf-8")
        os.replace(temporario, self._caminho)

    def coleta_feita(self, lixeira: str) -> bool:
        return lixeira in self.dados["coletas"]

    def anotar_coleta(self, lixeira: str, instante_s: int, resultado: dict) -> None:
        with self._trava:
            self.dados["coletas"][lixeira] = {"ocorrida_em": tempo.iso(instante_s), **resultado}
            self._salvar()


def executar_dispositivo(plano: Plano, emissor: Emissor, estado_disp: EstadoDispositivo, estado: Estado, banco: str) -> dict:
    log = logging.getLogger(plano.cenario.dispositivo)
    pendentes = [s for s in plano.slots if not estado_disp.coberto(s)]
    coletas = sorted(plano.mundo.coletas_s)
    feitas = 0

    # Os grupos de instantes são separados pelas coletas: tudo até o instante da coleta é enviado ANTES dela.
    limites = [*coletas, None]
    inicio = 0

    for indice, limite in enumerate(limites):
        grupo = [s for s in pendentes if (limite is None or s <= limite) and (indice == 0 or s > limites[indice - 1])]

        if grupo:
            campanha = estado_disp.campanha_retomavel(GRADE_S, grupo[0]) or estado_disp.nova_campanha(grupo[0], GRADE_S, int(time.time()))
            log.info("campanha boot_count=%d: %d instantes até %s", campanha.boot_count, len(grupo), tempo.iso(grupo[-1]))

            for i in range(0, len(grupo), LOTE_MAX):
                emissor._checar_parada()
                emissor._enviar_lote(campanha, [campanha.sequencia(s) for s in grupo[i:i + LOTE_MAX]])

            estado_disp.concluir(campanha)

        if limite is not None and not estado.coleta_feita(plano.cenario.lixeira):
            resultado = registrar_coleta(banco, plano.cenario.lixeira, limite)
            estado.anotar_coleta(plano.cenario.lixeira, limite, resultado)
            feitas += 1
            log.info("coleta simulada registrada em %s: %s", tempo.iso(limite), resultado)

    return {"aceitas": emissor.resumo.aceitas, "duplicadas": emissor.resumo.duplicadas, "rejeitadas": emissor.resumo.rejeitadas,
            "falhas_sensor": emissor.resumo.falhas_sensor, "lotes": emissor.resumo.lotes, "coletas": feitas}


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--executar", action="store_true", help="envia de verdade (sem isto, só planeja)")
    ap.add_argument("--banco", help="banco esperado (padrão: DB_DATABASE do backend/.env). Use renvia_verif num ensaio com clone")
    ap.add_argument("--url", help="API (padrão: url_base do config.toml)")
    ap.add_argument("--estado", type=Path, help="diretório de estado (padrão: o do config.toml)")
    ap.add_argument("--semente", default="4", help="semente do RUÍDO do sensor simulado (escolhida por planejamento: deixa os valores finais próximos das metas). Numa retomada vale a gravada no estado")
    ap.add_argument("--lixeiras", nargs="*", help="só estas (padrão: todas as do plano)")
    ap.add_argument("--concorrencia", type=int, default=3)
    args = ap.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S", stream=sys.stderr)
    cfg = modulo_config.carregar()
    diretorio_estado = (args.estado or cfg.diretorio_estado).resolve()
    banco = args.banco or ler_env()["DB_DATABASE"]
    url = (args.url or cfg.url_base).rstrip("/")
    creds = modulo_credenciais.carregar(cfg.arquivo_credenciais)
    cenarios = [c for c in CENARIOS if not args.lixeiras or c.lixeira in args.lixeiras]

    for c in cenarios:
        cred = creds.get(c.dispositivo)

        if cred is None or cred.lixeira_codigo != c.lixeira:
            print(f"ABORTADO: sem credencial de {c.dispositivo} para {c.lixeira}.")

            return 1

    estado = Estado(diretorio_estado)
    ancora_s = estado.dados["ancora_s"] if estado.dados else ((int(time.time()) - 120) // GRADE_S) * GRADE_S
    retomada = estado.dados is not None
    semente = estado.dados.get("semente", args.semente) if retomada else args.semente
    planos = [Plano(c, creds[c.dispositivo], ancora_s, semente) for c in cenarios]

    print(f"banco esperado: {banco} | API: {url} | estado: {diretorio_estado}")
    print(f"âncora (fim da carga): {tempo.iso(ancora_s)} {'(RETOMADA: reaproveitada do estado)' if retomada else '(nova)'} | semente do ruído: {semente}\n")

    # Trava 1: o banco. Só leitura. Cada lixeira termina na fronteira esperada, ou (retomada) já tem dados desta carga.
    atuais = fronteiras_no_banco(banco, [p.cenario.lixeira for p in planos])
    problemas = []

    for p in planos:
        maximo, _ = atuais[p.cenario.lixeira]
        esperado_ok = abs(maximo - FRONTEIRA_S) <= TOLERANCIA_FRONTEIRA_S
        retomada_ok = retomada and maximo >= FRONTEIRA_S - TOLERANCIA_FRONTEIRA_S and maximo <= ancora_s + 10

        if not (esperado_ok or retomada_ok):
            problemas.append(f"{p.cenario.lixeira}: última leitura no banco é {tempo.iso(maximo)}; esperado {tempo.iso(FRONTEIRA_S)}"
                             f"{' (ou dados desta carga)' if retomada else ' — esta carga parece já ter sido executada, ou o banco mudou'}")

    if problemas:
        print("ABORTADO pelas travas do banco:\n  " + "\n  ".join(problemas))

        return 1

    relatorio_do_plano(planos)

    if not args.executar:
        print("\n(modo planejamento: nada foi enviado. Use --executar para enviar.)")

        return 0

    estado.iniciar(ancora_s, semente)
    latencias = RegistroDeLatencia()
    parada = threading.Event()
    semaforo = threading.Semaphore(args.concorrencia)
    execucoes = []

    for p in planos:
        estado_disp = EstadoDispositivo(diretorio_estado, p.cenario.dispositivo)
        emissor = Emissor(p.cred, estado_disp, ClienteApi(url, p.cred.token, cfg.timeout_s, latencias), semente_global=semente,
                          passo_minimo_s=cfg.passo_minimo_s, semaforo=semaforo, parada=parada)
        emissor.mundo = p.mundo
        execucoes.append((p, emissor, estado_disp))

    resultados: dict[str, dict | str] = {}

    def rodar(p: Plano, emissor: Emissor, estado_disp: EstadoDispositivo):
        try:
            resultados[p.cenario.lixeira] = executar_dispositivo(p, emissor, estado_disp, estado, banco)
        except ParadaDoDispositivo as e:
            resultados[p.cenario.lixeira] = f"PARADO: {e.motivo}"
        except Interrompido:
            resultados[p.cenario.lixeira] = "interrompido"
        except Exception as e:  # noqa: BLE001
            resultados[p.cenario.lixeira] = f"ERRO: {e!r}"

    inicio = time.time()

    with TravaDeProcesso(diretorio_estado):
        # Autenticação e vínculo de cada dispositivo ANTES de gravar qualquer leitura.
        for p, emissor, _ in execucoes:
            if not emissor.verificar(1):
                print(f"ABORTADO: {p.cenario.dispositivo} não passou na verificação de token/vínculo. Nada foi gravado.")

                return 3

        with ThreadPoolExecutor(max_workers=len(execucoes), thread_name_prefix="demo") as pool:
            futuros = [pool.submit(rodar, *e) for e in execucoes]

            try:
                for f in futuros:
                    f.result()
            except KeyboardInterrupt:
                parada.set()

                for f in futuros:
                    f.result()

    print(f"\n=== resumo ({time.time() - inicio:.0f} s) ===")

    for lixeira, r in resultados.items():
        print(f"{lixeira}: {r}")

    return 0 if all(isinstance(r, dict) and not r["rejeitadas"] for r in resultados.values()) else 2


if __name__ == "__main__":
    sys.exit(main())
