"""Leitura do config.toml (não tem segredo: os tokens vêm do arquivo de credenciais do Laravel)."""

import tomllib
from dataclasses import dataclass
from pathlib import Path

PASTA_SIMULADOR = Path(__file__).resolve().parent.parent


class ErroDeConfiguracao(Exception):
    pass


@dataclass(frozen=True)
class Config:
    url_base: str
    arquivo_credenciais: Path
    diretorio_estado: Path
    concorrencia: int
    passo_minimo_s: float
    timeout_s: float


def carregar(caminho: Path | None = None) -> Config:
    caminho = Path(caminho) if caminho else PASTA_SIMULADOR / "config.toml"

    if not caminho.is_file():
        raise ErroDeConfiguracao(
            f"Configuração não encontrada: {caminho}. Copie config.exemplo.toml para config.toml e ajuste."
        )

    try:
        dados = tomllib.loads(caminho.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as e:
        raise ErroDeConfiguracao(f"{caminho} não é um TOML válido: {e}") from e

    base = caminho.resolve().parent

    def caminho_relativo(chave: str, padrao: str) -> Path:
        return (base / dados.get(chave, padrao)).resolve()

    config = Config(
        url_base=str(dados.get("url_base", "http://127.0.0.1:8000")).rstrip("/"),
        arquivo_credenciais=caminho_relativo(
            "arquivo_credenciais", "../backend/storage/app/private/simulador-credenciais.json"
        ),
        diretorio_estado=caminho_relativo("diretorio_estado", "estado"),
        concorrencia=int(dados.get("concorrencia", 3)),
        passo_minimo_s=float(dados.get("passo_minimo_s", 6.5)),
        timeout_s=float(dados.get("timeout_s", 10)),
    )

    if config.concorrencia < 1 or config.passo_minimo_s < 0 or config.timeout_s <= 0:
        raise ErroDeConfiguracao("concorrencia deve ser >= 1, passo_minimo_s >= 0 e timeout_s > 0.")

    return config
