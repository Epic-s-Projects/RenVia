#pragma once

// Ocupação mostrada na OLED ("Ocup.: 59%"): regras PURAS (sem Arduino, sem hardware, sem relógio próprio).
//
// O firmware NÃO calcula ocupação. O valor vem pronto do Laravel, no campo `lixeira.ocupacao_pct` da resposta 200
// de POST /api/v1/telemetria (contrato-telemetria §5.6.1): a MESMA ocupação operacional do dashboard. A distância
// bruta do HC-SR04 continua sendo enviada como sempre; este arquivo só decide:
//   1) como TRADUZIR o que a API mandou (só um inteiro de 0 a 100 vale; qualquer outra coisa é "sem valor");
//   2) quando o valor confirmado deixa de valer (o mesmo prazo do estado dos LEDs: 3 x o intervalo de envio);
//   3) se a tela mostra o número ou "--%".
//
// Regra de segurança: "sem informação" NUNCA vira 0 %. Nunca confirmado, null da API, valor inválido, falha de rede
// e valor expirado mostram "--%", nunca "0%". Os static_assert abaixo travam isso no build (C++11: um return por constexpr).

#include <stdint.h>

#include "estado_ocupacao.h"

namespace OcupacaoRegras {

// Marcador interno de "sem valor". Nunca é mostrado nem enviado: a tela troca por "--%".
constexpr int16_t SEM_VALOR = -1;

constexpr bool percentualValido(long valor) {
  return valor >= 0 && valor <= 100;
}

// `ehInteiro`: o JSON trouxe um número inteiro (não texto, não decimal, não null, não objeto). 59.5, "59", 101,
// -1 e null viram SEM_VALOR: nada é arredondado, convertido nem adivinhado.
constexpr int16_t interpretar(bool ehInteiro, long valor) {
  return ehInteiro && percentualValido(valor) ? (int16_t)valor : SEM_VALOR;
}

constexpr bool temValor(int16_t pct) {
  return pct >= 0 && pct <= 100;
}

// Um valor confirmado só aparece enquanto vale: mesma janela do estado dos LEDs (EstadoOcupacao::expirou).
constexpr int16_t valorVigente(int16_t confirmadoPct, uint32_t agoraMs, uint32_t confirmadoMs, uint32_t intervaloS,
                               uint8_t fator) {
  return temValor(confirmadoPct) && !EstadoOcupacao::expirou(agoraMs, confirmadoMs, intervaloS, fator)
             ? confirmadoPct
             : SEM_VALOR;
}

// Quantos caracteres tem o texto da tela: "--%" (3), "7%" (2), "59%" (3), "100%" (4). Para o layout.
constexpr uint8_t caracteresDoTexto(int16_t pct) {
  return !temValor(pct) ? 3 : pct >= 100 ? 4 : pct >= 10 ? 3 : 2;
}

// ------------------------------------------------------------------------------ verificações
// Interpretação: só inteiro de 0 a 100.
static_assert(interpretar(true, 0) == 0, "0 % medido e 0 %");
static_assert(interpretar(true, 59) == 59, "59 e 59");
static_assert(interpretar(true, 100) == 100, "100 e 100");
static_assert(interpretar(true, 101) == SEM_VALOR, "acima de 100 e invalido");
static_assert(interpretar(true, -1) == SEM_VALOR, "negativo e invalido");
static_assert(interpretar(false, 59) == SEM_VALOR, "nao inteiro (texto, decimal, null) NAO vale");
static_assert(interpretar(false, 0) == SEM_VALOR, "null (que le como 0) NAO vira 0 %");
static_assert(!temValor(SEM_VALOR), "sem valor nao e valor");
static_assert(temValor(0) && temValor(100), "0 e 100 sao valores");

// Validade: 3 x 30 s = 90 s (como os LEDs).
static_assert(valorVigente(59, 1000 + 89999, 1000, 30, 3) == 59, "89,999 s depois ainda vale");
static_assert(valorVigente(59, 1000 + 90000, 1000, 30, 3) == SEM_VALOR, "90 s depois expirou: --%");
static_assert(valorVigente(0, 1000, 1000, 30, 3) == 0, "0 % confirmado e recente continua 0 %");
static_assert(valorVigente(SEM_VALOR, 1000, 1000, 30, 3) == SEM_VALOR, "nunca confirmado: --%, nunca 0 %");
static_assert(valorVigente(59, 5, 5, 0, 3) == SEM_VALOR, "intervalo 0: nada vale sem prazo");
static_assert(valorVigente(59, 10000UL, 0xFFFFFFFFUL - 9999UL, 30, 3) == 59, "a volta do millis nao expira antes da hora");

// Largura: o valor (tamanho 2, 12 px por caractere) cabe no espaco depois do rotulo "Ocup." (ver tela_oled.cpp).
static_assert(caracteresDoTexto(SEM_VALOR) == 3, "--% tem 3 caracteres");
static_assert(caracteresDoTexto(0) == 2, "0% tem 2 caracteres");
static_assert(caracteresDoTexto(9) == 2, "9% tem 2 caracteres");
static_assert(caracteresDoTexto(10) == 3, "10% tem 3 caracteres");
static_assert(caracteresDoTexto(99) == 3, "99% tem 3 caracteres");
static_assert(caracteresDoTexto(100) == 4, "100% tem 4 caracteres");

}  // namespace OcupacaoRegras
