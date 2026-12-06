#include "leitor_rfid.h"

#include <Arduino.h>
#include <MFRC522.h>
#include <SPI.h>

#include "config.h"
#include "rfid_regras.h"

namespace {

// Biblioteca miguelbalboa/MFRC522 (a mesma "MFRC522" dos sketches de bancada 04 e 09). Usa o objeto global
// SPI (VSPI), cujos pinos padrão do ESP32 são exatamente os do projeto: SCK 18, MISO 19, MOSI 23, SS 5.
MFRC522 leitor(PINO_RFID_SS, PINO_RFID_RST);

bool spiIniciado = false;
bool presente = false;
uint8_t versaoChip = 0;
uint8_t falhasSeguidas = 0;
uint32_t ultimaSondagemMs = 0;
uint32_t ultimaChecagemMs = 0;
uint32_t ultimoPollMs = 0;
uint32_t leituras = 0;
char uidTexto[RfidRegras::CAPACIDADE_TEXTO_UID] = "";

uint8_t lerVersao() {
  return leitor.PCD_ReadRegister(MFRC522::VersionReg);
}

// Reinicializa o chip e confere que ele responde. O RC522 clone devolve versões fora da lista oficial
// (0x82 no relatório), então só se exige uma versão ESTÁVEL e diferente de 0x00/0xFF (rfid_regras.h).
bool tentarAtivar() {
  if (!spiIniciado) {
    SPI.begin(PINO_RFID_SCK, PINO_RFID_MISO, PINO_RFID_MOSI, PINO_RFID_SS);
    spiIniciado = true;
  }
  leitor.PCD_Init();
  delay(50);  // como no sketch de bancada: dá tempo ao oscilador do chip depois do reset
  const uint8_t primeira = lerVersao();
  const uint8_t segunda = lerVersao();
  if (!RfidRegras::versaoPlausivel(primeira, segunda)) {
    return false;
  }
  versaoChip = primeira;
  presente = true;
  falhasSeguidas = 0;
  return true;
}

void marcarPerdido(const char *motivo) {
  presente = false;
  ultimaSondagemMs = millis();
  Serial.printf("[RFID] leitor PERDIDO (%s): o firmware segue sem ele; nova tentativa a cada %lu s\n", motivo,
                (unsigned long)(INTERVALO_REDETECCAO_RFID_MS / 1000));
}

// true = leu um cartão com UID de tamanho válido (texto em uidTexto).
bool lerCartao() {
  // Sem cartão novo no campo, o teste leva até ~25 ms (o chip espera a resposta). Um cartão que
  // continua sobre o leitor é "parado" depois da leitura (HaltA) e não é lido de novo até sair do campo.
  if (!leitor.PICC_IsNewCardPresent() || !leitor.PICC_ReadCardSerial()) {
    return false;
  }

  char uid[RfidRegras::CAPACIDADE_TEXTO_UID];
  const size_t escritos = RfidRegras::formatarUid(leitor.uid.uidByte, leitor.uid.size, uid, sizeof(uid));
  leituras++;

  bool valido = false;
  if (escritos == 0) {
    Serial.printf("[RFID] cartao detectado, mas com UID de %u bytes (esperado 4, 7 ou 10): ignorado\n",
                  leitor.uid.size);
  } else {
    // PICC_GetTypeName devolve texto da flash (__FlashStringHelper): imprime com print, nao com %s.
    Serial.printf("[RFID] cartao lido (#%lu): UID %s | %u bytes | tipo: ", (unsigned long)leituras, uid,
                  leitor.uid.size);
    Serial.println(MFRC522::PICC_GetTypeName(MFRC522::PICC_GetType(leitor.uid.sak)));
    if (!RfidRegras::tamanhoUidValido(leitor.uid.size)) {
      Serial.printf("[RFID] UID de %u bytes (o servidor so aceita 4, 7 ou 10): mostrado aqui, mas NUNCA enviado\n",
                    leitor.uid.size);
    } else {
      strlcpy(uidTexto, uid, sizeof(uidTexto));
      valido = true;
    }
    if (RFID_COLETA_HABILITADA && !MODO_DIAGNOSTICO_HTTP) {
      if (valido) {
        Serial.println("[RFID] coleta por RFID HABILITADA: este cartao segue para a regra de envio ([COLETA]); o UID NAO autentica ninguem");
      }
    } else {
      Serial.println("[RFID] so diagnostico: o UID NAO autentica ninguem; nada foi enviado, enfileirado nem guardado");
    }
  }

  leitor.PICC_HaltA();
  leitor.PCD_StopCrypto1();
  return valido;
}

}  // namespace

