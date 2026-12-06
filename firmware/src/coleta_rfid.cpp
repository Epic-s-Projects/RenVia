#include "coleta_rfid.h"

#include <Arduino.h>

#include "cliente_api.h"
#include "coleta_rfid_regras.h"
#include "config.h"
#include "rfid_regras.h"
#include "tela_oled.h"

namespace {

using namespace ColetaRfidRegras;

// Ligada só com a flag, com o leitor e fora do modo diagnóstico (que nunca faz POST). Constante de compilação:
// desligada, todo o resto deste arquivo é código morto e sai do binário.
constexpr bool ATIVA = RFID_COLETA_HABILITADA && RFID_HABILITADO && !MODO_DIAGNOSTICO_HTTP;

// Slot ÚNICO do cartão pendente.
bool pendente = false;
char uidPendente[RfidRegras::CAPACIDADE_TEXTO_UID] = "";
uint64_t uptimePendenteMs = 0;  // instante da leitura (modo B do evento)
uint32_t lidoPendenteMs = 0;    // millis() da leitura (validade do cartão pendente)
Prontidao ultimaEspera = Prontidao::Pronta;  // para avisar UMA vez por motivo de espera

// Antirrepetição: o último cartão ACEITO no slot (não o último lido).
bool temAnterior = false;
char uidAnterior[RfidRegras::CAPACIDADE_TEXTO_UID] = "";
uint32_t anteriorMs = 0;

// Espera depois de uma tentativa que falhou.
uint32_t esperaInicioMs = 0;
uint32_t esperaDuracaoMs = 0;

uint32_t totalTentativas = 0;
uint32_t totalRegistradas = 0;

bool emEsperaAposFalha() {
  return (uint32_t)(millis() - esperaInicioMs) < esperaDuracaoMs;
}

const char *textoEspera(Prontidao p) {
  switch (p) {
    case Prontidao::Pronta: return "pronta";
    case Prontidao::SemWifi: return "sem Wi-Fi";
    case Prontidao::SemConfiguracao: return "configuracao invalida";
    case Prontidao::ServidorEmEspera: return "o servidor pediu espera (telemetria em espera: 429, 401, 409, 5xx ou timeout)";
    case Prontidao::AposFalhaRfid: return "espera depois da ultima tentativa que falhou";
    case Prontidao::TelemetriaPrimeiro: return "ha leituras de telemetria na fila (elas vao primeiro)";
    case Prontidao::IntervaloMinimo: return "intervalo minimo entre requisicoes (rate limit compartilhado)";
  }
  return "?";
}

// Mostra o resultado na OLED (sem UID nem dado pessoal) e no serial.
void anunciar(Desfecho d) {
  const Textos &t = textos(d);
  Serial.printf("[COLETA] %s\n", t.serial);
  TelaOled::mostrarAviso(t.linha1, t.linha2, DURACAO_AVISO_OLED_MS);
}

}  // namespace

