#include "sensor_distancia.h"

#include <Arduino.h>
#include <math.h>

#include "config.h"

namespace {

// Um disparo. Devolve a duração do eco em microssegundos, ou 0 se não houve eco
// dentro do timeout (mesma rotina do sketch 06_hcsr04).
uint32_t dispararUmaVez() {
  digitalWrite(PINO_TRIG, LOW);
  delayMicroseconds(3);
  digitalWrite(PINO_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PINO_TRIG, LOW);
  return pulseIn(PINO_ECHO, HIGH, TIMEOUT_ECO_US);
}

// Ordenação por inserção: no máximo 5 valores.
void ordenar(uint32_t *v, uint8_t n) {
  for (uint8_t i = 1; i < n; i++) {
    const uint32_t atual = v[i];
    int8_t j = (int8_t)i - 1;
    while (j >= 0 && v[j] > atual) {
      v[j + 1] = v[j];
      j--;
    }
    v[j + 1] = atual;
  }
}

}  // namespace

namespace SensorDistancia {

void iniciar() {
  pinMode(PINO_TRIG, OUTPUT);
  digitalWrite(PINO_TRIG, LOW);
  // GPIO34 é só entrada e não tem pull-up/pull-down interno; o resistor de 2 kΩ do
  // divisor mantém o nível definido (PINOUT.md).
  pinMode(PINO_ECHO, INPUT);
}

MedicaoDistancia medir(bool detalhar) {
  uint32_t amostras[DISPAROS_POR_MEDICAO];
  uint8_t n = 0;

  for (uint8_t i = 0; i < DISPAROS_POR_MEDICAO; i++) {
    const uint32_t duracaoUs = dispararUmaVez();
    if (duracaoUs > 0) {
      amostras[n++] = duracaoUs;
    }
    if (detalhar) {
      if (duracaoUs > 0) {
        Serial.printf("  disparo %u: %5lu us = %6.1f cm\n", i + 1, (unsigned long)duracaoUs, duracaoUs * 0.0343f / 2.0f);
      } else {
        Serial.printf("  disparo %u: sem eco (timeout de %lu ms)\n", i + 1, (unsigned long)(TIMEOUT_ECO_US / 1000));
      }
    }
    if (i + 1 < DISPAROS_POR_MEDICAO) {
      delay(INTERVALO_ENTRE_DISPAROS_MS);  // >= 60 ms entre disparos
    }
  }

  MedicaoDistancia m;
  m.amostrasValidas = n;
  m.rejeitadas = DISPAROS_POR_MEDICAO - n;
  m.distanciaMm = 0;
  m.valida = false;

  if (n < AMOSTRAS_VALIDAS_MINIMAS) {
    if (detalhar) {
      Serial.printf("  => DESCARTADA: %u amostras validas (minimo %u)\n", n, AMOSTRAS_VALIDAS_MINIMAS);
    }
    return m;  // menos de 3 amostras: a medição é descartada inteira
  }

  // Mediana SEMPRE sobre os valores ordenados. Com quantidade par (4), é a média dos
  // dois centrais (o sketch 06 pegava o central de cima; a diferença é de microssegundos).
  ordenar(amostras, n);
  if (detalhar) {
    Serial.print("  ordenadas (us):");
    for (uint8_t i = 0; i < n; i++) {
      Serial.printf(" %lu", (unsigned long)amostras[i]);
    }
    Serial.println();
  }
  const float medianaUs = (n % 2 == 1)
                              ? (float)amostras[n / 2]
                              : ((float)amostras[n / 2 - 1] + (float)amostras[n / 2]) / 2.0f;

  // Mesma conversão do sketch 06 (som a 343 m/s, ida e volta)...
  const float distanciaCm = medianaUs * 0.0343f / 2.0f;
  // ...e depois a conversão EXPLÍCITA para o contrato: milímetros inteiros, arredondando
  // para o inteiro mais próximo (lroundf: meio-ponto se afasta do zero).
  const long distanciaMm = lroundf(distanciaCm * 10.0f);

  // Com timeout de 25 ms o máximo possível é ~4288 mm, dentro da faixa 0..10000 do contrato.
  if (distanciaMm < 0 || distanciaMm > 10000) {
    return m;
  }

  m.distanciaMm = (uint16_t)distanciaMm;
  m.valida = true;
  if (detalhar) {
    Serial.printf("  mediana %.1f us = %.2f cm -> distancia_mm = %ld (arredondado)\n", medianaUs, distanciaCm,
                  distanciaMm);
  }
  return m;
}

}  // namespace SensorDistancia
