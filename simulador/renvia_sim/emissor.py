"""Emissor: gera os lotes de uma campanha, respeita o ritmo da API e interpreta as respostas
como o firmware fará (contrato §5.5, §8 e §12.3).

Regras que valem aqui:
- `aceita`, `duplicada` e `rejeitada` são todos finais: nenhum item é reenviado por causa disso.
- `rejeitada` é bug do simulador e é BARULHENTA: log de erro, saída diferente de zero e, por
  padrão, o dispositivo para na primeira.
- O reenvio de um lote usa SEMPRE as mesmas chaves (boot_count, sequencia): a idempotência da
  API resolve qualquer dúvida sobre se o primeiro envio foi gravado.
- Nada de acessar o banco, calcular ocupação ou peso, ou usar rota diferente da do ESP32.
"""

import logging
import random
import threading
import time
from contextlib import nullcontext
from dataclasses import dataclass

from . import FIRMWARE, sensor, tempo
from .cliente_api import ClienteApi, Resposta
from .credenciais import Credencial
from .estado import Campanha, EstadoDispositivo
from .mundo import Mundo
from .perfis import PERFIS

LOTE_MAX = 50  # contrato §5.4
MARGEM_FIM_S = 90  # o histórico termina um pouco antes de agora (limite futuro: 5 min, mais o jitter)
RECUPERAR_MAX_S = 7 * 86400  # o tempo real só recupera lacunas de até 7 dias; além disso, use historico
INTERVALO_MIN_S = 10  # contrato §5.8: ignorar intervalos menores
MAX_429_SEGUIDOS = 5
MAX_TENTATIVAS_SERVIDOR = 6
TETO_BACKOFF_S = 60
TETO_RETRY_AFTER_S = 120

SAIDA_OK = 0
SAIDA_REJEITADA = 2
SAIDA_FALHA = 3


class ParadaDoDispositivo(Exception):
    """Este dispositivo não deve continuar. Os outros seguem."""

    def __init__(self, codigo_saida: int, motivo: str):
        super().__init__(motivo)
        self.codigo_saida = codigo_saida
        self.motivo = motivo


class Interrompido(Exception):
    """Ctrl-C ou pedido de parada: sai sem erro, com o estado já gravado."""


@dataclass
class Resumo:
    aceitas: int = 0
    duplicadas: int = 0
    rejeitadas: int = 0
    falhas_sensor: int = 0
    lotes: int = 0


