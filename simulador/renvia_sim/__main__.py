"""Linha de comando: python -m renvia_sim <modo> [opções]. Veja o README.md."""

import argparse
import logging
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import config as modulo_config
from . import credenciais as modulo_credenciais
from .cliente_api import ClienteApi, RegistroDeLatencia
from .emissor import SAIDA_FALHA, SAIDA_OK, Emissor, Interrompido, ParadaDoDispositivo
from .estado import ErroDeEstado, EstadoDispositivo, TravaDeProcesso


def _argumentos() -> argparse.ArgumentParser:
    comum = argparse.ArgumentParser(add_help=False)
    comum.add_argument("--config", type=Path, help="caminho do config.toml (padrão: simulador/config.toml)")
    comum.add_argument("--dispositivos", nargs="+", metavar="SIM-NNN", help="dispositivos a usar")
    comum.add_argument("--todos", action="store_true", help="todos os dispositivos do arquivo de credenciais")
    comum.add_argument("--concorrencia", type=int, help="requisições simultâneas no total (padrão: config.toml)")
    comum.add_argument("--semente", default="1", help="semente global do gerador (padrão: 1)")

    envio = argparse.ArgumentParser(add_help=False)
    envio.add_argument("--sem-enviar", action="store_true", help="gera e mostra, sem rede e sem gravar estado")
    envio.add_argument("--tolerar-rejeicoes", action="store_true", help="não parar na primeira leitura rejeitada")

    principal = argparse.ArgumentParser(prog="python -m renvia_sim", description="Simulador de dispositivos do RenVia")
    modos = principal.add_subparsers(dest="modo", required=True)

    verificar = modos.add_parser("verificar", parents=[comum], help="confere token e vínculo (GET /dispositivo)")
    verificar.add_argument("--repeticoes", type=int, default=1, help="quantas vezes repetir (mede latência)")

    historico = modos.add_parser("historico", parents=[comum, envio], help="preenche o passado")
    historico.add_argument("--dias", type=int, default=30, help="quantos dias para trás (padrão: 30)")

    continuo = modos.add_parser("continuo", parents=[comum, envio], help="uma leitura por intervalo, em tempo real")
    continuo.add_argument("--intervalo", type=int, help="segundos entre leituras (padrão: o da lixeira; use só em demonstrações)")
    continuo.add_argument("--ciclos", type=int, help="para depois de N leituras (padrão: até Ctrl-C)")

    resetar = modos.add_parser("resetar-estado", parents=[comum], help="apaga o estado local (use depois de renvia:limpar-simulados)")
    resetar.add_argument("--confirmar", action="store_true")

    return principal


