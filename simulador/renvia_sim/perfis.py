"""Perfis de uso das lixeiras simuladas.

Um perfil é só uma tabela de números: a lógica fica em mundo.py. Os valores são PALPITES
INICIAIS, para serem ajustados olhando os dados no dashboard; não vêm de medição real.

Horários e dias da semana são locais (UTC-3 fixo, ver mundo.py). Dias: 0 = segunda ... 6 = domingo.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Perfil:
    nome: str
    # Fração do volume útil que enche, em média, num dia útil (1,0 = lixeira cheia por dia).
    enchimento_dia: float
    # Peso relativo de cada hora do dia (24 valores, normalizados para média 1).
    pesos_hora: tuple
    # Fator por dia da semana (segunda a domingo), multiplica o enchimento do dia.
    fator_semana: tuple
    # Rondas de coleta: (dias da semana, minuto do dia). A lixeira é esvaziada na ronda.
    rondas: tuple
    # Chance de uma ronda ser pulada (a lixeira passa de 90 %, o que exercita os alertas).
    prob_ronda_pulada: float = 0.10
    # Depois de esvaziada sobra um resíduo de 0 a este valor (fração do volume).
    residuo_max: float = 0.05
    # Tamanho de cada depósito (sacos, copos, papel): log-normal, em fração do volume.
    deposito_mediano: float = 0.015
    deposito_sigma: float = 0.5


def _pesos(base: float, faixas: dict) -> tuple:
    """24 pesos: `base` em todas as horas, sobrescrito por faixas {(hora_ini, hora_fim): peso}."""
    pesos = [base] * 24

    for (inicio, fim), peso in faixas.items():
        for hora in range(inicio, fim + 1):
            pesos[hora] = peso

    media = sum(pesos) / 24

    return tuple(p / media for p in pesos)


PERFIS = {
    # Uso uniforme durante o dia; ronda só duas vezes por semana, então enche bastante entre elas.
    "corredor": Perfil(
        nome="corredor",
        enchimento_dia=0.25,
        pesos_hora=_pesos(0.05, {(7, 21): 1.0}),
        fator_semana=(1, 1, 1, 1, 1, 0.3, 0.3),
        rondas=((frozenset({0, 3}), 7 * 60),),
    ),
    # Picos nos intervalos entre aulas (cerca de 9h30, 15h30 e 20h30).
    "sala_aula": Perfil(
        nome="sala_aula",
        enchimento_dia=0.35,
        pesos_hora=_pesos(0.05, {(7, 21): 0.4, (9, 9): 2.5, (15, 15): 2.5, (20, 20): 2.5}),
        fator_semana=(1, 1, 1, 1, 1, 0.1, 0.1),
        rondas=((frozenset({0, 2, 4}), 6 * 60 + 30),),
    ),
    # Pico forte no almoço, pico menor no jantar; duas rondas por dia, de segunda a sábado.
    "refeitorio": Perfil(
        nome="refeitorio",
        enchimento_dia=1.0,
        pesos_hora=_pesos(0.02, {(7, 10): 0.3, (11, 13): 6.0, (14, 17): 0.3, (18, 19): 1.5, (20, 21): 0.3}),
        fator_semana=(1, 1, 1, 1, 1, 0.2, 0.2),
        rondas=((frozenset(range(6)), 14 * 60 + 30), (frozenset(range(6)), 21 * 60)),
    ),
}
