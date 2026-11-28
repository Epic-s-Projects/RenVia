#include "fila_leituras.h"

bool FilaLeituras::adicionar(const Leitura &leitura) {
  bool descartou = false;
  if (quantidade_ == CAPACIDADE_FILA) {
    removerPrimeiras(1);  // política: descarta a MAIS ANTIGA
    descartadas_++;
    descartou = true;
  }
  itens_[quantidade_++] = leitura;
  return descartou;
}

void FilaLeituras::removerMarcadas(const bool *remover, uint16_t n) {
  if (n > quantidade_) {
    n = quantidade_;
  }
  uint16_t destino = 0;
  for (uint16_t origem = 0; origem < quantidade_; origem++) {
    if (origem < n && remover[origem]) {
      continue;
    }
    itens_[destino++] = itens_[origem];
  }
  quantidade_ = destino;
}

void FilaLeituras::removerPrimeiras(uint16_t n) {
  if (n >= quantidade_) {
    quantidade_ = 0;
    return;
  }
  for (uint16_t i = n; i < quantidade_; i++) {
    itens_[i - n] = itens_[i];
  }
  quantidade_ -= n;
}
