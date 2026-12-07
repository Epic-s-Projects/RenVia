#pragma once

// Leitor RFID MFRC522 (SPI), OPCIONAL.
//
// Aproximou um cartão ou chaveiro: o UID aparece no monitor serial. O LEITOR só lê: o que acontece com o UID
// depois decide coleta_rfid.*: com RFID_COLETA_HABILITADA = true (valor atual) o UID vai ao Laravel num evento
// rfid_lido; com false, nada (não é enfileirado, não vai para a API nem vira coleta). Nunca vai para a OLED.
// O UID NÃO autentica ninguém (é só um número de série, copiável).
//
// Sem o leitor (cabo solto, módulo ausente ou sem alimentação) o firmware segue igual: iniciar() só
// registra no serial, e a cada INTERVALO_REDETECCAO_RFID_MS tenta de novo. Não usa o I2C nem os pinos de
// nenhum outro módulo (config.h tem static_assert contra colisão de pinos).

#include <stdint.h>

namespace LeitorRfid {

// Sobe o SPI e procura o leitor. Chame uma vez no setup(), depois de OLED e DS18B20 e antes do Wi-Fi.
// Bloqueia só uma vez, por até ~150 ms (a reinicialização do chip).
void iniciar();

// Chamada a cada volta do loop(). Só trabalha a cada INTERVALO_RFID_MS (e o RC522 sem cartão responde ao
// teste em até ~25 ms) e, com o leitor perdido, sonda de novo a cada INTERVALO_REDETECCAO_RFID_MS.
// Devolve true quando ESTA chamada leu um cartão novo com UID de tamanho válido (4, 7 ou 10 bytes); o texto do UID
// fica em ultimoUid() até a próxima leitura. Cartão parado sobre o leitor é lido UMA vez (HaltA).
bool atualizar();

// UID do último cartão lido, em hexadecimal maiúsculo sem separadores ("769F8C06"); "" antes da primeira leitura.
// Só vale logo depois de atualizar() devolver true.
const char *ultimoUid();

// "ok", "ausente" ou "desligado", para a linha [STATUS].
const char *situacao();

// Cartões lidos neste boot (só contagem; nenhum UID é guardado).
uint32_t totalLeituras();

}  // namespace LeitorRfid
