#pragma once

#include <stdint.h>

// HC-SR04: uma medição = 5 disparos, mediana das amostras válidas.
// Referência: sketch 06_hcsr04 (NÃO o 09_integrado, que aceitava 1 amostra e, com 2,
// podia usar uma posição sem ordenar os valores).

struct MedicaoDistancia {
  bool valida;              // false: menos de 3 amostras válidas -> NÃO enviar leitura (contrato §10)
  uint16_t distanciaMm;     // só faz sentido com valida = true
  uint8_t amostrasValidas;  // 0 a 5
  uint8_t rejeitadas;       // disparos sem eco (timeout) neste ciclo = leituras_rejeitadas
};

namespace SensorDistancia {

void iniciar();

// Bloqueia por ~0,3 a 0,4 s (5 disparos, 60 ms entre eles, até 25 ms de eco cada).
// detalhar = true imprime cada amostra, a ordenação e a mediana (comando "m" do serial).
MedicaoDistancia medir(bool detalhar = false);

}  // namespace SensorDistancia