class Emissor:
    def __init__(
        self,
        credencial: Credencial,
        estado: EstadoDispositivo,
        cliente: ClienteApi,
        *,
        semente_global: str = "1",
        passo_minimo_s: float = 6.5,
        sem_enviar: bool = False,
        tolerar_rejeicoes: bool = False,
        semaforo: threading.Semaphore | None = None,
        parada: threading.Event | None = None,
        relogio=time.time,
        dormir=None,
    ):
        self.cred = credencial
        self.estado = estado
        self.cliente = cliente
        self.semente = f"renvia-sim|{credencial.lixeira_codigo}|{semente_global}"
        self.mundo = Mundo(
            self.semente,
            PERFIS[credencial.perfil],
            credencial.iniciada_em_s,
            credencial.altura_util_mm,
            credencial.zona_morta_mm,
        )
        self.passo_minimo_s = passo_minimo_s
        self.sem_enviar = sem_enviar
        self.tolerar_rejeicoes = tolerar_rejeicoes
        self.semaforo = semaforo
        self.parada = parada or threading.Event()
        self.relogio = relogio
        self._dormir_externo = dormir
        self.resumo = Resumo()
        self.log = logging.getLogger(credencial.dispositivo_codigo)
        self._ultimo_envio = float("-inf")
        self._amostra_mostrada = False

    # ---- tempo e ritmo ---------------------------------------------------------------------

    def _agora(self) -> int:
        return int(self.relogio())

    def _dormir(self, segundos: float) -> None:
        if segundos <= 0:
            return

        if self._dormir_externo is not None:
            self._dormir_externo(segundos)
        elif self.parada.wait(segundos):
            raise Interrompido()

    def _checar_parada(self) -> None:
        if self.parada.is_set():
            raise Interrompido()

    @staticmethod
    def _jitter_maximo(intervalo_s: int) -> int:
        return min(3, intervalo_s // 4)

    def _jitter(self, nominal_s: int, intervalo_s: int) -> int:
        """Deslocamento fixo do instante nominal (o timer de um ESP32 não é exato)."""
        maximo = self._jitter_maximo(intervalo_s)

        if maximo == 0:
            return 0

        return random.Random(f"{self.semente}|jitter|{intervalo_s}|{nominal_s}").randint(-maximo, maximo)

    def _medido_em(self, campanha: Campanha, sequencia: int) -> int:
        nominal = campanha.nominal(sequencia)

        return nominal + self._jitter(nominal, campanha.intervalo_s)

    def _requisitar(self, enviar) -> Resposta:
        """Toda requisição autenticada: espera o passo mínimo, ocupa uma vaga de concorrência."""
        self._dormir(self._ultimo_envio + self.passo_minimo_s - self.relogio())

        with self.semaforo if self.semaforo is not None else nullcontext():
            # O passo é medido entre INÍCIOS reais de requisição, depois de obter a vaga.
            self._ultimo_envio = self.relogio()

            return enviar()

    # ---- leitura sintética -----------------------------------------------------------------

    def _item(self, campanha: Campanha, sequencia: int) -> dict | None:
        """O item de leitura da sequência, ou None se o sensor falhou no ciclo. Sempre bruto."""
        t = self._medido_em(campanha, sequencia)
        medicao = sensor.medir(self.semente, t, self.mundo.distancia_verdadeira_mm(t))

        if medicao is None:
            return None

        return {
            "boot_count": campanha.boot_count,
            "sequencia": sequencia,
            "medido_em": tempo.iso(t),
            "distancia_mm": medicao.distancia_mm,
            "rssi": sensor.rssi(self.semente, t),
            "distancia_desvio_mm": medicao.distancia_desvio_mm,
            "leituras_rejeitadas": medicao.leituras_rejeitadas,
        }

    def _slots_pendentes(self, intervalo_s: int, inicio_s: int, fim_s: int) -> list[int]:
        """Instantes nominais da grade (múltiplos do intervalo) de [inicio, fim] ainda não confirmados."""
        jitter = self._jitter_maximo(intervalo_s)
        primeiro = -(-(inicio_s + jitter) // intervalo_s)
        ultimo = (fim_s - jitter) // intervalo_s

        return [m * intervalo_s for m in range(primeiro, ultimo + 1) if not self.estado.coberto(m * intervalo_s)]

    # ---- envio de um lote ------------------------------------------------------------------

    def _enviar_lote(self, campanha: Campanha, sequencias: list[int], esperada_duplicada: bool = False) -> dict | None:
        """Envia as sequências da campanha. Devolve o JSON da resposta (None se nada foi enviado)."""
        itens = []

        for sequencia in sequencias:
            item = self._item(campanha, sequencia)

            if item is None:
                # Contrato §12.2: a sequência avança mesmo no ciclo em que o sensor falhou.
                self.resumo.falhas_sensor += 1
            else:
                itens.append(item)

        if not itens:
            self.estado.confirmar(campanha, sequencias)

            return None

        if self.sem_enviar:
            if not self._amostra_mostrada:
                self.log.info("[sem-enviar] primeiro item que seria enviado: %s", itens[0])
                self._amostra_mostrada = True

            self.resumo.aceitas += len(itens)
            self.estado.confirmar(campanha, sequencias)

            return None

        # Antes de enviar: se o processo cair agora, o próximo início reenvia ESTE lote, com as mesmas chaves.
        self.estado.registrar_em_voo(campanha, sequencias)
        resposta, ambiguo = self._postar(itens, esperada_duplicada)
        aceitas, duplicadas, rejeitadas = self._interpretar(resposta, itens, ambiguo)

        resumo_do_lote = f"aceitas={aceitas} duplicadas={duplicadas} rejeitadas={rejeitadas}"
        detalhe = f" distancia={itens[0]['distancia_mm']}mm rssi={itens[0]['rssi']}" if len(itens) == 1 else ""
        self.log.info(
            "lote boot_count=%d sequencia %d..%d: %d itens, %s, HTTP %d em %.0f ms%s",
            campanha.boot_count, sequencias[0], sequencias[-1], len(itens), resumo_do_lote,
            resposta.status, resposta.duracao_s * 1000, detalhe,
        )

        if rejeitadas and not self.tolerar_rejeicoes:
            # Sem confirmar: o lote continua 'em voo' e será reenviado depois que o bug for corrigido.
            raise ParadaDoDispositivo(SAIDA_REJEITADA, f"{rejeitadas} leitura(s) rejeitada(s) pela API: bug do simulador.")

        self.estado.confirmar(campanha, sequencias)
        self.resumo.lotes += 1

        return resposta.json

    def _postar(self, itens: list[dict], ambiguo: bool) -> tuple[Resposta, bool]:
        """POST do lote com as retentativas do contrato (§12.3). Reenvia SEMPRE o mesmo corpo.

        `ambiguo` fica verdadeiro quando uma tentativa terminou sem resposta clara: a API pode ter
        gravado, e a próxima resposta pode legitimamente trazer 'duplicada'.
        """
        corpo = {"firmware": FIRMWARE, "leituras": itens}
        falhas_de_servidor = 0
        seguidos_429 = 0

        while True:
            self._checar_parada()
            resposta = self._requisitar(lambda: self.cliente.post_json("/api/v1/telemetria", corpo))

            if resposta.status == 200:
                if not isinstance(resposta.json, dict) or not isinstance(resposta.json.get("resultados"), list):
                    raise ParadaDoDispositivo(SAIDA_FALHA, "HTTP 200 sem 'resultados': violação do contrato.")

                return resposta, ambiguo

            if resposta.status == 429:
                seguidos_429 += 1

                if seguidos_429 > MAX_429_SEGUIDOS:
                    raise ParadaDoDispositivo(SAIDA_FALHA, f"{MAX_429_SEGUIDOS} respostas 429 seguidas: o ritmo está errado.")

                espera = min(max(resposta.retry_after_s() or 60, 1), TETO_RETRY_AFTER_S) + 1
                self.log.warning("HTTP 429: aguardando %.0f s (Retry-After) e reenviando o mesmo lote.", espera)
                self._dormir(espera)
                continue

            seguidos_429 = 0

            if resposta.status is None or resposta.status >= 500:
                ambiguo = True
                falhas_de_servidor += 1

                if falhas_de_servidor > MAX_TENTATIVAS_SERVIDOR:
                    raise ParadaDoDispositivo(SAIDA_FALHA, f"API indisponível após {MAX_TENTATIVAS_SERVIDOR} tentativas ({self._descrever(resposta)}).")

                espera = min(TETO_BACKOFF_S, 5 * 2 ** (falhas_de_servidor - 1))
                self.log.warning("%s: nova tentativa em %.0f s (%d/%d).", self._descrever(resposta), espera, falhas_de_servidor, MAX_TENTATIVAS_SERVIDOR)
                self._dormir(espera)
                continue

            self._falha_definitiva(resposta)

    def _falha_definitiva(self, resposta: Resposta) -> None:
        codigo = self._codigo_de_erro(resposta)

        if resposta.status in (401, 403):
            dica = (
                f"rode 'php artisan renvia:provisionar-simulados --rotacionar={self.cred.dispositivo_codigo}'"
                if resposta.status == 401
                else "reative o dispositivo no backend"
            )
            raise ParadaDoDispositivo(SAIDA_FALHA, f"HTTP {resposta.status} {codigo}: credencial recusada; {dica}.")

        if resposta.status == 409:
            raise ParadaDoDispositivo(SAIDA_FALHA, f"HTTP 409 {codigo}: sem instalação ativa; rode renvia:provisionar-simulados.")

        raise ParadaDoDispositivo(
            SAIDA_FALHA,
            f"HTTP {resposta.status} {codigo}: erro do simulador, não será reenviado igual. Corpo: {resposta.texto[:300]}",
        )

    def _interpretar(self, resposta: Resposta, itens: list[dict], ambiguo: bool) -> tuple[int, int, int]:
        resultados = resposta.json["resultados"]

        if len(resultados) != len(itens):
            raise ParadaDoDispositivo(SAIDA_FALHA, f"A API devolveu {len(resultados)} resultados para {len(itens)} itens.")

        aceitas = duplicadas = rejeitadas = 0

        for item, resultado in zip(itens, resultados):
            if (
                not isinstance(resultado, dict)
                or resultado.get("boot_count") != item["boot_count"]
                or resultado.get("sequencia") != item["sequencia"]
            ):
                raise ParadaDoDispositivo(SAIDA_FALHA, f"Resultado fora de ordem ou inconsistente para o item {item['sequencia']}.")

            status = resultado.get("status")

            if status == "aceita":
                aceitas += 1
            elif status == "duplicada":
                duplicadas += 1

                if not ambiguo:
                    self.log.warning(
                        "duplicada INESPERADA (boot_count=%d, sequencia=%d): a leitura nova pode ter sido descartada. "
                        "Estado perdido ou dois simuladores com a mesma chave?",
                        item["boot_count"], item["sequencia"],
                    )
            elif status == "rejeitada":
                rejeitadas += 1
                self.log.error("REJEITADA pelo backend: %s | item enviado: %s", resultado.get("erro"), item)
            else:
                raise ParadaDoDispositivo(SAIDA_FALHA, f"Status de item desconhecido: {status!r}.")

        self.resumo.aceitas += aceitas
        self.resumo.duplicadas += duplicadas
        self.resumo.rejeitadas += rejeitadas

        return aceitas, duplicadas, rejeitadas

    @staticmethod
    def _codigo_de_erro(resposta: Resposta) -> str:
        if isinstance(resposta.json, dict) and isinstance(resposta.json.get("erro"), dict):
            return str(resposta.json["erro"].get("codigo", "?"))

        return "?"

    @staticmethod
    def _descrever(resposta: Resposta) -> str:
        return f"HTTP {resposta.status}" if resposta.status is not None else f"sem resposta ({resposta.erro})"

    def _recuperar_em_voo(self) -> None:
        """Reenvia o lote que estava em voo quando o processo anterior terminou, com as mesmas chaves."""
        voo = self.estado.em_voo()

        if voo is None or self.sem_enviar:
            return

        campanha, sequencias = voo
        self.log.warning(
            "Recuperando lote em voo (boot_count=%d, sequencia %d..%d) com as MESMAS chaves.",
            campanha.boot_count, sequencias[0], sequencias[-1],
        )
        self._enviar_lote(campanha, sequencias, esperada_duplicada=True)

    # ---- modos -----------------------------------------------------------------------------

    def verificar(self, repeticoes: int = 1) -> bool:
        """GET /health (sem autenticação: custo do framework) e GET /dispositivo (com bcrypt)."""
        for _ in range(repeticoes):
            self._checar_parada()
            saude = self.cliente.get("/api/v1/health", autenticado=False)
            resposta = self._requisitar(lambda: self.cliente.get("/api/v1/dispositivo"))
            self.log.info(
                "health: %s em %.0f ms | dispositivo: %s em %.0f ms",
                saude.status, saude.duracao_s * 1000, resposta.status, resposta.duracao_s * 1000,
            )

            if resposta.status != 200 or not isinstance(resposta.json, dict):
                try:
                    self._falha_definitiva(resposta)
                except ParadaDoDispositivo as e:
                    self.log.error("%s", e.motivo)

                return False

            dispositivo = resposta.json.get("dispositivo", {})
            lixeira = resposta.json.get("instalacao", {}).get("lixeira", {}).get("codigo")

            if (dispositivo.get("codigo"), dispositivo.get("tipo"), lixeira) != (
                self.cred.dispositivo_codigo, "simulado", self.cred.lixeira_codigo,
            ):
                self.log.error("A API respondeu %s/%s/%s; esperado %s/simulado/%s.", dispositivo.get("codigo"), dispositivo.get("tipo"), lixeira, self.cred.dispositivo_codigo, self.cred.lixeira_codigo)

                return False

        return True

    def historico(self, dias: int) -> None:
        """Preenche [agora − dias, agora], só o que ainda não foi confirmado, em lotes de 50."""
        self._recuperar_em_voo()

        agora = self._agora()
        intervalo = self.cred.intervalo_envio_s
        # Nunca antes do início da instalação: o banco aceitaria, mas seria incoerente.
        inicio = max(agora - dias * 86400, self.cred.iniciada_em_s)
        slots = self._slots_pendentes(intervalo, inicio, agora - MARGEM_FIM_S)

        if not slots:
            self.log.info("Nada pendente em %d dia(s): o período já está coberto.", dias)

            return

        campanha = self.estado.campanha_retomavel(intervalo, slots[0])
        retomada = campanha is not None

        if campanha is None:
            campanha = self.estado.nova_campanha(slots[0], intervalo, agora)

        self.log.info(
            "Campanha %s: boot_count=%d, início %s, intervalo %d s, %d instante(s) a enviar.",
            "RETOMADA" if retomada else "nova", campanha.boot_count, tempo.iso(campanha.instante_inicial_s), intervalo, len(slots),
        )

        for i in range(0, len(slots), LOTE_MAX):
            self._checar_parada()
            self._enviar_lote(campanha, [campanha.sequencia(n) for n in slots[i:i + LOTE_MAX]])

        self.estado.concluir(campanha)

    def continuo(self, intervalo_s: int | None = None, ciclos: int | None = None) -> None:
        """Uma leitura por intervalo, no relógio real. Cada execução é um boot novo (campanha nova)."""
        self._recuperar_em_voo()

        sobrescrito = intervalo_s is not None
        intervalo = intervalo_s if sobrescrito else self.cred.intervalo_envio_s
        agora = self._agora()
        fim_coberto = self.estado.fim_coberto()
        primeiro_possivel = -(-(self.cred.iniciada_em_s + self._jitter_maximo(intervalo)) // intervalo)

        if not sobrescrito and fim_coberto is not None and 0 < agora - fim_coberto <= RECUPERAR_MAX_S:
            # Como um store-and-forward: envia o que ficou para trás desde o último instante confirmado.
            slot = fim_coberto // intervalo + 1
        else:
            if not sobrescrito and fim_coberto is not None and agora - fim_coberto > RECUPERAR_MAX_S:
                self.log.warning("Lacuna de mais de 7 dias desde o último envio: use 'historico' para preenchê-la.")

            # O último instante cujo medido_em já passou.
            slot = max((agora - self._jitter_maximo(intervalo)) // intervalo, primeiro_possivel)

        campanha = None
        processados = 0

        while ciclos is None or processados < ciclos:
            self._checar_parada()
            lote = []

            while len(lote) < LOTE_MAX and (ciclos is None or processados + len(lote) < ciclos):
                nominal = slot * intervalo

                if nominal + self._jitter(nominal, intervalo) > self.relogio():
                    break

                slot += 1

                if not self.estado.coberto(nominal):
                    lote.append(nominal)

            if not lote:
                proximo = slot * intervalo + self._jitter(slot * intervalo, intervalo)
                self._dormir(max(0.2, proximo - self.relogio()))
                continue

            if campanha is None:
                campanha = self.estado.nova_campanha(lote[0], intervalo, self._agora())
                self.log.info(
                    "Campanha nova: boot_count=%d, início %s, intervalo %d s.",
                    campanha.boot_count, tempo.iso(campanha.instante_inicial_s), intervalo,
                )

            resposta = self._enviar_lote(campanha, [campanha.sequencia(n) for n in lote])
            processados += len(lote)

            novo = self._intervalo_da_resposta(resposta)

            if not sobrescrito and novo is not None and novo != intervalo:
                # O intervalo mudou no backend: grade nova, campanha nova (outra identidade de chaves).
                self.log.warning("O backend mudou intervalo_envio_s de %d para %d s: nova campanha.", intervalo, novo)
                self.estado.concluir(campanha)
                campanha = None
                intervalo = novo
                slot = lote[-1] // intervalo + 1

        if campanha is not None:
            self.estado.concluir(campanha)

    @staticmethod
    def _intervalo_da_resposta(resposta: dict | None) -> int | None:
        if not isinstance(resposta, dict):
            return None

        valor = (resposta.get("configuracao") or {}).get("intervalo_envio_s")

        return valor if isinstance(valor, int) and valor >= INTERVALO_MIN_S else None