namespace ColetaRfid {

void iniciar() {
  if (ATIVA) {
    Serial.println("[COLETA] coleta por RFID HABILITADA (RFID_COLETA_HABILITADA = true): cartao lido => UM POST /api/v1/eventos "
                   "(rfid_lido), sem reenvio automatico. O UID nao autentica ninguem; quem decide e o Laravel.");
  } else if (RFID_COLETA_HABILITADA && MODO_DIAGNOSTICO_HTTP) {
    Serial.println("[COLETA] coleta por RFID DESLIGADA: o MODO_DIAGNOSTICO_HTTP nunca faz POST");
  } else {
    Serial.println("[COLETA] coleta por RFID DESLIGADA (RFID_COLETA_HABILITADA = false): o cartao so aparece no serial; "
                   "nenhum POST de evento RFID");
  }
}

void cartaoLido(const char *uid, uint64_t uptimeLeituraMs, uint32_t agoraMs) {
  if (!ATIVA) return;
  if (uid == nullptr || uid[0] == '\0') return;

  const bool mesmo = temAnterior && strcmp(uid, uidAnterior) == 0;
  if (cartaoRepetido(temAnterior, mesmo, agoraMs, anteriorMs, ANTIREPETICAO_RFID_MS)) {
    Serial.printf("[COLETA] mesmo cartao lido ha %lu s (antirrepeticao de %lu s): ignorado, nenhum envio\n",
                  (unsigned long)((uint32_t)(agoraMs - anteriorMs) / 1000), (unsigned long)(ANTIREPETICAO_RFID_MS / 1000));
    return;
  }
  if (pendente) {
    Serial.println("[COLETA] ja ha um cartao aguardando envio: este foi ignorado (o primeiro vence)");
    return;
  }

  strlcpy(uidPendente, uid, sizeof(uidPendente));
  uptimePendenteMs = uptimeLeituraMs;
  lidoPendenteMs = agoraMs;
  pendente = true;
  ultimaEspera = Prontidao::Pronta;

  strlcpy(uidAnterior, uid, sizeof(uidAnterior));
  anteriorMs = agoraMs;
  temAnterior = true;

  Serial.println("[COLETA] cartao aceito: aguardando a vez de enviar o evento (um POST, sem reenvio automatico)");
}

Saida atualizar(const Condicoes &c) {
  Saida saida = {false, 0};
  if (!ATIVA || !pendente) return saida;

  const uint32_t agora = millis();

  // Cartão velho demais não é enviado: a coleta teria um horário que a pessoa já não reconhece.
  if (decorreu(agora, lidoPendenteMs, VALIDADE_CARTAO_PENDENTE_MS)) {
    pendente = false;
    Serial.printf("[COLETA] cartao DESCARTADO: nao foi possivel enviar em %lu s (%s)\n",
                  (unsigned long)(VALIDADE_CARTAO_PENDENTE_MS / 1000), textoEspera(ultimaEspera));
    anunciar(Desfecho::NaoEnviada);
    return saida;
  }

  const Prontidao prontidao =
      avaliarProntidao(c.wifiConectado, c.configuracaoValida, c.telemetriaEmEspera, emEsperaAposFalha(), c.filaTemLeituras,
                       c.houveRequisicao, c.desdeUltimaRequisicaoMs, INTERVALO_MINIMO_ENTRE_ENVIOS_MS);
  if (prontidao != Prontidao::Pronta) {
    if (prontidao != ultimaEspera) {
      ultimaEspera = prontidao;
      Serial.printf("[COLETA] cartao esperando para enviar: %s\n", textoEspera(prontidao));
    }
    return saida;
  }

  // Envia. O "Enviando..." é desenhado ANTES, porque a requisição bloqueia o loop() (até ~9 s no pior caso).
  totalTentativas++;
  Serial.printf("[COLETA] enviando evento rfid_lido (tentativa #%lu): POST %s\n", (unsigned long)totalTentativas,
                ClienteApi::urlEventos());
  TelaOled::mostrarAviso("Cartao lido", "Enviando coleta...", DURACAO_AVISO_ENVIANDO_OLED_MS);

  const ClienteApi::ResultadoEvento r = ClienteApi::enviarEventoRfid(uidPendente, uptimePendenteMs);
  pendente = false;
  saida.requisicaoFeita = r.httpStatus > 0 || r.duracaoMs > 0;  // houve tentativa de conexão: conta no intervalo mínimo
  if (r.httpStatus == 429) saida.retryAfterS = r.retryAfterS;

  Serial.printf("[COLETA] HTTP %d em %lu ms | evento gravado: %s | coleta.resultado=%s%s%s%s%s\n", r.httpStatus,
                (unsigned long)r.duracaoMs, r.eventoGravado ? "sim" : "nao",
                r.coletaResultado[0] != '\0' ? r.coletaResultado : "(nao veio)", r.coletaMotivo[0] != '\0' ? " motivo=" : "",
                r.coletaMotivo, r.codigoErro[0] != '\0' ? " erro=" : "", r.codigoErro);

  // O evento só vale como "gravado" se a API disse isso; sem isso, o texto de coleta.resultado nem é consultado.
  const Desfecho desfecho = interpretarResposta(r.httpStatus, r.eventoGravado ? r.coletaResultado : nullptr,
                                                r.eventoGravado ? r.coletaMotivo : nullptr);
  if (foiRegistrada(desfecho)) totalRegistradas++;

  if (exigeEsperaAposTentativa(desfecho)) {
    esperaInicioMs = millis();
    esperaDuracaoMs = ESPERA_APOS_FALHA_RFID_MS;
  }
  anunciar(desfecho);
  return saida;
}

const char *situacao() {
  if (!ATIVA) return "desligada";
  return pendente ? "pendente" : "pronta";
}

}  // namespace ColetaRfid
