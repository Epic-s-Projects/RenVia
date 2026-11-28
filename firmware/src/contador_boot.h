#pragma once

#include <stdint.h>

// boot_count persistente na NVS do ESP32 (biblioteca Preferences do core).
//
// Por que NVS e não RTC_NOINIT_ATTR (usado nos sketches 01 e 09): a memória RTC zera
// quando a alimentação é cortada. O boot_count voltaria a 1 e as leituras novas
// colidiriam com as antigas na chave de idempotência (instalacao_id, boot_count,
// sequencia): o servidor as descartaria como "duplicada", em silêncio (contrato §8, regra 4).
//
// Sequência obrigatória (contrato §8, regra 1): ler -> somar 1 -> gravar -> reler e
// conferir. Só depois disso o firmware mede e transmite.

namespace ContadorBoot {

// Incrementa e persiste o boot_count. Devolve true só se o valor relido da NVS for
// exatamente o novo valor. Em false, *valor fica 0 e NENHUMA leitura deve ser enviada.
bool incrementarEPersistir(uint32_t *valor);

}  // namespace ContadorBoot
