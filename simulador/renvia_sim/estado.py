"""Estado persistente do simulador: campanhas, boot_count, o que a API já confirmou.

POR QUE ISTO EXISTE. A chave de idempotência do banco é (instalacao_id, boot_count, sequencia).
Se um período, um intervalo ou uma `sequencia` forem reaproveitados com um boot_count que já
existe para OUTRA coisa, a API responde 200 "duplicada" e DESCARTA a leitura nova em silêncio
(contrato §8, regra 4). Aqui isso é impedido por construção.

CAMPANHA = (boot_count, instante_inicial, intervalo_s) de um dispositivo. Dentro dela,
    instante nominal = instante_inicial + sequencia * intervalo_s
ou seja, `sequencia` é função pura do instante. Mesma chave (boot_count, sequencia) => mesmo
instante. Para uma chave nunca apontar para dois instantes:

1. Cada campanha tem um boot_count PRÓPRIO e ele nunca é reutilizado por outra campanha.
2. O boot_count novo é max(último + 1, segundos desde 2026-01-01). O segundo termo vem do
   relógio, então continua crescendo MESMO se este arquivo de estado for apagado: uma campanha
   nova nunca cai num boot_count antigo (desde que o relógio do PC não volte). Desvio consciente
   do ESP32 real, que conta de 1 a cada boot: aqui um contador pequeno seria uma armadilha.
3. O boot_count é gravado ANTES do primeiro envio (contrato §8, regra 1).

RETOMADA. Uma campanha aberta é retomada só se tem o mesmo intervalo e a mesma grade, e se o que
falta começa nela ou depois. Qualquer outra mudança de período abre campanha NOVA.
Cada lote em voo é registrado antes do envio: se o processo cair sem saber se a API gravou, o
próximo início reenvia EXATAMENTE aquele lote (mesmas chaves) antes de qualquer outra coisa.

COBERTURA. Os instantes já confirmados ficam registrados, e uma campanha nova só gera os
instantes que faltam. Isso evita duplicar um período sobreposto (o banco não tem unicidade em
(instalacao_id, medido_em)): historico --dias 30 e depois --dias 60 envia só os 30 dias que faltam.
"""

import json
import os
from dataclasses import dataclass
from pathlib import Path

from . import tempo

EPOCH_BASE_S = tempo.epoch("2026-01-01T00:00:00Z")
BOOT_MAX = 2_147_483_647  # maior valor da coluna INTEGER


class ErroDeEstado(Exception):
    pass


@dataclass(frozen=True)
class Campanha:
    boot_count: int
    instante_inicial_s: int
    intervalo_s: int

    def nominal(self, sequencia: int) -> int:
        return self.instante_inicial_s + sequencia * self.intervalo_s

    def sequencia(self, nominal_s: int) -> int:
        quociente, resto = divmod(nominal_s - self.instante_inicial_s, self.intervalo_s)

        if resto != 0 or quociente < 0:
            raise ErroDeEstado(f"instante {nominal_s} fora da grade da campanha {self}")

        return quociente


