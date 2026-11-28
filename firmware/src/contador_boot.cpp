#include "contador_boot.h"

#include <Arduino.h>
#include <Preferences.h>

namespace {
// Namespace e chave na NVS (máximo de 15 caracteres cada). Mudar qualquer um dos dois
// equivale a apagar o contador: NÃO mudar.
const char *const NAMESPACE_NVS = "renvia";
const char *const CHAVE_BOOT_COUNT = "boot_count";
// Contrato §5.1: boot_count de 1 a 2147483647.
const uint32_t BOOT_COUNT_MAXIMO = 2147483647UL;
}  // namespace

namespace ContadorBoot {

bool incrementarEPersistir(uint32_t *valor) {
  *valor = 0;
  Preferences nvs;

  if (!nvs.begin(NAMESPACE_NVS, false)) {
    Serial.println("[BOOT] ERRO: nao foi possivel abrir a NVS");
    return false;
  }

  // Primeira vez (chave inexistente): anterior = 0, então o primeiro boot é 1.
  const uint32_t anterior = nvs.getUInt(CHAVE_BOOT_COUNT, 0);
  if (anterior >= BOOT_COUNT_MAXIMO) {
    Serial.printf("[BOOT] ERRO: boot_count no limite (%lu)\n", (unsigned long)anterior);
    nvs.end();
    return false;
  }

  const uint32_t novo = anterior + 1;
  const size_t gravados = nvs.putUInt(CHAVE_BOOT_COUNT, novo);
  // Releitura: confirma que o valor de fato está na NVS antes de usá-lo.
  const uint32_t relido = nvs.getUInt(CHAVE_BOOT_COUNT, 0);
  nvs.end();

  if (gravados != sizeof(uint32_t) || relido != novo) {
    Serial.printf("[BOOT] ERRO: gravacao do boot_count falhou (gravados=%u, relido=%lu, esperado=%lu)\n",
                  (unsigned)gravados, (unsigned long)relido, (unsigned long)novo);
    return false;
  }

  *valor = novo;
  return true;
}

}  // namespace ContadorBoot
