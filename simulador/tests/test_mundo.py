import unittest

from renvia_sim import tempo
from renvia_sim.mundo import FUSO_LOCAL_MIN, Mundo
from renvia_sim.perfis import PERFIS

ORIGEM = tempo.epoch("2026-04-01T00:00:00Z")


def mundo(perfil="refeitorio", semente="teste", altura=520, zona=20) -> Mundo:
    return Mundo(semente, PERFIS[perfil], ORIGEM, altura, zona)


class MundoTest(unittest.TestCase):
    def test_e_deterministico(self):
        a, b = mundo(), mundo()
        instantes = [ORIGEM + i * 900 for i in range(0, 96 * 20)]

        self.assertEqual([a.nivel(t) for t in instantes], [b.nivel(t) for t in instantes])

    def test_nao_depende_da_ordem_nem_da_quantidade_de_consultas(self):
        distante = ORIGEM + 15 * 86400
        direto = mundo().nivel(distante)

        gradual = mundo()
        for dia in range(1, 16):
            gradual.nivel(ORIGEM + dia * 86400)

        self.assertEqual(direto, gradual.nivel(distante))

    def test_semente_diferente_da_serie_diferente(self):
        t = ORIGEM + 10 * 86400
        self.assertNotEqual(mundo(semente="a").nivel(t), mundo(semente="b").nivel(t))

    def test_nivel_fica_entre_zero_e_um(self):
        m = mundo()
        niveis = [m.nivel(ORIGEM + i * 900) for i in range(96 * 60)]

        self.assertGreaterEqual(min(niveis), 0.0)
        self.assertLessEqual(max(niveis), 1.0)

    def test_instante_anterior_a_origem_e_recusado(self):
        with self.assertRaises(ValueError):
            mundo().nivel(ORIGEM - 60)

    def test_conversao_de_nivel_em_distancia(self):
        class Fixo(Mundo):
            def nivel(self, t_s):
                return self.fixo

        for altura, zona, nivel, esperada in [(260, 20, 0.4, 164.0), (260, 20, 0.0, 260.0), (260, 20, 1.0, 20.0), (520, 20, 0.5, 270.0)]:
            m = Fixo("x", PERFIS["corredor"], ORIGEM, altura, zona)
            m.fixo = nivel
            self.assertAlmostEqual(m.distancia_verdadeira_mm(ORIGEM), esperada)

    def test_o_nivel_so_cai_nos_minutos_das_rondas(self):
        for nome, perfil in PERFIS.items():
            m = Mundo("ronda", perfil, ORIGEM, 260, 20)
            m.nivel(ORIGEM + 60 * 86400)
            minutos_de_ronda = {minuto for _, minuto in perfil.rondas}

            quedas = 0
            for i in range(1, len(m._niveis)):
                if m._niveis[i] < m._niveis[i - 1]:
                    quedas += 1
                    minuto_do_dia = (ORIGEM // 60 + i + FUSO_LOCAL_MIN) % 1440
                    self.assertIn(minuto_do_dia, minutos_de_ronda, f"{nome}: queda fora de ronda")

            self.assertGreater(quedas, 5, f"{nome}: nenhuma ronda esvaziou a lixeira")

    def test_refeitorio_enche_mais_rapido_que_corredor_e_exercita_os_limiares(self):
        def fracao_acima(perfil, limite):
            m = Mundo("cobertura", PERFIS[perfil], ORIGEM, 260, 20)
            niveis = [m.nivel(ORIGEM + i * 900) for i in range(96 * 120)]
            return sum(n >= limite for n in niveis) / len(niveis)

        # Variedade para o dashboard: há tempo em atenção e em crítico, mas não o tempo todo.
        for perfil in PERFIS:
            self.assertTrue(0.01 < fracao_acima(perfil, 0.70) < 0.5, perfil)
            self.assertTrue(0.005 < fracao_acima(perfil, 0.90) < 0.3, perfil)

    def test_domingo_nao_tem_ronda_no_refeitorio(self):
        # Domingo 2026-04-05: o nível não pode cair durante o dia todo.
        m = mundo()
        inicio = tempo.epoch("2026-04-05T03:00:00Z")  # domingo 00:00 local
        niveis = [m.nivel(inicio + i * 60) for i in range(1440)]

        self.assertTrue(all(b >= a for a, b in zip(niveis, niveis[1:])))


if __name__ == "__main__":
    unittest.main()
