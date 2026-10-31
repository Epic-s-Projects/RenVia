"""Instantes em segundos inteiros desde a época Unix, sempre em UTC."""

from datetime import datetime, timezone

# Formato do contrato (§1): ISO 8601 em UTC com sufixo Z.
FORMATO = "%Y-%m-%dT%H:%M:%SZ"


def iso(epoch_s: int) -> str:
    return datetime.fromtimestamp(epoch_s, tz=timezone.utc).strftime(FORMATO)


def epoch(texto: str) -> int:
    return int(datetime.strptime(texto, FORMATO).replace(tzinfo=timezone.utc).timestamp())
