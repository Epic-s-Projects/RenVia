import tempfile
import unittest
from pathlib import Path

from renvia_sim import tempo
from renvia_sim.estado import EPOCH_BASE_S, BOOT_MAX, Campanha, ErroDeEstado, EstadoDispositivo, TravaDeProcesso

AGORA = tempo.epoch("2026-10-30T18:00:00Z")


class EstadoTest(unittest.TestCase):
    def setUp(self):
        self._pasta = tempfile.TemporaryDirectory()
        self.addCleanup(self._pasta.cleanup)
        self.dir = Path(self._pasta.name)

    def estado(self, **kw) -> EstadoDispositivo:
        return EstadoDispositivo(self.dir, "SIM-002", **kw)

    def test_sequencia_e_funcao_pura_do_instante(self):
        c = Campanha(10, 9000, 900)

        for seq in (0, 1, 7, 500):
            self.assertEqual(seq, c.sequencia(c.nominal(seq)))

        with self.assertRaises(ErroDeEstado):
            c.sequencia(9000 + 450)  # fora da grade
        with self.assertRaises(ErroDeEstado):
            c.sequencia(8100)  # antes do início

    def test_boot_count_novo_e_estritamente_crescente(self):
        e = self.estado()
        boots = [e.nova_campanha(AGORA, 900, AGORA).boot_count for _ in range(5)]  # mesmo segundo

        self.assertEqual(boots, sorted(set(boots)))
        self.assertEqual(boots[0], AGORA - EPOCH_BASE_S)

    def test_boot_count_continua_crescendo_mesmo_sem_o_arquivo_de_estado(self):
        primeiro = self.estado().nova_campanha(AGORA, 900, AGORA)

        for arquivo in self.dir.glob("*.json"):  # estado perdido
            arquivo.unlink()

        depois = self.estado().nova_campanha(AGORA, 900, AGORA + 60)

        self.assertGreater(depois.boot_count, primeiro.boot_count)

    def test_campanhas_diferentes_nunca_dividem_boot_count(self):
        e = self.estado()
        boots = {e.nova_campanha(AGORA + i * 900, 900, AGORA + i).boot_count for i in range(50)}

        self.assertEqual(50, len(boots))

    def test_boot_count_respeita_o_limite_do_integer(self):
        with self.assertRaises(ErroDeEstado):
            self.estado().nova_campanha(AGORA, 900, EPOCH_BASE_S + BOOT_MAX + 10)

    def test_so_uma_campanha_fica_aberta(self):
        e = self.estado()
        primeira = e.nova_campanha(AGORA, 900, AGORA)
        e.nova_campanha(AGORA + 900, 900, AGORA + 1)

        # A primeira foi interrompida: só a mais nova pode ser retomada, e só com a mesma grade.
        retomavel = e.campanha_retomavel(900, AGORA + 1800)
        self.assertIsNotNone(retomavel)
        self.assertNotEqual(primeira.boot_count, retomavel.boot_count)

    def test_retomada_exige_mesmo_intervalo_e_inicio_nao_posterior_ao_pendente(self):
        e = self.estado()
        c = e.nova_campanha(AGORA, 900, AGORA)

        self.assertEqual(c, e.campanha_retomavel(900, AGORA + 900 * 7))  # mesma grade, depois do início
        self.assertEqual(c, e.campanha_retomavel(900, AGORA))
        self.assertIsNone(e.campanha_retomavel(300, AGORA + 900))  # intervalo diferente
        self.assertIsNone(e.campanha_retomavel(900, AGORA - 900))  # pendente ANTES do início: sequência negativa
        self.assertIsNone(e.campanha_retomavel(900, AGORA + 450))  # fora da grade

        e.concluir(c)
        self.assertIsNone(e.campanha_retomavel(900, AGORA + 900))  # concluída não se retoma

    def test_cobertura_une_faixas_adjacentes_e_mantem_buracos(self):
        e = self.estado()
        c = e.nova_campanha(AGORA, 900, AGORA)

        e.confirmar(c, [0, 1, 2])
        e.confirmar(c, [3, 4])  # adjacente: vira uma faixa só
        e.confirmar(c, [10, 11])  # buraco entre 4 e 10

        self.assertEqual([[c.nominal(0), c.nominal(4)], [c.nominal(10), c.nominal(11)]], e._dados["coberto"])
        self.assertTrue(e.coberto(c.nominal(2)))
        self.assertFalse(e.coberto(c.nominal(7)))
        self.assertEqual(c.nominal(11), e.fim_coberto())

    def test_em_voo_vai_e_volta_com_as_mesmas_sequencias(self):
        e = self.estado()
        c = e.nova_campanha(AGORA, 900, AGORA)
        e.registrar_em_voo(c, [4, 5, 9])

        outro = self.estado()  # outra instância lendo o arquivo, como depois de reiniciar
        self.assertEqual((c, [4, 5, 9]), outro.em_voo())

        outro.confirmar(c, [4, 5, 9])
        self.assertIsNone(outro.em_voo())

    def test_persiste_entre_instancias(self):
        e = self.estado()
        c = e.nova_campanha(AGORA, 900, AGORA)
        e.confirmar(c, [0, 1])

        novo = self.estado()
        self.assertTrue(novo.coberto(c.nominal(1)))
        self.assertEqual(c, novo.campanha(c.boot_count))

    def test_somente_leitura_nao_grava_nada(self):
        e = self.estado(somente_leitura=True)
        c = e.nova_campanha(AGORA, 900, AGORA)
        e.confirmar(c, [0])

        self.assertEqual([], list(self.dir.glob("*")))

    def test_estado_ilegivel_nao_e_ignorado_em_silencio(self):
        (self.dir / "SIM-002.json").write_text("{quebrado", encoding="utf-8")

        with self.assertRaises(ErroDeEstado):
            self.estado()

    def test_trava_de_processo_impede_o_segundo_simulador(self):
        with TravaDeProcesso(self.dir):
            with self.assertRaises(ErroDeEstado):
                with TravaDeProcesso(self.dir):
                    pass

        with TravaDeProcesso(self.dir):  # liberada ao sair
            pass


if __name__ == "__main__":
    unittest.main()
