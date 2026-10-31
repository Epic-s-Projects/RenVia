"""Leitura do arquivo de credenciais gerado pelo Laravel (renvia:provisionar-simulados).

O simulador só LÊ este arquivo. Ele recusa qualquer entrada que não seja de dispositivo
simulado: um token real nunca deve chegar aqui.
"""

import json
import re
from dataclasses import dataclass
from pathlib import Path

from . import tempo
from .perfis import PERFIS

_TOKEN = re.compile(r"^[1-9][0-9]{0,17}\.[A-Za-z0-9_-]{43}$")


class ErroDeCredenciais(Exception):
    pass


@dataclass(frozen=True)
class Credencial:
    lixeira_codigo: str
    dispositivo_codigo: str
    dispositivo_id: int
    token: str
    perfil: str
    altura_util_mm: int
    zona_morta_mm: int
    intervalo_envio_s: int
    iniciada_em_s: int


def carregar(caminho: Path) -> dict[str, Credencial]:
    """Credenciais por código de dispositivo (SIM-002...)."""
    if not Path(caminho).is_file():
        raise ErroDeCredenciais(
            f"Arquivo de credenciais não encontrado: {caminho}. Rode "
            "'php artisan renvia:provisionar-simulados' no backend."
        )

    try:
        dados = json.loads(Path(caminho).read_text(encoding="utf-8"))
        entradas = dados["dispositivos"]
    except (ValueError, KeyError, TypeError) as e:
        raise ErroDeCredenciais(f"Arquivo de credenciais ilegível ({caminho}): {e}") from e

    credenciais = {}

    for entrada in entradas:
        codigo = entrada.get("dispositivo_codigo", "?")

        if entrada.get("tipo") != "simulado":
            raise ErroDeCredenciais(f"{codigo}: tipo '{entrada.get('tipo')}' não é 'simulado'. Entrada recusada.")

        if not _TOKEN.match(str(entrada.get("token", ""))):
            raise ErroDeCredenciais(f"{codigo}: token fora do formato <id>.<segredo de 43 caracteres>.")

        if entrada.get("perfil") not in PERFIS:
            raise ErroDeCredenciais(f"{codigo}: perfil desconhecido '{entrada.get('perfil')}'. Conhecidos: {', '.join(PERFIS)}.")

        try:
            credenciais[codigo] = Credencial(
                lixeira_codigo=entrada["lixeira_codigo"],
                dispositivo_codigo=codigo,
                dispositivo_id=int(entrada["dispositivo_id"]),
                token=entrada["token"],
                perfil=entrada["perfil"],
                altura_util_mm=int(entrada["altura_util_mm"]),
                zona_morta_mm=int(entrada["zona_morta_mm"]),
                intervalo_envio_s=int(entrada["intervalo_envio_s"]),
                iniciada_em_s=tempo.epoch(entrada["iniciada_em"]),
            )
        except (KeyError, ValueError, TypeError) as e:
            raise ErroDeCredenciais(f"{codigo}: entrada incompleta ou inválida ({e}).") from e

    return credenciais