class EstadoDispositivo:
    """Um arquivo JSON por dispositivo (estado/SIM-002.json), gravado de forma atômica."""

    def __init__(self, diretorio: Path, codigo: str, somente_leitura: bool = False):
        self._caminho = Path(diretorio) / f"{codigo}.json"
        self._somente_leitura = somente_leitura
        self._dados = self._ler() or {
            "versao": 1,
            "codigo": codigo,
            "ultimo_boot_count": 0,
            "campanhas": {},
            "coberto": [],
            "em_voo": None,
        }

    # ---- campanhas -------------------------------------------------------------------------

    def nova_campanha(self, instante_inicial_s: int, intervalo_s: int, agora_s: int) -> Campanha:
        boot_count = max(self._dados["ultimo_boot_count"] + 1, agora_s - EPOCH_BASE_S, 1)

        if boot_count > BOOT_MAX:
            raise ErroDeEstado(f"boot_count {boot_count} passa do limite do INTEGER ({BOOT_MAX}).")

        if str(boot_count) in self._dados["campanhas"]:
            raise ErroDeEstado(f"boot_count {boot_count} já pertence a outra campanha; recusado.")

        # Só uma campanha fica aberta por vez: a anterior, se existia, foi interrompida.
        for registro in self._dados["campanhas"].values():
            if registro["status"] == "aberta":
                registro["status"] = "interrompida"

        self._dados["campanhas"][str(boot_count)] = {
            "instante_inicial_s": instante_inicial_s,
            "intervalo_s": intervalo_s,
            "criada_em": tempo.iso(agora_s),
            "status": "aberta",
            "ultima_sequencia_confirmada": None,
        }
        self._dados["ultimo_boot_count"] = boot_count
        self._salvar()

        return Campanha(boot_count, instante_inicial_s, intervalo_s)

    def campanha_retomavel(self, intervalo_s: int, primeiro_pendente_s: int) -> Campanha | None:
        """A campanha aberta que pode continuar exatamente (mesma grade), ou None."""
        for boot, registro in sorted(self._dados["campanhas"].items(), key=lambda kv: -int(kv[0])):
            if registro["status"] != "aberta" or registro["intervalo_s"] != intervalo_s:
                continue

            inicio = registro["instante_inicial_s"]

            if primeiro_pendente_s >= inicio and (primeiro_pendente_s - inicio) % intervalo_s == 0:
                return Campanha(int(boot), inicio, intervalo_s)

        return None

    def campanha(self, boot_count: int) -> Campanha:
        registro = self._dados["campanhas"].get(str(boot_count))

        if registro is None:
            raise ErroDeEstado(f"campanha com boot_count {boot_count} não existe no estado.")

        return Campanha(boot_count, registro["instante_inicial_s"], registro["intervalo_s"])

    def concluir(self, campanha: Campanha) -> None:
        self._dados["campanhas"][str(campanha.boot_count)]["status"] = "concluida"
        self._salvar()

    # ---- lote em voo -----------------------------------------------------------------------

    def em_voo(self) -> tuple[Campanha, list[int]] | None:
        voo = self._dados["em_voo"]

        if voo is None:
            return None

        return self.campanha(voo["boot_count"]), list(voo["sequencias"])

    def registrar_em_voo(self, campanha: Campanha, sequencias: list[int]) -> None:
        self._dados["em_voo"] = {"boot_count": campanha.boot_count, "sequencias": list(sequencias)}
        self._salvar()

    # ---- cobertura -------------------------------------------------------------------------

    def confirmar(self, campanha: Campanha, sequencias: list[int]) -> None:
        """A API aceitou o lote (cada item é final): registra a cobertura e encerra o 'em voo'."""
        nominais = [campanha.nominal(s) for s in sequencias]
        self._adicionar_cobertura(min(nominais), max(nominais), campanha.intervalo_s)
        registro = self._dados["campanhas"][str(campanha.boot_count)]
        registro["ultima_sequencia_confirmada"] = max(max(sequencias), registro["ultima_sequencia_confirmada"] or 0)
        self._dados["em_voo"] = None
        self._salvar()

    def coberto(self, nominal_s: int) -> bool:
        return any(inicio <= nominal_s <= fim for inicio, fim in self._dados["coberto"])

    def fim_coberto(self) -> int | None:
        return max((fim for _, fim in self._dados["coberto"]), default=None)

    def _adicionar_cobertura(self, inicio: int, fim: int, passo: int) -> None:
        faixas = sorted(self._dados["coberto"] + [[inicio, fim]])
        unidas = [faixas[0]]

        for ini, fi in faixas[1:]:
            if ini - unidas[-1][1] <= passo:
                unidas[-1][1] = max(unidas[-1][1], fi)
            else:
                unidas.append([ini, fi])

        self._dados["coberto"] = unidas

    # ---- arquivo ---------------------------------------------------------------------------

    def _ler(self) -> dict | None:
        if not self._caminho.is_file():
            return None

        try:
            return json.loads(self._caminho.read_text(encoding="utf-8"))
        except ValueError as e:
            # Não recomeçar do zero em silêncio: o estado perdido é justamente o risco a evitar.
            raise ErroDeEstado(f"Estado ilegível ({self._caminho}): {e}. Corrija ou apague o arquivo.") from e

    def _salvar(self) -> None:
        if self._somente_leitura:
            return

        self._caminho.parent.mkdir(parents=True, exist_ok=True)
        temporario = self._caminho.with_suffix(".json.tmp")
        temporario.write_text(json.dumps(self._dados, indent=1), encoding="utf-8")
        os.replace(temporario, self._caminho)

class TravaDeProcesso:
    """Impede dois simuladores ao mesmo tempo: dois processos poderiam escolher o mesmo boot_count.

    Não rouba trava velha de propósito: os.kill(pid, 0) MATA o processo no Windows. Se o simulador
    caiu sem limpar, a mensagem diz qual arquivo apagar.
    """

    def __init__(self, diretorio: Path):
        self._caminho = Path(diretorio) / "simulador.lock"

    def __enter__(self):
        self._caminho.parent.mkdir(parents=True, exist_ok=True)

        try:
            descritor = os.open(self._caminho, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError as e:
            raise ErroDeEstado(
                f"Outro simulador parece estar rodando (trava em {self._caminho}). "
                "Se nenhum estiver, apague esse arquivo e tente de novo."
            ) from e

        with os.fdopen(descritor, "w") as arquivo:
            arquivo.write(str(os.getpid()))

        return self

    def __exit__(self, *_):
        try:
            self._caminho.unlink()
        except FileNotFoundError:
            pass
