"""Cliente HTTP da API do RenVia, só com a biblioteca padrão.

Não interpreta o contrato: devolve status, corpo e tempo gasto. Quem decide o que fazer com cada
resposta é o emissor. Falha de rede (conexão recusada, timeout, queda) vira Resposta com status None.
"""

import http.client
import json
import statistics
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

from . import __version__


@dataclass(frozen=True)
class Resposta:
    status: int | None
    json: object | None
    cabecalhos: dict
    texto: str
    duracao_s: float
    erro: str | None = None

    def retry_after_s(self) -> float | None:
        valor = {k.lower(): v for k, v in self.cabecalhos.items()}.get("retry-after")

        try:
            return float(valor) if valor is not None else None
        except ValueError:
            return None


@dataclass
class RegistroDeLatencia:
    """Tempos de todas as requisições, de todos os dispositivos (para o resumo final)."""

    itens: list = field(default_factory=list)
    _trava: threading.Lock = field(default_factory=threading.Lock)

    def anotar(self, rotulo: str, duracao_s: float, status: int | None) -> None:
        with self._trava:
            self.itens.append((rotulo, duracao_s, status))

    def resumo(self) -> dict:
        """Por rótulo: n, min, média, p50, p95, máx em ms. Só requisições que receberam resposta."""
        por_rotulo: dict = {}

        for rotulo, duracao, status in self.itens:
            if status is not None:
                por_rotulo.setdefault(rotulo, []).append(duracao * 1000)

        resumo = {}

        for rotulo, valores in sorted(por_rotulo.items()):
            valores.sort()
            resumo[rotulo] = {
                "n": len(valores),
                "min": valores[0],
                "media": statistics.fmean(valores),
                "p50": statistics.median(valores),
                "p95": valores[min(len(valores) - 1, int(round(0.95 * (len(valores) - 1))))],
                "max": valores[-1],
            }

        return resumo


class ClienteApi:
    def __init__(self, url_base: str, token: str | None, timeout_s: float, latencias: RegistroDeLatencia | None = None):
        self._url_base = url_base.rstrip("/")
        self._token = token
        self._timeout_s = timeout_s
        self._latencias = latencias

    def get(self, caminho: str, autenticado: bool = True) -> Resposta:
        return self._requisitar("GET", caminho, None, autenticado)

    def post_json(self, caminho: str, corpo: dict) -> Resposta:
        return self._requisitar("POST", caminho, corpo, True)

    def _requisitar(self, metodo: str, caminho: str, corpo: dict | None, autenticado: bool) -> Resposta:
        cabecalhos = {"Accept": "application/json", "User-Agent": f"renvia-sim/{__version__}"}
        dados = None

        if corpo is not None:
            dados = json.dumps(corpo, separators=(",", ":")).encode("utf-8")
            cabecalhos["Content-Type"] = "application/json"

        if autenticado and self._token:
            cabecalhos["Authorization"] = f"Bearer {self._token}"

        pedido = urllib.request.Request(self._url_base + caminho, data=dados, method=metodo, headers=cabecalhos)
        inicio = time.perf_counter()

        try:
            with urllib.request.urlopen(pedido, timeout=self._timeout_s) as resposta:
                status, bruto, recebidos = resposta.status, resposta.read(), dict(resposta.headers)
        except urllib.error.HTTPError as e:
            # 4xx e 5xx chegam aqui como exceção, mas são respostas completas.
            try:
                status, bruto, recebidos = e.code, e.read(), dict(e.headers)
            except (OSError, http.client.HTTPException) as erro_de_leitura:
                return self._resposta_de_erro(metodo, caminho, inicio, repr(erro_de_leitura))
            finally:
                e.close()  # senão o socket só é liberado pelo coletor de lixo
        except (OSError, http.client.HTTPException) as e:
            # URLError, timeout, conexão recusada ou derrubada no meio da resposta.
            return self._resposta_de_erro(metodo, caminho, inicio, repr(e))

        duracao = time.perf_counter() - inicio
        texto = bruto.decode("utf-8", errors="replace")

        try:
            conteudo = json.loads(texto)
        except ValueError:
            conteudo = None

        self._anotar(metodo, caminho, duracao, status)

        return Resposta(status, conteudo, recebidos, texto, duracao)

    def _resposta_de_erro(self, metodo: str, caminho: str, inicio: float, erro: str) -> Resposta:
        duracao = time.perf_counter() - inicio
        self._anotar(metodo, caminho, duracao, None)

        return Resposta(None, None, {}, "", duracao, erro)

    def _anotar(self, metodo: str, caminho: str, duracao: float, status: int | None) -> None:
        if self._latencias is not None:
            self._latencias.anotar(f"{metodo} {caminho}", duracao, status)
