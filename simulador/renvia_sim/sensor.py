"""O que o sensor e o Wi-Fi do ESP32 simulado entregam: distância bruta e rssi.

Tudo aqui é HIPÓTESE sobre o firmware final: o atual (firmware/src/main.cpp) ainda só lê o
HC-SR04 uma vez por segundo e mostra no OLED, sem filtro nem envio à API, e o contrato só diz
"ex.: mediana" (§12.2). Quando o firmware completo existir, este módulo se ajusta a ele, e não
o contrário. As leituras são funções puras de (semente, instante): reproduzíveis.
"""

import functools
import math
import random
import statistics
from dataclasses import dataclass

N_AMOSTRAS = 5
SIGMA_AMOSTRA_MM = 3.0  # ordem de grandeza da especificação do HC-SR04; a calibrar com o hardware
SIGMA_SUPERFICIE_MM = 6.0  # superfície do lixo irregular: comum às amostras do ciclo
P_AMOSTRA_FALHA = 0.02  # eco perdido numa amostra
P_OUTLIER = 0.003  # eco desviado: o ciclo todo sai errado por 40 a 100 mm
P_FALHA_TOTAL = 0.005  # sensor falhou no ciclo: não há leitura
DISTANCIA_MIN_MM = 20  # mínimo do HC-SR04
DISTANCIA_MAX_MM = 4000


@dataclass(frozen=True)
class Medicao:
    distancia_mm: int
    distancia_desvio_mm: int
    leituras_rejeitadas: int


def _arredondar(valor: float) -> int:
    """Meio-ponto para cima (round() do Python arredonda para o par)."""
    return int(math.floor(valor + 0.5))


def medir(semente: str, instante_s: int, distancia_verdadeira_mm: float) -> Medicao | None:
    """Um ciclo de medição: 5 amostras, mediana das válidas. None = o sensor falhou no ciclo."""
    rng = random.Random(f"{semente}|sensor|{instante_s}")

    if rng.random() < P_FALHA_TOTAL:
        return None

    superficie = rng.gauss(0, SIGMA_SUPERFICIE_MM)

    if rng.random() < P_OUTLIER:
        superficie += rng.choice((-1, 1)) * rng.uniform(40, 100)

    validas = []
    rejeitadas = 0

    for _ in range(N_AMOSTRAS):
        if rng.random() < P_AMOSTRA_FALHA:
            rejeitadas += 1
            continue

        validas.append(distancia_verdadeira_mm + superficie + rng.gauss(0, SIGMA_AMOSTRA_MM))

    if not validas:
        return None

    desvio = statistics.pstdev(validas) if len(validas) > 1 else 0.0
    # A distância pode passar um pouco da altura útil (lixeira vazia com ruído): é proposital.
    # O backend limita só a ocupação; distancia_mm é gravada como veio.
    distancia = min(DISTANCIA_MAX_MM, max(DISTANCIA_MIN_MM, _arredondar(statistics.median(validas))))

    return Medicao(distancia, _arredondar(desvio), rejeitadas)


@functools.lru_cache(maxsize=None)
def _perfil_de_sinal(semente: str) -> tuple[float, float, float]:
    rng = random.Random(f"{semente}|rssi-base")

    return rng.uniform(-75, -50), rng.uniform(0, 2 * math.pi), rng.uniform(0, 2 * math.pi)


def rssi(semente: str, instante_s: int) -> int:
    """Base por dispositivo, deriva lenta (períodos de 6 h e 31 h) e ruído de cerca de 1,5 dB."""
    base, fase1, fase2 = _perfil_de_sinal(semente)
    deriva = 3 * math.sin(2 * math.pi * instante_s / (6 * 3600) + fase1) + 2 * math.sin(
        2 * math.pi * instante_s / (31 * 3600) + fase2
    )
    ruido = random.Random(f"{semente}|rssi|{instante_s}").gauss(0, 1.5)

    return min(-40, max(-90, _arredondar(base + deriva + ruido)))
