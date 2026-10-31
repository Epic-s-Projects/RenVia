import unittest

from renvia_sim import sensor


class SensorTest(unittest.TestCase):
    def test_e_deterministico(self):
        self.assertEqual(sensor.medir("s", 1_800_000_000, 164.0), sensor.medir("s", 1_800_000_000, 164.0))
        self.assertEqual(sensor.rssi("s", 1_800_000_000), sensor.rssi("s", 1_800_000_000))

    def test_valores_dentro_dos_limites_do_contrato(self):
        for t in range(1_800_000_000, 1_800_000_000 + 900 * 3000, 900):
            medicao = sensor.medir("limites", t, 164.0)

            if medicao is not None:
                self.assertIsInstance(medicao.distancia_mm, int)
                self.assertTrue(sensor.DISTANCIA_MIN_MM <= medicao.distancia_mm <= sensor.DISTANCIA_MAX_MM)
                self.assertGreaterEqual(medicao.distancia_desvio_mm, 0)
                self.assertTrue(0 <= medicao.leituras_rejeitadas <= sensor.N_AMOSTRAS)

            sinal = sensor.rssi("limites", t)
            self.assertIsInstance(sinal, int)
            self.assertTrue(-90 <= sinal <= -40)

    def test_distancia_acompanha_a_verdadeira(self):
        erros = []
        for t in range(1_800_000_000, 1_800_000_000 + 900 * 2000, 900):
            medicao = sensor.medir("erro", t, 164.0)

            if medicao is not None:
                erros.append(abs(medicao.distancia_mm - 164))

        erros.sort()
        # Ruído de poucos mm; os raros outliers (40 a 100 mm) ficam na cauda.
        self.assertLess(erros[len(erros) // 2], 8)
        self.assertGreater(erros[-1], 30)

    def test_falha_total_e_rara_mas_existe(self):
        total = 20_000
        falhas = sum(sensor.medir("falha", 1_800_000_000 + 900 * i, 164.0) is None for i in range(total))

        self.assertTrue(0.002 < falhas / total < 0.012, falhas / total)

    def test_distancia_pode_passar_um_pouco_da_altura_util(self):
        # Lixeira vazia (260 mm) com ruído: o backend limita só a ocupação; a distância vai como veio.
        maiores = [
            m.distancia_mm
            for i in range(2000)
            if (m := sensor.medir("vazia", 1_800_000_000 + 900 * i, 260.0)) is not None
        ]

        self.assertGreater(max(maiores), 260)

    def test_rssi_varia_devagar(self):
        base = [sensor.rssi("sinal", 1_800_000_000 + 900 * i) for i in range(4)]
        self.assertLess(max(base) - min(base), 12)


if __name__ == "__main__":
    unittest.main()
