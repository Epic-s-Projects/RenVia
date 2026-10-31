"""Simulador de dispositivos do RenVia.

Gera leituras sintéticas de distância (dado BRUTO) e as envia pela mesma API HTTP que o
ESP32 usará (docs/api/contrato-telemetria.md). Não acessa o banco, não calcula ocupação
nem peso e não usa rota própria.
"""

__version__ = "0.1.0"

# Enviado em todo lote; o backend grava em dispositivos.firmware (contrato §5.3).
FIRMWARE = f"simulador-{__version__}"
