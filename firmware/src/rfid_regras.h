#pragma once

// Regras PURAS do leitor RFID (MFRC522): sem Arduino, sem SPI, sem estado. Num arquivo próprio para o
// compilador conferi-las (static_assert no fim): não há g++ de PC nesta máquina para testes comuns, e
// testar em placa exigiria gravar o ESP32. C++11 (-std=gnu++11): cada constexpr tem UM return.
//
// O UID de um cartão comum é só um número de série: NÃO autentica ninguém (pode ser lido por qualquer
// leitor e copiado para cartões regraváveis). Serve aqui apenas de diagnóstico.

#include <stddef.h>
#include <stdint.h>

namespace RfidRegras {

// Um UID ISO 14443A tem 4, 7 ou 10 bytes.
constexpr uint8_t MAXIMO_BYTES_UID = 10;
// Texto em hexadecimal maiúsculo, sem separador ("6C12DB06", o mesmo formato do contrato-telemetria §6.3),
// mais o '\0'.
constexpr size_t CAPACIDADE_TEXTO_UID = MAXIMO_BYTES_UID * 2 + 1;

// O leitor responde ao registrador de versão (VersionReg). Barramento sem módulo lê 0x00 (MISO em baixo) ou
// 0xFF (MISO em alto). Os clones baratos devolvem versões fora da lista oficial (o do relatório de hardware
// é 0x82, e o relatório manda "validar pela leitura de uma tag, não pela versão"): por isso NÃO se compara
// com uma lista de versões. Duas leituras IGUAIS e diferentes de 0x00/0xFF evitam tomar ruído por módulo.
constexpr bool versaoPlausivel(uint8_t primeira, uint8_t segunda) {
  return primeira == segunda && primeira != 0x00 && primeira != 0xFF;
}

// O servidor só aceita UID de 4, 7 ou 10 bytes (8, 14 ou 20 caracteres hexadecimais): contrato-telemetria §6.5.1.
// Um cartão com outro tamanho continua aparecendo no serial, mas NUNCA é enviado.
constexpr bool tamanhoUidValido(uint8_t tamanho) {
  return tamanho == 4 || tamanho == 7 || tamanho == 10;
}

constexpr char digitoHex(uint8_t valor) {
  return (char)(valor < 10 ? '0' + valor : 'A' + (valor - 10));
}

// Escreve o UID em hexadecimal. Devolve o número de caracteres escritos (sem o '\0'), ou 0 (com texto vazio)
// se o tamanho for inválido (0 ou acima de 10 bytes) ou o buffer for pequeno demais.
inline size_t formatarUid(const uint8_t *bytes, uint8_t tamanho, char *destino, size_t capacidade) {
  if (capacidade == 0) return 0;
  destino[0] = '\0';
  if (bytes == nullptr || tamanho == 0 || tamanho > MAXIMO_BYTES_UID || capacidade < (size_t)tamanho * 2 + 1) {
    return 0;
  }
  for (uint8_t i = 0; i < tamanho; i++) {
    destino[i * 2] = digitoHex(bytes[i] >> 4);
    destino[i * 2 + 1] = digitoHex(bytes[i] & 0x0F);
  }
  destino[tamanho * 2] = '\0';
  return (size_t)tamanho * 2;
}

// ------------------------------------------------------------------------------ verificações
// Avaliadas pelo compilador a cada build. Cada linha é um caso que não pode quebrar.

static_assert(versaoPlausivel(0x82, 0x82), "o clone do relatorio (0x82) vale");
static_assert(versaoPlausivel(0x92, 0x92), "versao oficial v2 vale");
static_assert(versaoPlausivel(0x88, 0x88), "clone 0x88 vale");
static_assert(!versaoPlausivel(0x00, 0x00), "MISO em baixo (sem modulo) NAO e um leitor");
static_assert(!versaoPlausivel(0xFF, 0xFF), "MISO em alto (sem modulo) NAO e um leitor");
static_assert(!versaoPlausivel(0x82, 0x91), "duas leituras diferentes = ruido, nao um leitor");
static_assert(!versaoPlausivel(0x82, 0x00), "uma leitura valida e outra nula = instavel");

static_assert(tamanhoUidValido(4) && tamanhoUidValido(7) && tamanhoUidValido(10), "4, 7 e 10 bytes valem");
static_assert(!tamanhoUidValido(0) && !tamanhoUidValido(1) && !tamanhoUidValido(5) && !tamanhoUidValido(8) &&
                  !tamanhoUidValido(11),
              "qualquer outro tamanho nao e enviado");

static_assert(digitoHex(0) == '0' && digitoHex(9) == '9', "digitos 0 a 9");
static_assert(digitoHex(10) == 'A' && digitoHex(15) == 'F', "digitos A a F em maiusculas");
// UID de teste do relatorio, 6C 12 DB 06 -> "6C12DB06": confere cada nibble.
static_assert(digitoHex(0x6C >> 4) == '6' && digitoHex(0x6C & 0x0F) == 'C', "byte 0x6C");
static_assert(digitoHex(0x12 >> 4) == '1' && digitoHex(0x12 & 0x0F) == '2', "byte 0x12");
static_assert(digitoHex(0xDB >> 4) == 'D' && digitoHex(0xDB & 0x0F) == 'B', "byte 0xDB");
static_assert(digitoHex(0x06 >> 4) == '0' && digitoHex(0x06 & 0x0F) == '6', "byte 0x06 mantem o zero a esquerda");

static_assert(CAPACIDADE_TEXTO_UID == 21, "10 bytes x 2 digitos + terminador");

}  // namespace RfidRegras