def _configurar_log() -> None:
    manipulador = logging.StreamHandler(sys.stderr)
    manipulador.setFormatter(logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%H:%M:%S"))
    raiz = logging.getLogger()
    raiz.addHandler(manipulador)
    raiz.setLevel(logging.INFO)


def _executar(emissor: Emissor, argumentos) -> int:
    codigo = emissor.cred.dispositivo_codigo

    try:
        if argumentos.modo == "verificar":
            ok = emissor.verificar(argumentos.repeticoes)

            return SAIDA_OK if ok else SAIDA_FALHA

        if argumentos.modo == "historico":
            emissor.historico(argumentos.dias)
        else:
            emissor.continuo(argumentos.intervalo, argumentos.ciclos)

        return SAIDA_OK
    except ParadaDoDispositivo as e:
        logging.getLogger(codigo).error("PARADO: %s", e.motivo)

        return e.codigo_saida
    except Interrompido:
        logging.getLogger(codigo).info("Interrompido. O estado foi gravado e a próxima execução continua de onde parou.")

        return SAIDA_OK


def _resumo_final(emissores: list[Emissor], latencias: RegistroDeLatencia) -> None:
    print("\nResumo por dispositivo")
    print(f"{'dispositivo':<12}{'lotes':>6}{'aceitas':>9}{'duplicadas':>12}{'rejeitadas':>12}{'falhas sensor':>15}")

    for emissor in emissores:
        r = emissor.resumo
        print(f"{emissor.cred.dispositivo_codigo:<12}{r.lotes:>6}{r.aceitas:>9}{r.duplicadas:>12}{r.rejeitadas:>12}{r.falhas_sensor:>15}")

    resumo = latencias.resumo()

    if resumo:
        print("\nLatência por requisição (ms)")
        print(f"{'requisição':<28}{'n':>5}{'min':>8}{'média':>8}{'p50':>8}{'p95':>8}{'máx':>8}")

        for rotulo, v in resumo.items():
            print(f"{rotulo:<28}{v['n']:>5}{v['min']:>8.0f}{v['media']:>8.0f}{v['p50']:>8.0f}{v['p95']:>8.0f}{v['max']:>8.0f}")


def main(argv: list[str] | None = None) -> int:
    argumentos = _argumentos().parse_args(argv)
    _configurar_log()

    try:
        config = modulo_config.carregar(argumentos.config)
        todas = modulo_credenciais.carregar(config.arquivo_credenciais)
    except (modulo_config.ErroDeConfiguracao, modulo_credenciais.ErroDeCredenciais) as e:
        print(f"Erro: {e}", file=sys.stderr)

        return 1

    if argumentos.todos == bool(argumentos.dispositivos):
        print("Erro: informe --dispositivos SIM-NNN [...] OU --todos (exatamente um dos dois).", file=sys.stderr)

        return 1

    escolhidos = sorted(todas) if argumentos.todos else argumentos.dispositivos
    desconhecidos = [c for c in escolhidos if c not in todas]

    if desconhecidos:
        print(f"Erro: sem credencial para {', '.join(desconhecidos)}. Conhecidos: {', '.join(sorted(todas))}.", file=sys.stderr)

        return 1

    if argumentos.modo == "resetar-estado":
        return _resetar(config, escolhidos, argumentos.confirmar)

    sem_enviar = getattr(argumentos, "sem_enviar", False)
    # verificar e --sem-enviar não gravam estado, então não precisam da trava.
    precisa_trava = argumentos.modo != "verificar" and not sem_enviar

    try:
        with TravaDeProcesso(config.diretorio_estado) if precisa_trava else _SemTrava():
            return _rodar(argumentos, config, todas, escolhidos, sem_enviar)
    except ErroDeEstado as e:
        print(f"Erro: {e}", file=sys.stderr)

        return 1


class _SemTrava:
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def _rodar(argumentos, config, todas, escolhidos, sem_enviar: bool) -> int:
    latencias = RegistroDeLatencia()
    parada = threading.Event()
    semaforo = threading.Semaphore(argumentos.concorrencia or config.concorrencia)
    gravar_estado = argumentos.modo != "verificar" and not sem_enviar

    emissores = [
        Emissor(
            todas[codigo],
            EstadoDispositivo(config.diretorio_estado, codigo, somente_leitura=not gravar_estado),
            ClienteApi(config.url_base, todas[codigo].token, config.timeout_s, latencias),
            semente_global=argumentos.semente,
            passo_minimo_s=config.passo_minimo_s,
            sem_enviar=sem_enviar,
            tolerar_rejeicoes=getattr(argumentos, "tolerar_rejeicoes", False),
            semaforo=semaforo,
            parada=parada,
        )
        for codigo in escolhidos
    ]

    with ThreadPoolExecutor(max_workers=len(emissores), thread_name_prefix="sim") as pool:
        futuros = [pool.submit(_executar, e, argumentos) for e in emissores]

        try:
            saidas = [f.result() for f in futuros]
        except KeyboardInterrupt:
            logging.getLogger("sim").warning("Ctrl-C: terminando os lotes em andamento...")
            parada.set()
            saidas = [f.result() for f in futuros]

    _resumo_final(emissores, latencias)

    return max(saidas, default=SAIDA_OK)


def _resetar(config, escolhidos: list[str], confirmado: bool) -> int:
    if not confirmado:
        print(f"Isto apaga o estado local de {', '.join(escolhidos)}. Repita com --confirmar.", file=sys.stderr)

        return 1

    try:
        with TravaDeProcesso(config.diretorio_estado):
            for codigo in escolhidos:
                # Direto no arquivo: um estado corrompido também precisa poder ser apagado.
                arquivo = Path(config.diretorio_estado) / f"{codigo}.json"
                existia = arquivo.is_file()
                arquivo.unlink(missing_ok=True)
                print(f"{codigo}: {'estado apagado' if existia else 'sem estado'}")
    except ErroDeEstado as e:
        print(f"Erro: {e}", file=sys.stderr)

        return 1

    return SAIDA_OK


if __name__ == "__main__":
    sys.exit(main())
