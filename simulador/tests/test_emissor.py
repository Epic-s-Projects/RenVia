"""O emissor contra uma API falsa que imita a idempotência do backend.

Relógio e esperas são falsos: o teste não dorme de verdade, mas as esperas são registradas e conferidas.
"""

import logging
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from renvia_sim import tempo
from renvia_sim.cliente_api import ClienteApi
from renvia_sim.credenciais import Credencial
from renvia_sim.emissor import SAIDA_FALHA, SAIDA_REJEITADA, Emissor, Interrompido, ParadaDoDispositivo
from renvia_sim.estado import EstadoDispositivo

from .api_falsa import ApiFalsa

AGORA = tempo.epoch("2026-10-30T18:00:00Z")
TOKEN = "1." + "a" * 43


class RelogioFalso:
    def __init__(self, t: float = AGORA):
        self.t = float(t)
        self.esperas: list[float] = []

    def __call__(self) -> float:
        return self.t

    def dormir(self, segundos: float) -> None:
        self.esperas.append(segundos)
        self.t += segundos


class CapturaDeLog(logging.Handler):
    def __init__(self):
        super().__init__(logging.WARNING)
        self.mensagens: list[str] = []

    def emit(self, registro):
        self.mensagens.append(registro.getMessage())


class EmissorTest(unittest.TestCase):
    def setUp(self):
        self._pasta = tempfile.TemporaryDirectory()
        self.addCleanup(self._pasta.cleanup)
        self.dir = Path(self._pasta.name)
        self.api = ApiFalsa(TOKEN)
        self.addCleanup(self.api.parar)
        self.relogio = RelogioFalso()
        self.log = CapturaDeLog()
        logging.getLogger("SIM-002").addHandler(self.log)
        self.addCleanup(logging.getLogger("SIM-002").removeHandler, self.log)

    def credencial(self, dias_de_instalacao: int = 10, token: str = TOKEN) -> Credencial:
        return Credencial("REN-002", "SIM-002", 1, token, "refeitorio", 260, 20, 900, AGORA - dias_de_instalacao * 86400)

    def emissor(self, classe=Emissor, estado: EstadoDispositivo | None = None, credencial: Credencial | None = None, **kw) -> Emissor:
        credencial = credencial or self.credencial()

        return classe(
            credencial,
            estado or EstadoDispositivo(self.dir, "SIM-002"),
            ClienteApi(self.api.url_base, credencial.token, 5),
            passo_minimo_s=kw.pop("passo_minimo_s", 0),
            relogio=self.relogio,
            dormir=self.relogio.dormir,
            **kw,
        )

    def medidos(self) -> list[int]:
        return [tempo.epoch(i["medido_em"]) for i in self.api.leituras.values()]

    def instantes(self, dias: int, dias_de_instalacao: int = 10) -> int:
        """Quantos instantes da grade de 900 s cabem na janela do histórico (jitter de até 3 s)."""
        inicio = max(AGORA - dias * 86400, AGORA - dias_de_instalacao * 86400)
        fim = AGORA - 90

        return (fim - 3) // 900 - (-(-(inicio + 3) // 900)) + 1

    # ---- histórico -------------------------------------------------------------------------

    def test_historico_envia_lotes_de_ate_50_e_a_api_grava_tudo(self):
        e = self.emissor()
        e.historico(1)

        tamanhos = [len(p["corpo"]["leituras"]) for p in self.api.posts]
        self.assertGreaterEqual(len(tamanhos), 2)
        self.assertTrue(all(0 < n <= 50 for n in tamanhos))
        self.assertEqual(sum(tamanhos), len(self.api.leituras))
        self.assertEqual(len(self.api.leituras), e.resumo.aceitas)
        self.assertEqual((0, 0), (e.resumo.rejeitadas, e.resumo.duplicadas))
        # Cada instante da grade vira leitura ou falha de sensor (que consome sequência sem enviar).
        self.assertEqual(self.instantes(1), len(self.api.leituras) + e.resumo.falhas_sensor)

    def test_o_payload_e_so_bruto_e_segue_o_contrato(self):
        self.emissor().historico(1)
        proibidos = {"ocupacao_pct", "peso_kg", "lixeira_id", "organizacao_id", "instalacao_id"}

        for post in self.api.posts:
            self.assertEqual({"firmware", "leituras"}, set(post["corpo"]))
            for item in post["corpo"]["leituras"]:
                self.assertFalse(proibidos & set(item))
                self.assertRegex(item["medido_em"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
                self.assertTrue(all(isinstance(item[c], int) and not isinstance(item[c], bool) for c in ("boot_count", "sequencia", "distancia_mm", "rssi")))
                self.assertTrue(-127 <= item["rssi"] <= 0)

    def test_instantes_ficam_na_janela_da_instalacao_e_do_limite_futuro(self):
        credencial = self.credencial(dias_de_instalacao=2)
        self.emissor(credencial=credencial).historico(30)  # pede 30 dias, a instalação tem 2

        medidos = self.medidos()
        self.assertGreaterEqual(min(medidos), credencial.iniciada_em_s)
        self.assertLessEqual(max(medidos), AGORA)  # nunca no futuro
        self.assertGreater(min(medidos), tempo.epoch("2025-01-01T00:00:00Z"))
        self.assertLessEqual(len(medidos), 2 * 96)

    def test_repetir_o_historico_nao_envia_nada(self):
        self.emissor().historico(1)
        posts, leituras = len(self.api.posts), dict(self.api.leituras)

        self.emissor().historico(1)

        self.assertEqual(posts, len(self.api.posts))
        self.assertEqual(leituras, self.api.leituras)

    def test_ampliar_o_periodo_envia_so_o_que_falta_sem_duplicar_instantes(self):
        primeiro = self.emissor()
        primeiro.historico(1)

        segundo = self.emissor()
        segundo.historico(2)

        medidos = self.medidos()
        self.assertEqual(len(medidos), len(set(medidos)), "o mesmo instante foi enviado duas vezes")
        self.assertEqual(0, segundo.resumo.duplicadas)
        # Os dois dias, cada instante uma única vez: leitura ou falha de sensor.
        falhas = primeiro.resumo.falhas_sensor + segundo.resumo.falhas_sensor
        self.assertEqual(self.instantes(2), len(medidos) + falhas)

    def test_campanhas_diferentes_tem_boot_count_diferente(self):
        self.emissor().historico(1)
        self.relogio.t += 120
        self.emissor().historico(2)

        boots = Counter(boot for boot, _ in self.api.leituras)
        self.assertEqual(2, len(boots))

    def test_estado_perdido_nao_descarta_leitura_em_silencio(self):
        """Sem o arquivo de estado o período é reenviado, mas com chaves NOVAS: nada vira 'duplicada'."""
        primeiro = self.emissor()
        primeiro.historico(1)
        gravadas = len(self.api.leituras)

        for arquivo in self.dir.glob("*.json"):
            arquivo.unlink()

        self.relogio.t += 3600
        depois = self.emissor()
        depois.historico(1)

        self.assertEqual(0, depois.resumo.duplicadas)
        self.assertEqual([], [m for m in self.log.mensagens if "INESPERADA" in m])
        # O custo do estado perdido é DUPLICAR o período (detectável por SQL e corrigível com
        # renvia:limpar-simulados), nunca perder dado novo sem aviso.
        self.assertGreater(len(self.api.leituras), gravadas)

    def test_sequencia_e_o_indice_do_instante_dentro_da_campanha(self):
        self.emissor().historico(1)
        itens = sorted(self.api.leituras.values(), key=lambda i: i["sequencia"])

        for a, b in zip(itens, itens[1:]):
            passos = b["sequencia"] - a["sequencia"]
            decorrido = tempo.epoch(b["medido_em"]) - tempo.epoch(a["medido_em"])
            self.assertAlmostEqual(passos * 900, decorrido, delta=6)  # só o jitter de até 3 s de cada lado

    # ---- queda e retomada ------------------------------------------------------------------

    def test_resposta_perdida_reenvia_o_mesmo_lote_e_a_duplicada_e_esperada(self):
        self.api.roteiro = [("queda",)]
        e = self.emissor()
        e.historico(1)

        # O primeiro POST gravou e a resposta se perdeu; o segundo é o MESMO corpo.
        self.assertEqual(self.api.posts[0]["corpo"], self.api.posts[1]["corpo"])
        self.assertEqual(len(self.api.posts[0]["corpo"]["leituras"]), e.resumo.duplicadas)
        self.assertEqual([], [m for m in self.log.mensagens if "INESPERADA" in m])
        self.assertEqual(self.instantes(1), len(self.api.leituras) + e.resumo.falhas_sensor)

    def test_duplicada_fora_de_uma_retentativa_avisa(self):
        e = self.emissor()
        e.historico(1)
        primeira = self.api.posts[0]["corpo"]["leituras"]

        # Alguém reenvia as mesmas chaves num lote "novo": a API descarta e o simulador precisa gritar.
        campanha = e.estado.campanha(primeira[0]["boot_count"])
        e._enviar_lote(campanha, [i["sequencia"] for i in primeira])

        self.assertTrue([m for m in self.log.mensagens if "INESPERADA" in m])

    def test_retomada_apos_interrupcao_continua_a_mesma_campanha(self):
        class Cai(Emissor):
            lotes = 0

            def _enviar_lote(self, *args, **kw):
                resposta = super()._enviar_lote(*args, **kw)
                Cai.lotes += 1

                if Cai.lotes == 1:
                    raise Interrompido()

                return resposta

        que_cai = self.emissor(Cai)

        with self.assertRaises(Interrompido):
            que_cai.historico(2)

        boot_da_primeira = {boot for boot, _ in self.api.leituras}
        self.assertEqual(1, len(boot_da_primeira))
        gravadas_antes = len(self.api.leituras)

        retomado = self.emissor()
        retomado.historico(2)

        self.assertEqual(boot_da_primeira, {boot for boot, _ in self.api.leituras}, "a retomada abriu outra campanha")
        self.assertGreater(len(self.api.leituras), gravadas_antes)
        self.assertEqual(0, retomado.resumo.duplicadas)
        self.assertEqual(len(self.medidos()), len(set(self.medidos())))
        falhas = que_cai.resumo.falhas_sensor + retomado.resumo.falhas_sensor
        self.assertEqual(self.instantes(2), len(self.api.leituras) + falhas)

    def test_lote_em_voo_de_uma_execucao_anterior_e_reenviado_com_as_mesmas_chaves(self):
        estado = EstadoDispositivo(self.dir, "SIM-002")
        campanha = estado.nova_campanha(AGORA - 5 * 900, 900, AGORA)
        estado.registrar_em_voo(campanha, [0, 1, 2])  # o processo caiu antes de saber se a API gravou

        self.emissor(estado=EstadoDispositivo(self.dir, "SIM-002")).historico(1)

        primeiro = self.api.posts[0]["corpo"]["leituras"]
        self.assertEqual({campanha.boot_count}, {i["boot_count"] for i in primeiro})
        self.assertTrue(primeiro and {i["sequencia"] for i in primeiro} <= {0, 1, 2})

    # ---- respostas -------------------------------------------------------------------------

    def test_429_espera_o_retry_after_e_reenvia_o_mesmo_lote(self):
        self.api.roteiro = [("429", 7)]
        e = self.emissor()
        e.historico(1)

        self.assertIn(8, self.relogio.esperas)  # Retry-After + 1 s
        self.assertEqual(self.api.posts[0]["corpo"], self.api.posts[1]["corpo"])
        self.assertEqual(self.instantes(1), len(self.api.leituras) + e.resumo.falhas_sensor)
        self.assertEqual(0, e.resumo.duplicadas)

    def test_5xx_faz_backoff_exponencial_e_depois_aceita(self):
        self.api.roteiro = [("500",), ("500",)]
        self.emissor().historico(1)

        self.assertEqual([5, 10], [w for w in self.relogio.esperas if w in (5, 10)][:2])
        self.assertEqual(self.api.posts[0]["corpo"], self.api.posts[2]["corpo"])

    def test_api_fora_do_ar_para_o_dispositivo_e_preserva_o_lote_em_voo(self):
        self.api.roteiro = [("500",)] * 7
        e = self.emissor()

        with self.assertRaises(ParadaDoDispositivo) as r:
            e.historico(1)

        self.assertEqual(SAIDA_FALHA, r.exception.codigo_saida)
        estado = EstadoDispositivo(self.dir, "SIM-002")
        self.assertIsNotNone(estado.em_voo())
        self.assertIsNone(estado.fim_coberto())

    def test_rejeitada_para_o_dispositivo_e_nao_confirma_o_lote(self):
        self.api.roteiro = [("rejeitar", 0)]
        e = self.emissor()

        with self.assertRaises(ParadaDoDispositivo) as r:
            e.historico(1)

        self.assertEqual(SAIDA_REJEITADA, r.exception.codigo_saida)
        self.assertEqual(1, e.resumo.rejeitadas)
        estado = EstadoDispositivo(self.dir, "SIM-002")
        self.assertIsNotNone(estado.em_voo(), "o lote precisa ser reenviado depois da correção")
        self.assertIsNone(estado.fim_coberto())

    def test_com_tolerar_rejeicoes_continua(self):
        self.api.roteiro = [("rejeitar", 0)]
        e = self.emissor(tolerar_rejeicoes=True)
        e.historico(1)

        self.assertEqual(1, e.resumo.rejeitadas)
        self.assertIsNotNone(EstadoDispositivo(self.dir, "SIM-002").fim_coberto())

    def test_401_para_o_dispositivo_com_a_instrucao_de_rotacionar(self):
        e = self.emissor(credencial=self.credencial(token="1." + "b" * 43))

        with self.assertRaises(ParadaDoDispositivo) as r:
            e.historico(1)

        self.assertEqual(SAIDA_FALHA, r.exception.codigo_saida)
        self.assertIn("--rotacionar=SIM-002", r.exception.motivo)

    def test_ritmo_minimo_entre_requisicoes_do_mesmo_dispositivo(self):
        inicios = []
        e = self.emissor(passo_minimo_s=6.5)
        original = e.cliente.post_json
        e.cliente.post_json = lambda *a, **k: (inicios.append(self.relogio.t), original(*a, **k))[1]

        e.historico(3)

        self.assertGreaterEqual(len(inicios), 5)
        self.assertTrue(all(b - a >= 6.5 for a, b in zip(inicios, inicios[1:])), inicios)

    # ---- sem enviar ------------------------------------------------------------------------

    def test_sem_enviar_nao_usa_rede_nem_grava_estado(self):
        estado = EstadoDispositivo(self.dir, "SIM-002", somente_leitura=True)
        e = self.emissor(estado=estado, sem_enviar=True)
        e.historico(1)

        self.assertEqual(0, self.api.requisicoes)
        self.assertEqual([], list(self.dir.glob("*")))
        self.assertEqual(self.instantes(1), e.resumo.aceitas + e.resumo.falhas_sensor)

    # ---- tempo real ------------------------------------------------------------------------

    def test_continuo_envia_uma_leitura_por_intervalo_numa_campanha_nova(self):
        e = self.emissor()
        e.continuo(intervalo_s=20, ciclos=3)

        itens = sorted(self.api.leituras.values(), key=lambda i: i["sequencia"])
        self.assertEqual(3, len(itens) + e.resumo.falhas_sensor)
        medidos = [tempo.epoch(i["medido_em"]) for i in itens]
        self.assertLessEqual(max(medidos), self.relogio.t)  # nenhum no futuro

        if len(itens) == 3:
            self.assertEqual([0, 1, 2], [i["sequencia"] for i in itens])
            self.assertTrue(all(14 <= b - a <= 26 for a, b in zip(medidos, medidos[1:])), medidos)

    def test_cada_execucao_do_continuo_e_um_boot_novo(self):
        self.emissor().continuo(intervalo_s=20, ciclos=2)
        self.relogio.t += 5
        self.emissor().continuo(intervalo_s=20, ciclos=2)

        self.assertGreaterEqual(len({boot for boot, _ in self.api.leituras}), 2)
        self.assertEqual(0, len([m for m in self.log.mensagens if "INESPERADA" in m]))

    def test_continuo_adota_o_intervalo_do_backend_com_campanha_nova(self):
        self.api.intervalo_envio_s = 300  # a lixeira diz 900; o backend agora diz 300
        e = self.emissor()
        e.continuo(ciclos=3)

        boots = {boot for boot, _ in self.api.leituras}
        self.assertEqual(2, len(boots), "mudar a grade precisa abrir outra campanha")

    def test_continuo_recupera_o_que_ficou_para_tras(self):
        self.emissor().historico(1)
        self.relogio.t += 3 * 3600  # o simulador ficou três horas parado

        e = self.emissor()
        e.continuo(ciclos=12)

        medidos = sorted(self.medidos())
        self.assertEqual(len(medidos), len(set(medidos)))
        self.assertGreater(max(medidos), AGORA + 2 * 3600)

    # ---- verificar -------------------------------------------------------------------------

    def test_verificar_confere_token_e_vinculo(self):
        self.assertTrue(self.emissor().verificar(2))
        self.assertFalse(self.emissor(credencial=self.credencial(token="1." + "b" * 43)).verificar())


if __name__ == "__main__":
    unittest.main()