namespace LeitorRfid {

void iniciar() {
  if (!RFID_HABILITADO) {
    Serial.println("[RFID] desligado em config.h (RFID_HABILITADO = false)");
    return;
  }

  if (tentarAtivar()) {
    Serial.printf("[RFID] MFRC522 encontrado (versao 0x%02X; SS GPIO%u, RST GPIO%u, SCK GPIO%u, MISO GPIO%u, "
                  "MOSI GPIO%u)\n",
                  versaoChip, PINO_RFID_SS, PINO_RFID_RST, PINO_RFID_SCK, PINO_RFID_MISO, PINO_RFID_MOSI);
    Serial.println(RFID_COLETA_HABILITADA && !MODO_DIAGNOSTICO_HTTP
                       ? "[RFID] aproxime um cartao ou chaveiro: o UID aparece aqui e o cartao vai para a coleta ([COLETA]). Nao autentica."
                       : "[RFID] aproxime um cartao ou chaveiro: o UID aparece aqui. So diagnostico, nao autentica.");
  } else {
    Serial.printf("[RFID] nenhum leitor MFRC522 respondeu (SS GPIO%u, RST GPIO%u, SCK GPIO%u, MISO GPIO%u, "
                  "MOSI GPIO%u): seguindo SEM leitor; nova tentativa a cada %lu s\n",
                  PINO_RFID_SS, PINO_RFID_RST, PINO_RFID_SCK, PINO_RFID_MISO, PINO_RFID_MOSI,
                  (unsigned long)(INTERVALO_REDETECCAO_RFID_MS / 1000));
  }
  ultimaSondagemMs = millis();
  ultimaChecagemMs = millis();
}

bool atualizar() {
  if (!RFID_HABILITADO) return false;
  const uint32_t agora = millis();

  if (!presente) {
    // Leitor ausente: nova tentativa de tempos em tempos (cabo solto, módulo ligado depois do boot).
    if (agora - ultimaSondagemMs < INTERVALO_REDETECCAO_RFID_MS) return false;
    ultimaSondagemMs = agora;
    if (tentarAtivar()) {
      Serial.printf("[RFID] leitor de volta (versao 0x%02X)\n", versaoChip);
      ultimaChecagemMs = agora;
    }
    return false;
  }

  // Saúde: o chip ainda responde? 3 checagens seguidas sem resposta o dão por perdido. É uma leitura de
  // registrador (microssegundos), então não pesa no loop.
  if (agora - ultimaChecagemMs >= INTERVALO_CHECAGEM_RFID_MS) {
    ultimaChecagemMs = agora;
    const uint8_t v = lerVersao();
    if (v == versaoChip) {
      falhasSeguidas = 0;
    } else if (++falhasSeguidas >= FALHAS_RFID_PARA_PERDER) {
      marcarPerdido("o modulo parou de responder no SPI");
      return false;
    }
  }

  if (agora - ultimoPollMs < INTERVALO_RFID_MS) return false;
  ultimoPollMs = agora;
  return lerCartao();
}

const char *ultimoUid() {
  return uidTexto;
}

const char *situacao() {
  if (!RFID_HABILITADO) return "desligado";
  return presente ? "ok" : "ausente";
}

uint32_t totalLeituras() {
  return leituras;
}

}  // namespace LeitorRfid
