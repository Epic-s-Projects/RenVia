"""API falsa para testar o emissor: imita o que o backend faz com a telemetria.

Não é o backend: reproduz só o contrato necessário (autenticação por token, idempotência por
(boot_count, sequencia), 429, 5xx e queda de conexão). A idempotência segue a do PostgreSQL:
o primeiro registro vence e o reenvio volta como 'duplicada'.
"""

import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ApiFalsa:
    def __init__(self, token: str, intervalo_envio_s: int = 900):
        self.token = token
        self.intervalo_envio_s = intervalo_envio_s
        self.leituras: dict = {}  # (boot_count, sequencia) -> item
        self.posts: list = []  # corpos recebidos em /telemetria, na ordem, com o status devolvido
        self.requisicoes = 0
        # Ações para os próximos POSTs: ("429", retry_after) ("500",) ("queda",) ("rejeitar", indice)
        self.roteiro: list = []
        self._trava = threading.Lock()

        api = self

        class Manipulador(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.0"

            def log_message(self, *args):
                pass

            def _responder(self, status, corpo, cabecalhos=None):
                dados = json.dumps(corpo).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(dados)))
                for chave, valor in (cabecalhos or {}).items():
                    self.send_header(chave, valor)
                self.end_headers()
                self.wfile.write(dados)

            def _erro(self, status, codigo, cabecalhos=None):
                self._responder(status, {"erro": {"codigo": codigo, "mensagem": codigo, "detalhes": {}}}, cabecalhos)

            def _autenticado(self) -> bool:
                return self.headers.get("Authorization") == f"Bearer {api.token}"

            def do_GET(self):
                with api._trava:
                    api.requisicoes += 1

                if self.path == "/api/v1/health":
                    return self._responder(200, {"status": "ok"})

                if self.path == "/api/v1/dispositivo":
                    if not self._autenticado():
                        return self._erro(401, "nao_autenticado")

                    return self._responder(200, {
                        "dispositivo": {"id": 1, "codigo": "SIM-002", "tipo": "simulado"},
                        "instalacao": {"id": 1, "lixeira": {"codigo": "REN-002"}},
                    })

                self._erro(404, "rota_nao_encontrada")

            def do_POST(self):
                corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"null")

                with api._trava:
                    api.requisicoes += 1

                    if not self._autenticado():
                        return self._erro(401, "nao_autenticado")

                    acao = api.roteiro.pop(0) if api.roteiro else None
                    api.posts.append({"corpo": corpo, "acao": acao})

                    if acao and acao[0] == "429":
                        return self._erro(429, "limite_excedido", {"Retry-After": str(acao[1])})

                    if acao and acao[0] == "500":
                        return self._erro(500, "erro_interno")

                    resultados = []

                    for indice, item in enumerate(corpo["leituras"]):
                        chave = (item["boot_count"], item["sequencia"])
                        resultado = {"indice": indice, "boot_count": item["boot_count"], "sequencia": item["sequencia"]}

                        if acao and acao[0] == "rejeitar" and indice == acao[1]:
                            resultado |= {"status": "rejeitada", "erro": {"codigo": "validacao_falhou", "mensagem": "x", "detalhes": {}}}
                        elif chave in api.leituras:
                            resultado["status"] = "duplicada"
                        else:
                            api.leituras[chave] = item
                            resultado["status"] = "aceita"

                        resultados.append(resultado)

                    if acao and acao[0] == "queda":
                        # Gravou, mas a resposta nunca chega: o caso que a idempotência existe para resolver.
                        self.close_connection = True
                        self.connection.shutdown(socket.SHUT_RDWR)

                        return

                    contagem = [r["status"] for r in resultados]
                    self._responder(200, {
                        "resumo": {
                            "recebidas": len(resultados),
                            "aceitas": contagem.count("aceita"),
                            "duplicadas": contagem.count("duplicada"),
                            "rejeitadas": contagem.count("rejeitada"),
                        },
                        "resultados": resultados,
                        "configuracao": {"intervalo_envio_s": api.intervalo_envio_s},
                        "recebido_em": "2026-10-30T18:00:00Z",
                    })

        self._servidor = ThreadingHTTPServer(("127.0.0.1", 0), Manipulador)
        self._thread = threading.Thread(target=self._servidor.serve_forever, daemon=True)
        self._thread.start()

    @property
    def url_base(self) -> str:
        return f"http://127.0.0.1:{self._servidor.server_address[1]}"

    def parar(self) -> None:
        self._servidor.shutdown()
        self._servidor.server_close()
