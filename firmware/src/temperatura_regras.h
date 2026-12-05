#pragma once

// Regras PURAS de validação da temperatura do DS18B20: sem Arduino, sem hardware, sem estado.
// Ficam num arquivo próprio para poderem ser conferidas pelo próprio compilador (static_assert
// no fim deste arquivo): se alguém mudar uma regra e quebrar um caso conhecido, o firmware
// NÃO COMPILA. Não há compilador de PC nesta máquina para rodar testes comuns (Unity), e o
// teste em placa exigiria gravar o ESP32.
//
// Contrato (docs/api/contrato-telemetria.md §5.1 e §10):
//   - temperatura_c: −55 a 125 °C, 1 casa decimal; omitir se falhou;
//   - NUNCA enviar 85,0 (valor de fábrica do sensor ligado, antes da 1ª conversão);
//   - o valor de erro −127 (sensor desconectado) também nunca vai.
//
// Escrito em C++11 (o core do ESP32 usado aqui compila com -std=gnu++11): cada função
// constexpr tem UM único return.

#include <stdint.h>
#include <stdio.h>

namespace TemperaturaRegras {

// A temperatura trafega em DÉCIMOS de grau (274 = 27,4 °C): inteiro, sem ruído de float.
constexpr int16_t MINIMO_DECIMOS = -550;  // −55,0 °C (limite do contrato e do sensor)
constexpr int16_t MAXIMO_DECIMOS = 1250;  // 125,0 °C
constexpr int16_t DECIMOS_RESET_DE_LIGACAO = 850;  // 85,0 °C: o "valor de erro" do DS18B20

enum class Veredito : uint8_t {
  Valida,
  NaoNumero,       // NaN
  Desconectado,    // −127 °C: a biblioteca devolve isto quando o CRC falha ou o sensor não responde
  ResetDeLigacao,  // 85,0 °C: scratchpad de fábrica (conversão não feita, ou sensor reiniciou)
  ForaDaFaixa,     // fora de −55..125 (inclui 127,9 °C = alimentação insuficiente, e infinitos)
};

// Arredonda para o décimo mais próximo, meio-ponto se afastando do zero (como o servidor).
// Só chamar com |c| < 1000 (o cast de um float gigante para inteiro é indefinido em C++).
constexpr int32_t paraDecimos(float c) {
  return (int32_t)(c * 10.0f + (c >= 0.0f ? 0.5f : -0.5f));
}

constexpr bool ehNaoNumero(float c) {
  return c != c;
}

// A biblioteca devolve exatamente −127,0 para "desconectado". Margem de ±0,5 só por segurança.
constexpr bool ehDesconectado(float c) {
  return c > -127.5f && c < -126.5f;
}

// A ORDEM dos testes importa: −127 (desconectado) está fora da faixa, mas é um caso próprio.
constexpr Veredito classificar(float c) {
  return ehNaoNumero(c)                                      ? Veredito::NaoNumero
         : ehDesconectado(c)                                 ? Veredito::Desconectado
         : (c < -1000.0f || c > 1000.0f)                     ? Veredito::ForaDaFaixa
         : (paraDecimos(c) == DECIMOS_RESET_DE_LIGACAO)      ? Veredito::ResetDeLigacao
         : (paraDecimos(c) < MINIMO_DECIMOS || paraDecimos(c) > MAXIMO_DECIMOS) ? Veredito::ForaDaFaixa
                                                              : Veredito::Valida;
}

// Texto JSON do número, a partir de décimos: 274 -> "27.4", -5 -> "-0.5", 0 -> "0.0".
// Montado à mão (inteiros) para o JSON sair EXATO, sem "27.399999" e sem "-0.0".
// Devolve o tamanho escrito (sem o '\0'); o buffer precisa de pelo menos 8 bytes ("-55.0" + '\0').
inline int formatarDecimos(int16_t decimos, char *destino, size_t tamanho) {
  const bool negativo = decimos < 0;
  const int absoluto = negativo ? -(int)decimos : (int)decimos;
  return snprintf(destino, tamanho, "%s%d.%d", negativo ? "-" : "", absoluto / 10, absoluto % 10);
}

// ------------------------------------------------------------------------------ verificações
// Avaliadas pelo compilador a cada build. Cada linha é um caso que já deu problema (ou daria).

static_assert(classificar(27.4f) == Veredito::Valida, "27,4 C e uma temperatura normal");
static_assert(paraDecimos(27.4f) == 274, "27,4 C vira 274 decimos");
static_assert(paraDecimos(27.46f) == 275, "arredonda para o decimo mais proximo (para cima)");
static_assert(paraDecimos(27.44f) == 274, "arredonda para o decimo mais proximo (para baixo)");
static_assert(paraDecimos(-0.55f) == -6, "meio-ponto se afasta do zero");
static_assert(paraDecimos(-0.04f) == 0, "-0,04 C vira 0 (nunca '-0.0')");
static_assert(paraDecimos(-12.3f) == -123, "negativos");

// O erro de fábrica: 85,0 nunca é válido, nem arredondado de 84,96 a 85,04.
static_assert(classificar(85.0f) == Veredito::ResetDeLigacao, "85,0 C e o valor de erro do DS18B20");
static_assert(classificar(84.96f) == Veredito::ResetDeLigacao, "84,96 C arredonda para 85,0");
static_assert(classificar(85.04f) == Veredito::ResetDeLigacao, "85,04 C arredonda para 85,0");
static_assert(classificar(84.9f) == Veredito::Valida, "84,9 C e valido (so 85,0 e o erro)");
static_assert(classificar(85.1f) == Veredito::Valida, "85,1 C e valido (so 85,0 e o erro)");

static_assert(classificar(-127.0f) == Veredito::Desconectado, "-127 C = sensor desconectado ou CRC ruim");
static_assert(classificar(127.9375f) == Veredito::ForaDaFaixa, "127,9 C = alimentacao insuficiente");
static_assert(classificar(125.0f) == Veredito::Valida, "125,0 C e o limite superior valido");
static_assert(classificar(125.1f) == Veredito::ForaDaFaixa, "acima de 125,0 C");
static_assert(classificar(-55.0f) == Veredito::Valida, "-55,0 C e o limite inferior valido");
static_assert(classificar(-55.1f) == Veredito::ForaDaFaixa, "abaixo de -55,0 C");
static_assert(classificar(0.0f) == Veredito::Valida, "0 C e valido");

static_assert(classificar(__builtin_nanf("")) == Veredito::NaoNumero, "NaN");
static_assert(classificar(__builtin_huge_valf()) == Veredito::ForaDaFaixa, "+infinito");
static_assert(classificar(-__builtin_huge_valf()) == Veredito::ForaDaFaixa, "-infinito");
static_assert(classificar(1.0e30f) == Veredito::ForaDaFaixa, "valor gigante nao estoura o cast");

}  // namespace TemperaturaRegras
