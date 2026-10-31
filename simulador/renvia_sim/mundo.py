"""O mundo físico da lixeira simulada: quanto ela está cheia em cada instante.

O nível f(t) (fração do volume útil preenchida, de 0 a 1) é uma FUNÇÃO PURA de
(semente, perfil, geometria, origem, t). Cada passo de 1 minuto, a partir da origem (o início da
instalação), sorteia depósitos (Poisson) e, nas rondas, esvazia a lixeira. Como o gerador de
números aleatórios é consumido sempre na mesma ordem, o resultado não depende de quando nem de
quantas vezes o nível é consultado. Disso decorre:

- histórico e tempo real são contínuos (não há nível guardado para dar salto na junção);
- retomar depois de uma queda regenera exatamente os mesmos valores;
- o modelo é testável sem rede nem banco.

O mundo trabalha em DISTÂNCIA, como o sensor: a lixeira vazia lê `altura_util_mm`, e a cheia lê
`zona_morta_mm`. Ele nunca calcula `ocupacao_pct`, que é derivado do backend.
"""

import math
import random

from .perfis import Perfil

# Hora local = UTC-3 fixo. O Brasil não tem horário de verão desde 2019, e o Windows não traz
# o banco de fusos (zoneinfo falha sem o pacote tzdata), então não há motivo para depender dele.
FUSO_LOCAL_MIN = -180


def _poisson(rng: random.Random, taxa: float) -> int:
    """Poisson de Knuth; a taxa por minuto é pequena (bem abaixo de 1), então o laço é curto."""
    if taxa <= 0:
        return 0

    limite = math.exp(-taxa)
    k = 0
    p = rng.random()

    while p > limite:
        k += 1
        p *= rng.random()

    return k


class Mundo:
    def __init__(self, semente: str, perfil: Perfil, origem_s: int, altura_util_mm: int, zona_morta_mm: int):
        self._perfil = perfil
        self._altura = altura_util_mm
        self._zona_morta = zona_morta_mm
        self._minuto_origem = origem_s // 60
        self._rng = random.Random(f"{semente}|mundo")
        # A lixeira já tinha algum conteúdo quando a instalação começou.
        self._nivel = random.Random(f"{semente}|inicial").random() * 0.3
        self._niveis: list[float] = []
        self._mu = math.log(perfil.deposito_mediano)
        self._deposito_medio = perfil.deposito_mediano * math.exp(perfil.deposito_sigma**2 / 2)

    def nivel(self, t_s: float) -> float:
        """Fração do volume útil preenchida no instante t (0 a 1)."""
        indice = int(t_s // 60) - self._minuto_origem

        if indice < 0:
            raise ValueError("instante anterior ao início da instalação")

        while len(self._niveis) <= indice:
            self._passo(len(self._niveis))

        return self._niveis[indice]

    def distancia_verdadeira_mm(self, t_s: float) -> float:
        """Distância real do sensor à superfície do lixo: vazia = altura útil, cheia = zona morta."""
        return self._altura - self.nivel(t_s) * (self._altura - self._zona_morta)

    def _passo(self, i: int) -> None:
        perfil = self._perfil
        minuto_local = self._minuto_origem + i + FUSO_LOCAL_MIN
        dia, minuto_do_dia = divmod(minuto_local, 1440)
        dia_semana = (dia + 3) % 7  # 1970-01-01 foi quinta-feira; 0 = segunda
        nivel = self._nivel

        for dias, minuto in perfil.rondas:
            if minuto == minuto_do_dia and dia_semana in dias:
                if self._rng.random() >= perfil.prob_ronda_pulada:
                    nivel = self._rng.random() * perfil.residuo_max

        # Depósitos por minuto. Os pesos horários têm média 1, então a soma dos 1440 minutos do dia
        # dá enchimento_dia / depósito_médio depósitos: por isso a divisão por 1440.
        taxa = (
            perfil.enchimento_dia
            * perfil.fator_semana[dia_semana]
            * perfil.pesos_hora[minuto_do_dia // 60]
            / self._deposito_medio
            / 1440
        )

        for _ in range(_poisson(self._rng, taxa)):
            nivel += self._rng.lognormvariate(self._mu, perfil.deposito_sigma)

        self._nivel = min(1.0, nivel)
        self._niveis.append(self._nivel)
