#pragma once

#include <stdint.h>

#include "config.h"

// Uma leitura pronta para envio. Depois de criada, NADA nela muda: o reenvio usa
// exatamente o mesmo boot_count e a mesma sequencia (contrato §8, regra 3).
struct Leitura {
  uint32_t bootCount;
  uint32_t sequencia;
  uint64_t uptimeMs;     // modo B do contrato (§7.1): ms desde o boot no instante da medição
  uint16_t distanciaMm;
  int16_t rssi;
  uint8_t rejeitadas;    // leituras_rejeitadas
  // Temperatura do DS18B20 (opcional): só entra no JSON com temTemperatura = true. A ordem dos
  // campos mantém o tamanho da struct em 24 bytes (sem aumentar a fila de 200 leituras).
  bool temTemperatura;
  int16_t temperaturaDecimos;  // décimos de °C (274 = 27,4 °C); ignorado se temTemperatura = false
};
static_assert(sizeof(Leitura) == 24, "Leitura deveria continuar com 24 bytes (ordem dos campos)");

// Fila em RAM (store-and-forward). A posição 0 é sempre a leitura MAIS ANTIGA.
// Limitação aceita no MVP: some se a alimentação cair ou a placa reiniciar
// (e o modo B nem permitiria reenviá-la depois de um reboot: o uptime zera).
class FilaLeituras {
 public:
  // Acrescenta no fim. Se a fila estiver cheia, descarta a mais antiga e devolve true.
  bool adicionar(const Leitura &leitura);

  uint16_t tamanho() const { return quantidade_; }
  bool vazia() const { return quantidade_ == 0; }
  const Leitura &em(uint16_t indice) const { return itens_[indice]; }

  // Remove, dentre as n primeiras, as marcadas em remover[i], preservando a ordem das demais.
  void removerMarcadas(const bool *remover, uint16_t n);

  // Remove as n primeiras.
  void removerPrimeiras(uint16_t n);

  // Total descartado por fila cheia desde o boot (diagnóstico).
  uint32_t descartadasPorFilaCheia() const { return descartadas_; }

 private:
  Leitura itens_[CAPACIDADE_FILA];
  uint16_t quantidade_ = 0;
  uint32_t descartadas_ = 0;
};
