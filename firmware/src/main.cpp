// RenVia — firmware do ESP32, primeiro MVP.
//
// HC-SR04 -> ESP32 -> Wi-Fi -> POST /api/v1/telemetria (Laravel) -> PostgreSQL -> dashboard.
//
// O firmware só mede e transmite a DISTÂNCIA BRUTA. Ocupação, estado e alertas são
// calculados pelo Laravel (contrato-telemetria §9).
//
// Organização (tarefas não bloqueantes com millis(), como o sketch 09_integrado):
//   tarefaWifi      conexão e reconexão
//   tarefaMedicao   um ciclo de medição a cada intervalo_envio_s -> fila (distância + temperatura,
//                   se houver leitura válida do DS18B20; a distância nunca depende dela)
//   SensorTemperatura::atualizar  máquina de estados NÃO bloqueante do DS18B20 (sensor_temperatura)
//   tarefaEnvio    esvazia a fila em lotes, respeitando esperas e o rate limit
//   tarefaLeds      LEDs = ESTADO DA LIXEIRA calculado pelo Laravel (verde normal, amarelo atenção, vermelho
//                   crítico; um por vez; todos apagados sem estado confirmado ou expirado) e autoteste "l"
//   tarefaStatus    linha de status a cada 10 s no monitor serial
//   TelaOled::atualizar  mostra ocupação (devolvida pelo Laravel), temperatura, Wi-Fi e envio na OLED (tela_oled); OPCIONAL:
//                   sem a tela o firmware se comporta exatamente igual
//   LeitorRfid::atualizar  MFRC522 (SPI): mostra o UID de um cartão no serial; OPCIONAL (o UID não autentica ninguém)
//   tarefaRfid      entrega o cartão lido à coleta (coleta_rfid) e deixa ela enviar UM evento rfid_lido quando a
//                   telemetria permitir (RFID_COLETA_HABILITADA = true, o valor atual). Com false NADA é enviado,
//                   enfileirado ou guardado: o cartão só aparece no serial. Os LEDs não participam (só o estado da lixeira)
//   tarefaComandos  "m" mede na hora (só diagnóstico, não envia), "s" status, "l" autoteste dos LEDs,
//                   "t" estado do sensor de temperatura (só imprime), "h" testa a API (GET /health, somente leitura),
//                   "d" testa o token (GET /dispositivo; só no modo diagnóstico; o servidor
//                   atualiza ultimo_contato_em), "?" ajuda
//
// MODO_DIAGNOSTICO_HTTP (config.h): true = nenhum POST; a fila só enche (ver config.h).
//
// Módulos: config.h (pinos e tempos), contador_boot (NVS), sensor_distancia (HC-SR04),
// sensor_temperatura (DS18B20) com temperatura_regras.h (validação pura), tela_oled (OLED I2C),
// leitor_rfid (MFRC522, SPI) com rfid_regras.h (regras puras), coleta_rfid (evento rfid_lido) com
// coleta_rfid_regras.h (regras puras),
// fila_leituras (buffer em RAM), cliente_api (HTTP/JSON).

#include <Arduino.h>
#include <WiFi.h>
#include <esp_system.h>

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Falta src/secrets.h: copie src/secrets.h.example para src/secrets.h e preencha (ver README.md)."
#endif

#include "cliente_api.h"
#include "coleta_rfid.h"
#include "config.h"
#include "contador_boot.h"
#include "estado_ocupacao.h"
#include "ocupacao_regras.h"
#include "fila_leituras.h"
#include "leitor_rfid.h"
#include "sensor_distancia.h"
#include "sensor_temperatura.h"
#include "temperatura_regras.h"
#include "tela_oled.h"

// ======================================================================= estado

// Situação do último envio, usada na OLED e na linha de status (os LEDs NÃO a mostram: ver estado da lixeira).
enum class SituacaoEnvio : uint8_t {
  Nenhum,          // ainda não houve envio neste boot
  Ok,              // 200 sem rejeitadas
  ComRejeitadas,   // 200 com alguma "rejeitada" (bug do firmware: investigar)
  FalhaRede,       // timeout, sem resposta, 5xx
  NaoAutorizado,   // 401 / 403
  SemInstalacao,   // 409
  LimiteExcedido,  // 429
  CorpoInvalido,   // 400 / 413 / 422
  ErroConfiguracao // 404 / 405 / 415 / inesperado
};

uint32_t bootCount = 0;
bool bootCountValido = false;  // false: a NVS falhou e NADA é enviado neste boot
bool configuracaoValida = false;
uint32_t proximaSequencia = 0;  // começa em 0 a cada boot (contrato §8, regra 2)
uint32_t intervaloEnvioS = INTERVALO_PADRAO_S;

FilaLeituras fila;

// Medição
bool primeiraMedicaoFeita = false;
uint32_t ultimaMedicaoMs = 0;
bool ultimaMedicaoValida = false;
uint16_t ultimaDistanciaMm = 0;
uint32_t medicoesOk = 0, medicoesFalhas = 0;

// Wi-Fi
bool wifiConectado = false;
uint32_t ultimaVerificacaoWifiMs = 0;
uint32_t ultimaTentativaWifiMs = 0;
uint32_t quedasWifi = 0;

// Estado da lixeira (lixeira.estado da resposta 200 do Laravel). Começa DESCONHECIDO a cada boot: nada vem
// da NVS, então os LEDs só acendem depois de uma confirmação real do servidor.
EstadoOcupacao::Nivel nivelConfirmado = EstadoOcupacao::Nivel::Desconhecido;
uint32_t nivelConfirmadoMs = 0;  // millis() da resposta que o confirmou (base da expiração)

// Ocupação mostrada na OLED (lixeira.ocupacao_pct da resposta 200): calculada pelo Laravel, a mesma do dashboard.
// SEM_VALOR a cada boot e sempre que a API disser "sem valor"; nunca vira 0 %. Vale o mesmo prazo do estado dos LEDs.
int16_t ocupacaoConfirmadaPct = OcupacaoRegras::SEM_VALOR;
uint32_t ocupacaoConfirmadaMs = 0;  // millis() da resposta que a confirmou (base da expiração)

// Autoteste dos LEDs (comando "l"): não mede, não enfileira, não envia.
bool autotesteLedsAtivo = false;
uint32_t autotesteLedsInicioMs = 0;

// Envio
SituacaoEnvio situacao = SituacaoEnvio::Nenhum;
// Última REQUISIÇÃO ao servidor, de telemetria OU de evento RFID: o balde de 10 por minuto é compartilhado, então os
// dois respeitam o mesmo intervalo mínimo (INTERVALO_MINIMO_ENTRE_ENVIOS_MS).
bool houveEnvio = false;
uint32_t ultimoEnvioMs = 0;
uint32_t inicioEsperaMs = 0, duracaoEsperaMs = 0;  // espera antes da próxima tentativa
uint32_t esperaTemporariaMs = ESPERA_TEMPORARIA_INICIAL_MS;
uint8_t tentativasCorpoInvalido = 0;
uint16_t tamanhoLote = TAMANHO_MAXIMO_LOTE;
uint32_t totalAceitas = 0, totalDuplicadas = 0, totalRejeitadas = 0, totalDescartadas = 0;
char ultimoEnvioTexto[64] = "nenhum";

uint32_t ultimoStatusMs = 0;

// ======================================================================= utilidades

const char *motivoReset(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON: return "POWERON (ligou agora)";
    case ESP_RST_EXT: return "EXT (botao EN/reset)";
    case ESP_RST_SW: return "SW (ESP.restart)";
    case ESP_RST_PANIC: return "PANIC (falha de software)";
    case ESP_RST_INT_WDT: return "INT_WDT (watchdog)";
    case ESP_RST_TASK_WDT: return "TASK_WDT (loop travou)";
    case ESP_RST_WDT: return "WDT (watchdog)";
    case ESP_RST_BROWNOUT: return "BROWNOUT (TENSAO CAIU: verificar alimentacao!)";
    case ESP_RST_DEEPSLEEP: return "DEEPSLEEP";
    default: return "OUTRO";
  }
}

const char *nomeSituacao(SituacaoEnvio s) {
  switch (s) {
    case SituacaoEnvio::Nenhum: return "nenhum";
    case SituacaoEnvio::Ok: return "OK";
    case SituacaoEnvio::ComRejeitadas: return "REJEITADAS";
    case SituacaoEnvio::FalhaRede: return "FALHA_REDE";
    case SituacaoEnvio::NaoAutorizado: return "NAO_AUTORIZADO";
    case SituacaoEnvio::SemInstalacao: return "SEM_INSTALACAO";
    case SituacaoEnvio::LimiteExcedido: return "LIMITE_429";
    case SituacaoEnvio::CorpoInvalido: return "CORPO_INVALIDO";
    case SituacaoEnvio::ErroConfiguracao: return "ERRO_CONFIG";
  }
  return "?";
}

// Situação do envio em até 14 caracteres, para a OLED ("Envio: <texto>" cabe em 21 colunas).
const char *textoEnvioParaTela(SituacaoEnvio s) {
  if (MODO_DIAGNOSTICO_HTTP) return "diagnostico";  // nenhum POST neste modo
  switch (s) {
    case SituacaoEnvio::Nenhum: return "aguardando";
    case SituacaoEnvio::Ok: return "OK";
    case SituacaoEnvio::ComRejeitadas: return "rejeitadas";
    case SituacaoEnvio::FalhaRede: return "falha de rede";
    case SituacaoEnvio::NaoAutorizado: return "nao autorizado";
    case SituacaoEnvio::SemInstalacao: return "sem instalacao";
    case SituacaoEnvio::LimiteExcedido: return "limite (429)";
    case SituacaoEnvio::CorpoInvalido: return "corpo invalido";
    case SituacaoEnvio::ErroConfiguracao: return "erro de config";
  }
  return "---";
}

int16_t ocupacaoVigente();  // definida junto de adotarOcupacao()

// Só repassa à tela o que o firmware já sabe. Nada é medido nem calculado aqui.
void tarefaTela() {
  const int16_t ocup = ocupacaoVigente();
  const AmostraTemperatura t = SensorTemperatura::ultimaValida();
  const DadosTela dados = {
      OcupacaoRegras::temValor(ocup),                // ocupação: só a que o Laravel confirmou e ainda vale
      ocup,
      t.valida,
      t.decimos,
      wifiConectado,
      textoEnvioParaTela(situacao),
  };
  TelaOled::atualizar(dados);
}

void esperar(uint32_t ms) {
  inicioEsperaMs = millis();
  duracaoEsperaMs = ms;
}

bool emEspera() {
  return (uint32_t)(millis() - inicioEsperaMs) < duracaoEsperaMs;
}

uint32_t esperaRestanteS() {
  if (!emEspera()) return 0;
  return (duracaoEsperaMs - (uint32_t)(millis() - inicioEsperaMs)) / 1000;
}

void iniciarWifi() {
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_SENHA);
  ultimaTentativaWifiMs = millis();
}

// ======================================================================= tarefas

void tarefaWifi() {
  // millis informa quantos milisegundos passou desde o esp32 tivesse ligado
  if (millis() - ultimaVerificacaoWifiMs < INTERVALO_VERIFICA_WIFI_MS) return;
  ultimaVerificacaoWifiMs = millis();

  const bool conectado = WiFi.status() == WL_CONNECTED;

  if (conectado && !wifiConectado) {
    Serial.printf("[WIFI] conectado | IP %s | RSSI %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
    // Voltou a rede: se a última falha foi de rede, esvazia a fila já (contrato §12).
    if (situacao == SituacaoEnvio::FalhaRede) {
      duracaoEsperaMs = 0;
      esperaTemporariaMs = ESPERA_TEMPORARIA_INICIAL_MS;
    }
  }
  if (!conectado && wifiConectado) {
    quedasWifi++;
    Serial.printf("[WIFI] CAIU (queda #%lu); leituras novas ficam na fila\n", (unsigned long)quedasWifi);
  }
  wifiConectado = conectado;

  // O core já tenta reconectar sozinho (setAutoReconnect); isto é um reforço.
  if (!conectado && millis() - ultimaTentativaWifiMs >= ESPERA_RECONEXAO_WIFI_MS) {
    Serial.println("[WIFI] sem conexao ha 30 s; nova tentativa");
    iniciarWifi();
  }
}

void tarefaMedicao() {
  const uint32_t agora = millis();
  if (!primeiraMedicaoFeita) {
    // Primeira medição do boot: espera o Wi-Fi (RSSI real) por até 20 s.
    if (!wifiConectado && agora < ESPERA_WIFI_PRIMEIRA_MEDICAO_MS) return;
  } else if ((uint64_t)(uint32_t)(agora - ultimaMedicaoMs) < (uint64_t)intervaloEnvioS * 1000ULL) {
    return;  // 64 bits: intervalo * 1000 não estoura nem com valores enormes vindos da API
  }
  primeiraMedicaoFeita = true;
  ultimaMedicaoMs = agora;

  const MedicaoDistancia m = SensorDistancia::medir();
  const uint64_t uptime = ClienteApi::uptimeMs();
  // A sequência é consumida por TODO ciclo, inclusive o que falhou (contrato §10).
  const uint32_t sequencia = proximaSequencia++;

  ultimaMedicaoValida = m.valida;
  if (!m.valida) {
    medicoesFalhas++;
    Serial.printf("[MEDICAO] seq=%lu FALHOU: so %u de %u amostras validas (minimo %u); nada enviado\n",
                  (unsigned long)sequencia, m.amostrasValidas, DISPAROS_POR_MEDICAO, AMOSTRAS_VALIDAS_MINIMAS);
    return;
  }
  medicoesOk++;
  ultimaDistanciaMm = m.distanciaMm;

  int16_t rssi = RSSI_SEM_CONEXAO;
  if (wifiConectado) {
    const int lido = WiFi.RSSI();
    if (lido < 0 && lido >= -127) rssi = (int16_t)lido;
  }

  if (!bootCountValido) {
    Serial.printf("[MEDICAO] %u mm, mas NAO enfileirada: boot_count invalido (NVS)\n", m.distanciaMm);
    return;
  }

  // Temperatura: opcional. Só acompanha a leitura se o DS18B20 tem uma leitura VÁLIDA e recente;
  // ausente, inválida (85,0, −127, fora da faixa) ou velha = sem temperatura_c, e a distância
  // segue normalmente.
  const AmostraTemperatura t = SensorTemperatura::ultimaValida();

  const Leitura leitura = {bootCount, sequencia, uptime, m.distanciaMm, rssi, m.rejeitadas, t.valida, t.decimos};
  if (fila.adicionar(leitura)) {
    Serial.println("[FILA] cheia: a leitura MAIS ANTIGA foi descartada");
  }

  char temperatura[16] = "sem";
  if (t.valida) {
    char valor[12];
    TemperaturaRegras::formatarDecimos(t.decimos, valor, sizeof(valor));
    snprintf(temperatura, sizeof(temperatura), "%s C", valor);
  }
  Serial.printf("[MEDICAO] boot=%lu seq=%lu distancia=%u mm (amostras %u/%u) rssi=%d temp=%s -> fila=%u\n",
                (unsigned long)bootCount, (unsigned long)sequencia, m.distanciaMm, m.amostrasValidas,
                DISPAROS_POR_MEDICAO, rssi, temperatura, fila.tamanho());
}

// Aceita o estado que o Laravel acabou de confirmar. Desconhecido (valor que o firmware não reconhece) APAGA
// os LEDs na hora: o servidor disse que o estado mudou para algo que não sei mostrar, e manter a cor antiga
// seria afirmar o que não foi confirmado.
void adotarNivel(EstadoOcupacao::Nivel novo) {
  using EstadoOcupacao::Nivel;
  if (novo == Nivel::Desconhecido) {
    if (nivelConfirmado != Nivel::Desconhecido) {
      Serial.println("[NIVEL] a resposta trouxe um estado que o firmware nao reconhece: LEDs apagados");
    } else {
      Serial.println("[NIVEL] AVISO: estado da resposta nao reconhecido; LEDs continuam apagados");
    }
    nivelConfirmado = Nivel::Desconhecido;
    return;
  }
  if (novo != nivelConfirmado) {
    Serial.printf("[NIVEL] estado da lixeira (Laravel): %s -> %s\n", EstadoOcupacao::nome(nivelConfirmado),
                  EstadoOcupacao::nome(novo));
  }
  nivelConfirmado = novo;
  nivelConfirmadoMs = millis();
}

// Aceita a ocupação que o Laravel acabou de informar (mesma regra do estado: só vem de uma resposta 200).
// SEM_VALOR (null, texto, decimal ou fora de 0..100) apaga o valor na hora: a tela passa a "--%", nunca a 0 %.
void adotarOcupacao(int16_t pct) {
  if (!OcupacaoRegras::temValor(pct)) {
    if (OcupacaoRegras::temValor(ocupacaoConfirmadaPct)) {
      Serial.println("[OCUP] a resposta nao trouxe ocupacao valida: OLED mostra --%");
    }
    ocupacaoConfirmadaPct = OcupacaoRegras::SEM_VALOR;
    return;
  }
  if (pct != ocupacaoConfirmadaPct) {
    Serial.printf("[OCUP] ocupacao da lixeira (Laravel): %d%%\n", (int)pct);
  }
  ocupacaoConfirmadaPct = pct;
  ocupacaoConfirmadaMs = millis();
}

// Ocupação que a tela pode mostrar AGORA: a confirmada, se ainda vale (mesmo prazo do estado dos LEDs).
int16_t ocupacaoVigente() {
  return OcupacaoRegras::valorVigente(ocupacaoConfirmadaPct, millis(), ocupacaoConfirmadaMs, intervaloEnvioS,
                                      FATOR_EXPIRACAO_ESTADO);
}

void registrarResultado(const ResultadoEnvio &r) {
  switch (r.classe) {
    case ClasseResposta::Processada: {
      totalAceitas += r.aceitas;
      totalDuplicadas += r.duplicadas;
      totalRejeitadas += r.rejeitadas;
      situacao = r.rejeitadas > 0 ? SituacaoEnvio::ComRejeitadas : SituacaoEnvio::Ok;
      esperaTemporariaMs = ESPERA_TEMPORARIA_INICIAL_MS;
      tentativasCorpoInvalido = 0;
      duracaoEsperaMs = 0;
      if (r.semResultado > 0) {
        Serial.printf("[ENVIO] AVISO: %u itens sem resultado correspondente continuam na fila\n", r.semResultado);
      }
      // Contrato §5.6: aplicar o intervalo da lixeira, ignorando valores abaixo de 10 s.
      if (r.intervaloEnvioS >= INTERVALO_MINIMO_ACEITO_S && r.intervaloEnvioS != intervaloEnvioS) {
        Serial.printf("[CONFIG] intervalo de envio: %lu s -> %lu s (configuracao da lixeira)\n",
                      (unsigned long)intervaloEnvioS, (unsigned long)r.intervaloEnvioS);
        intervaloEnvioS = r.intervaloEnvioS;
      } else if (r.intervaloEnvioS > 0 && r.intervaloEnvioS < INTERVALO_MINIMO_ACEITO_S) {
        Serial.printf("[CONFIG] intervalo de %lu s ignorado (minimo %lu s)\n", (unsigned long)r.intervaloEnvioS,
                      (unsigned long)INTERVALO_MINIMO_ACEITO_S);
      }
      snprintf(ultimoEnvioTexto, sizeof(ultimoEnvioTexto), "200 aceitas=%u dup=%u rej=%u", r.aceitas,
               r.duplicadas, r.rejeitadas);
      // Estado da lixeira: SÓ de uma resposta 200 que o trouxe. Falha de rede, 4xx/5xx e resposta ilegível
      // nunca chegam aqui com estado, então não mudam nada (o estado anterior só expira com o tempo).
      if (r.estadoPresente) adotarNivel(r.estadoNivel);
      if (r.ocupacaoPresente) adotarOcupacao(r.ocupacaoPct);
      return;
    }
    case ClasseResposta::NaoAutorizado:
      situacao = SituacaoEnvio::NaoAutorizado;
      esperar(ESPERA_NAO_AUTORIZADO_MS);
      Serial.println("[ENVIO] TOKEN invalido ou dispositivo desativado: conferir secrets.h e o dashboard. "
                     "Fila mantida; nova tentativa em ~1 h (ou reinicie a placa).");
      break;
    case ClasseResposta::SemInstalacao:
      situacao = SituacaoEnvio::SemInstalacao;
      esperar(ESPERA_SEM_INSTALACAO_MS);
      Serial.println("[ENVIO] dispositivo SEM INSTALACAO ATIVA: instalar em uma lixeira no dashboard. "
                     "Fila mantida; nova tentativa em ~15 min.");
      break;
    case ClasseResposta::LimiteExcedido: {
      situacao = SituacaoEnvio::LimiteExcedido;
      const uint32_t ms = r.retryAfterS > 0 ? r.retryAfterS * 1000UL : ESPERA_429_PADRAO_MS;
      esperar(ms);
      Serial.printf("[ENVIO] limite de requisicoes (429): aguardando %lu s (Retry-After)\n", (unsigned long)(ms / 1000));
      break;
    }
    case ClasseResposta::CorpoGrande:
      situacao = SituacaoEnvio::CorpoInvalido;
      if (tamanhoLote > 1) {
        tamanhoLote = tamanhoLote / 2;
        Serial.printf("[ENVIO] corpo grande demais (413): lote reduzido para %u itens\n", tamanhoLote);
      } else {
        fila.removerPrimeiras(1);
        totalDescartadas++;
        Serial.println("[ENVIO] !!! 413 com 1 item: leitura descartada (bug do firmware)");
      }
      break;
    case ClasseResposta::CorpoInvalido:
      situacao = SituacaoEnvio::CorpoInvalido;
      tentativasCorpoInvalido++;
      Serial.printf("[ENVIO] !!! corpo recusado (%d %s), tentativa %u de %u: bug do firmware\n", r.httpStatus,
                    r.codigoErro, tentativasCorpoInvalido, TENTATIVAS_CORPO_INVALIDO);
      if (tentativasCorpoInvalido >= TENTATIVAS_CORPO_INVALIDO) {
        // Contrato §12: não reenviar o mesmo corpo em laço; descartar após algumas tentativas.
        fila.removerPrimeiras(r.enviadas);
        totalDescartadas += r.enviadas;
        tentativasCorpoInvalido = 0;
        Serial.printf("[ENVIO] !!! %u leituras DESCARTADAS apos %u tentativas\n", r.enviadas, TENTATIVAS_CORPO_INVALIDO);
      } else {
        esperar(ESPERA_CORPO_INVALIDO_MS);
      }
      break;
    case ClasseResposta::ErroConfiguracao:
      situacao = SituacaoEnvio::ErroConfiguracao;
      esperar(ESPERA_ERRO_CONFIGURACAO_MS);
      Serial.printf("[ENVIO] resposta inesperada %d (%s): conferir API_URL_BASE. Fila mantida.\n", r.httpStatus,
                    r.codigoErro);
      break;
    case ClasseResposta::Temporaria: {
      situacao = SituacaoEnvio::FalhaRede;
      esperar(esperaTemporariaMs);
      Serial.printf("[ENVIO] falha temporaria (%d %s): fila mantida; nova tentativa em %lu s\n", r.httpStatus,
                    r.codigoErro, (unsigned long)(esperaTemporariaMs / 1000));
      // Espera crescente: 5, 10, 20 s... até o intervalo de envio (contrato §12).
      const uint64_t teto64 = (uint64_t)intervaloEnvioS * 1000ULL;
      const uint32_t teto = teto64 > 0xFFFFFFFFULL ? 0xFFFFFFFFUL : (uint32_t)teto64;
      const uint64_t dobro = (uint64_t)esperaTemporariaMs * 2ULL;
      esperaTemporariaMs = dobro > teto ? teto : (uint32_t)dobro;
      if (esperaTemporariaMs < ESPERA_TEMPORARIA_INICIAL_MS) esperaTemporariaMs = ESPERA_TEMPORARIA_INICIAL_MS;
      break;
    }
  }
  snprintf(ultimoEnvioTexto, sizeof(ultimoEnvioTexto), "%d %s %s", r.httpStatus,
           ClienteApi::nomeDaClasse(r.classe), r.codigoErro);
}

void tarefaEnvio() {
  // MODO DIAGNOSTICO: nenhum POST, a fila nao e esvaziada (ver config.h).
  if (MODO_DIAGNOSTICO_HTTP) return;
  if (fila.vazia() || !wifiConectado || !configuracaoValida || emEspera()) return;
  // Rate limit do servidor: 10/min. Nunca duas requisições a menos de 7 s.
  if (houveEnvio && millis() - ultimoEnvioMs < INTERVALO_MINIMO_ENTRE_ENVIOS_MS) return;

  const ResultadoEnvio r = ClienteApi::enviarTelemetria(fila, tamanhoLote);

  houveEnvio = true;
  ultimoEnvioMs = millis();

  Serial.printf("[ENVIO] %u leituras (%lu bytes) -> HTTP %d (%s)\n", r.enviadas, (unsigned long)r.tamanhoCorpo,
                r.httpStatus, ClienteApi::nomeDaClasse(r.classe));
  registrarResultado(r);
}

// LEDs = estado da lixeira confirmado pelo Laravel, um por vez; nada aceso sem estado válido.
// Wi-Fi e resultado do envio ficam na OLED e no serial (não nos LEDs).
void tarefaLeds() {
  using namespace EstadoOcupacao;
  const uint32_t agora = millis();

  // Expiração: sem nova confirmação em FATOR x intervalo, o estado deixa de valer.
  if (nivelConfirmado != Nivel::Desconhecido &&
      expirou(agora, nivelConfirmadoMs, intervaloEnvioS, FATOR_EXPIRACAO_ESTADO)) {
    Serial.printf("[NIVEL] estado '%s' EXPIROU (sem confirmacao do Laravel ha mais de %lu s): LEDs apagados\n",
                  nome(nivelConfirmado), (unsigned long)(prazoMs(intervaloEnvioS, FATOR_EXPIRACAO_ESTADO) / 1000ULL));
    nivelConfirmado = Nivel::Desconhecido;
  }

  // Autoteste: tem prioridade enquanto dura; ao acabar, volta sozinho ao estado válido (ou apaga tudo).
  if (autotesteLedsAtivo && !autotesteEmAndamento(agora - autotesteLedsInicioMs, PASSO_AUTOTESTE_LEDS_MS)) {
    autotesteLedsAtivo = false;
    Serial.printf("[TESTE LED] fim do autoteste. LEDs: %s\n",
                  nivelConfirmado == Nivel::Desconhecido ? "todos apagados (sem estado valido)"
                                                         : "voltam ao estado confirmado");
  }

  const Leds leds = autotesteLedsAtivo ? ledsDoAutoteste(agora - autotesteLedsInicioMs, PASSO_AUTOTESTE_LEDS_MS)
                                       : ledsDoNivel(nivelConfirmado);
  digitalWrite(PINO_LED_VERDE, leds.verde ? HIGH : LOW);
  digitalWrite(PINO_LED_AMARELO, leds.amarelo ? HIGH : LOW);
  digitalWrite(PINO_LED_VERMELHO, leds.vermelho ? HIGH : LOW);
}

// Comando "l": percorre verde, amarelo e vermelho. Só mexe nos LEDs: não mede, não enfileira, não consome
// sequência, não chama a API e não toca nos alertas nem no estado confirmado.
void iniciarAutotesteLeds() {
  using EstadoOcupacao::Nivel;
  if (autotesteLedsAtivo) {
    Serial.println("[TESTE LED] ja em andamento; aguarde o fim");
    return;
  }
  autotesteLedsAtivo = true;
  autotesteLedsInicioMs = millis();
  Serial.printf("[TESTE LED] verde, amarelo e vermelho, %lu s cada. NAO mede, NAO enfileira, NAO envia nada. "
                "Depois: %s\n",
                (unsigned long)(PASSO_AUTOTESTE_LEDS_MS / 1000),
                nivelConfirmado == Nivel::Desconhecido ? "todos apagados (nao ha estado valido)"
                                                       : "volta ao estado confirmado pelo Laravel");
}

// Cartão lido -> coleta. O leitor só lê; a coleta decide se envia (flag, antirrepetição, prioridade da telemetria,
// rate limit). Uma falha aqui nunca mexe na medição, na fila, nos LEDs, na OLED nem no Wi-Fi.
void tarefaRfid() {
  if (LeitorRfid::atualizar()) {
    ColetaRfid::cartaoLido(LeitorRfid::ultimoUid(), ClienteApi::uptimeMs(), millis());
  }

  const ColetaRfid::Condicoes condicoes = {wifiConectado,
                                           configuracaoValida,
                                           emEspera(),
                                           !fila.vazia(),
                                           houveEnvio,
                                           millis() - ultimoEnvioMs};
  const ColetaRfid::Saida saida = ColetaRfid::atualizar(condicoes);
  if (saida.requisicaoFeita) {
    houveEnvio = true;
    ultimoEnvioMs = millis();  // a telemetria também espera o intervalo mínimo depois de um evento
    if (saida.retryAfterS > 0) {
      // 429: o balde é compartilhado, então a telemetria também espera o que o servidor pediu.
      esperar(saida.retryAfterS * 1000UL);
      Serial.printf("[COLETA] limite de requisicoes (429): telemetria e RFID aguardam %lu s (Retry-After)\n",
                    (unsigned long)saida.retryAfterS);
    }
  }
}

void tarefaStatus() {
  if (millis() - ultimoStatusMs < INTERVALO_STATUS_MS) return;
  ultimoStatusMs = millis();

  char distancia[16];
  if (ultimaMedicaoValida) {
    snprintf(distancia, sizeof(distancia), "%u mm", ultimaDistanciaMm);
  } else {
    snprintf(distancia, sizeof(distancia), primeiraMedicaoFeita ? "FALHA" : "-");
  }

  char temperatura[16] = "--";
  const AmostraTemperatura t = SensorTemperatura::ultimaValida();
  if (t.valida) {
    char valor[12];
    TemperaturaRegras::formatarDecimos(t.decimos, valor, sizeof(valor));
    snprintf(temperatura, sizeof(temperatura), "%s C", valor);
  }

  // Estado da lixeira nos LEDs: "--" sem estado válido; senão o nível e há quantos segundos o Laravel o confirmou.
  char nivel[32] = "--";
  if (nivelConfirmado != EstadoOcupacao::Nivel::Desconhecido) {
    snprintf(nivel, sizeof(nivel), "%s(%lus)", EstadoOcupacao::nome(nivelConfirmado),
             (unsigned long)((uint32_t)(millis() - nivelConfirmadoMs) / 1000));
  }

  // Ocupação que a OLED mostra agora (do Laravel): "--" sem valor confirmado ou vencido.
  char ocupTexto[8] = "--";
  const int16_t ocupAgora = ocupacaoVigente();
  if (OcupacaoRegras::temValor(ocupAgora)) snprintf(ocupTexto, sizeof(ocupTexto), "%d%%", (int)ocupAgora);

  Serial.printf("[STATUS %lus] boot=%lu seq=%lu fila=%u dist=%s temp=%s rssi=%d wifi=%s %s oled=%s rfid=%s coleta=%s nivel=%s ocup=%s | envio=%s (%s)",
                (unsigned long)(millis() / 1000), (unsigned long)bootCount, (unsigned long)proximaSequencia,
                fila.tamanho(), distancia, temperatura, wifiConectado ? WiFi.RSSI() : 0, wifiConectado ? "OK" : "--",
                wifiConectado ? WiFi.localIP().toString().c_str() : "", TelaOled::situacao(), LeitorRfid::situacao(), ColetaRfid::situacao(), nivel, ocupTexto,
                MODO_DIAGNOSTICO_HTTP ? "DIAGNOSTICO(sem POST)" : nomeSituacao(situacao), ultimoEnvioTexto);
  if (emEspera()) {
    Serial.printf(" proxima tentativa em %lus", (unsigned long)esperaRestanteS());
  }
  Serial.printf(" | intervalo=%lus heap=%u\n", (unsigned long)intervaloEnvioS, ESP.getFreeHeap());
}

void imprimirAjuda() {
  if (MODO_DIAGNOSTICO_HTTP) {
    Serial.println("[DIAG] comandos: m = medir agora | t = temperatura | s = status | l = autoteste dos LEDs | "
                   "h = testar API (GET /health) | d = testar token (GET /dispositivo) | ? = ajuda");
  } else {
    Serial.println("[DIAG] comandos: m = medir agora | t = temperatura | s = status | l = autoteste dos LEDs | "
                   "h = testar API (GET /health) | ? = ajuda");
  }
}

bool mesmoTexto(const char *a, const char *b) {
  return strcmp(a, b) == 0;
}

// Comando "d" (SÓ no modo diagnóstico): GET /api/v1/dispositivo com o token do secrets.h.
// Não é POST e não grava leitura nem evento, mas o servidor ATUALIZA
// dispositivos.ultimo_contato_em (contrato-telemetria §1.1). O token nunca é impresso.
void diagnosticoDispositivo() {
  Serial.println("[AUTH] ---- diagnostico de autenticacao do dispositivo ----");

  if (!MODO_DIAGNOSTICO_HTTP) {
    Serial.println("[AUTH] comando 'd' so existe com MODO_DIAGNOSTICO_HTTP = true. Nada foi enviado.");
    return;
  }
  if (!configuracaoValida) {
    Serial.println("[AUTH] FALHA: configuracao invalida (veja a linha [CONFIG] do boot: URL ou token fora do formato). "
                   "Nada foi enviado.");
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[AUTH] FALHA: Wi-Fi desconectado. Aguarde [WIFI] conectado e tente de novo.");
    return;
  }

  Serial.println("[AUTH] AVISO: o servidor vai atualizar dispositivos.ultimo_contato_em deste dispositivo.");
  Serial.printf("[AUTH] GET %s (Authorization: Bearer <oculto>, dispositivo id %s) ...\n",
                ClienteApi::urlDispositivo(), ClienteApi::idDoDispositivo());

  const ClienteApi::ResultadoDispositivo r = ClienteApi::diagnosticarDispositivo();

  if (r.httpStatus < 0) {
    Serial.printf("[AUTH] FALHA: nao foi possivel acessar a API (erro %d: %s) em %lu ms\n", r.httpStatus,
                  ClienteApi::explicarErroHttp(r.httpStatus), (unsigned long)r.duracaoMs);
    Serial.println("[AUTH] Dica: o comando 'h' testa so a rede; confira IP, porta 8000 e firewall.");
    return;
  }

  Serial.printf("[AUTH] codigo HTTP: %d em %lu ms%s%s\n", r.httpStatus, (unsigned long)r.duracaoMs,
                r.codigoErro[0] != '\0' ? " | erro.codigo=" : "", r.codigoErro);

  switch (r.httpStatus) {
    case 200:
      break;  // tratado abaixo
    case 401:
      Serial.println("[AUTH] FALHA 401: token AUSENTE ou INVALIDO (id inexistente ou segredo errado). "
                     "Gere/rotacione o token no dashboard e atualize DISPOSITIVO_TOKEN em secrets.h.");
      return;
    case 403:
      Serial.println("[AUTH] FALHA 403: o token e valido, mas o dispositivo esta DESATIVADO. "
                     "Peca ao admin para reativa-lo no dashboard.");
      return;
    case 404:
      Serial.println("[AUTH] FALHA 404: a rota nao existe nesse endereco. Confira API_URL_BASE (porta/caminho) "
                     "e se esse servidor e mesmo o Laravel do RenVia.");
      return;
    case 409:
      Serial.println("[AUTH] 409: token VALIDO (o dispositivo foi autenticado), mas SEM INSTALACAO ATIVA. "
                     "Instale o dispositivo em uma lixeira no dashboard.");
      return;
    case 429:
      Serial.printf("[AUTH] 429: limite de requisicoes (10/min). Aguarde %lu s e tente de novo.\n",
                    (unsigned long)(r.retryAfterS > 0 ? r.retryAfterS : 60));
      return;
    default:
      Serial.printf("[AUTH] FALHA: resposta inesperada (HTTP %d). %s\n", r.httpStatus,
                    r.httpStatus >= 500 ? "Erro interno do Laravel: veja storage/logs/laravel.log." : "Confira a URL base.");
      return;
  }

  if (!r.corpoLegivel) {
    Serial.println("[AUTH] FALHA: HTTP 200, mas a resposta nao tem o formato esperado do contrato (dispositivo/instalacao).");
    return;
  }

  Serial.printf("[AUTH] dispositivo: id=%s codigo=%s tipo=%s | instalacao ativa id=%s | lixeira=%s\n", r.dispositivoId,
                r.dispositivoCodigo, r.dispositivoTipo, r.instalacaoId, r.lixeiraCodigo);

  // O id da resposta deve ser o mesmo que está no token (a parte antes do ponto).
  const bool idConfere = mesmoTexto(r.dispositivoId, ClienteApi::idDoDispositivo());
  const bool dispositivoConfere = mesmoTexto(r.dispositivoCodigo, DIAGNOSTICO_DISPOSITIVO_ESPERADO);
  const bool tipoConfere = mesmoTexto(r.dispositivoTipo, DIAGNOSTICO_TIPO_ESPERADO);
  const bool lixeiraConfere = mesmoTexto(r.lixeiraCodigo, DIAGNOSTICO_LIXEIRA_ESPERADA);

  Serial.printf("[AUTH] id do token = id da API: %s\n", idConfere ? "SIM" : "NAO");
  Serial.printf("[AUTH] dispositivo e %s (tipo %s): %s\n", DIAGNOSTICO_DISPOSITIVO_ESPERADO, DIAGNOSTICO_TIPO_ESPERADO,
                (dispositivoConfere && tipoConfere) ? "SIM" : "NAO");
  Serial.printf("[AUTH] instalacao ativa na lixeira %s: %s\n", DIAGNOSTICO_LIXEIRA_ESPERADA,
                lixeiraConfere ? "SIM" : "NAO");

  if (idConfere && dispositivoConfere && tipoConfere && lixeiraConfere) {
    Serial.println("[AUTH] SUCESSO: token autenticado como ESP32-001, com instalacao ativa na REN-001. "
                   "Nenhuma leitura foi criada.");
  } else {
    Serial.println("[AUTH] ATENCAO: a autenticacao funcionou, mas o dispositivo/lixeira NAO confere com o esperado. "
                   "Confira o token no secrets.h e a instalacao no dashboard.");
  }
}

// Comando "h": confere o Wi-Fi e faz GET /api/v1/health. Endpoint público e somente leitura:
// não envia token, não envia corpo, não enfileira nada e não consome sequência.
void diagnosticoHealth() {
  Serial.println("[HEALTH] ---- diagnostico de conexao com a API ----");

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[HEALTH] FALHA: Wi-Fi desconectado. Aguarde a conexao ([WIFI] conectado) e tente de novo.");
    return;
  }
  Serial.printf("[HEALTH] Wi-Fi OK | IP %s | RSSI %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  Serial.printf("[HEALTH] GET %s ...\n", ClienteApi::urlHealth());

  const ClienteApi::ResultadoHealth r =ClienteApi::diagnosticarHealth();

  if (r.httpStatus < 0) {
    Serial.printf("[HEALTH] FALHA: nao foi possivel acessar a API (erro %d: %s) em %lu ms\n", r.httpStatus,
                  ClienteApi::explicarErroHttp(r.httpStatus), (unsigned long)r.duracaoMs);
    Serial.println("[HEALTH] Confira: Laravel rodando com --host=0.0.0.0, IP em API_URL_BASE (secrets.h), "
                   "mesma rede Wi-Fi e regra de firewall para a porta 8000.");
    return;
  }

  Serial.printf("[HEALTH] codigo HTTP: %d em %lu ms\n", r.httpStatus, (unsigned long)r.duracaoMs);
  Serial.printf("[HEALTH] resposta: %s\n", r.corpo[0] != '\0' ? r.corpo : "(vazia)");
  if (r.httpStatus == 200) {
    Serial.println("[HEALTH] SUCESSO: o ESP32 acessou a API Laravel. Nada foi gravado no banco.");
  } else {
    Serial.printf("[HEALTH] FALHA: a API respondeu, mas com HTTP %d (esperado 200). Confira a URL base.\n",
                  r.httpStatus);
  }
}

// Comandos do monitor serial (115200, "Nova linha"). Só diagnóstico: nada aqui enfileira,
// envia telemetria ou consome sequência.
void tarefaComandos() {
  if (!Serial.available()) return;
  const char c = (char)Serial.read();
  if (c == 'm' || c == 'M') {
    Serial.println("[DIAG] medicao avulsa (NAO entra na fila, NAO e enviada):");
    SensorDistancia::medir(true);
  } else if (c == 't' || c == 'T') {
    SensorTemperatura::imprimirDiagnostico();  // só imprime o estado; não converte, não enfileira
  } else if (c == 's' || c == 'S') {
    ultimoStatusMs = millis() - INTERVALO_STATUS_MS;  // imprime o status agora
  } else if (c == 'l' || c == 'L') {
    iniciarAutotesteLeds();
  } else if (c == 'h' || c == 'H') {
    diagnosticoHealth();
  } else if (c == 'd' || c == 'D') {
    diagnosticoDispositivo();
  } else if (c == '?') {
    imprimirAjuda();
  }
}

// ======================================================================= setup / loop

void setup() {
  Serial.begin(VELOCIDADE_SERIAL);
  delay(300);

  Serial.println();
  Serial.println("==================================================");
  Serial.printf("RenVia firmware %s | reset: %s\n", FIRMWARE_VERSAO, motivoReset(esp_reset_reason()));
  Serial.printf("Chip %s rev %d | heap livre %u bytes\n", ESP.getChipModel(), ESP.getChipRevision(), ESP.getFreeHeap());

  // LEDs: acendem os três por meio segundo (confere a fiação a cada boot). Depois ficam APAGADOS até o Laravel
  // confirmar o estado da lixeira (nada de verde por padrão).
  pinMode(PINO_LED_VERMELHO, OUTPUT);
  pinMode(PINO_LED_VERDE, OUTPUT);
  pinMode(PINO_LED_AMARELO, OUTPUT);
  digitalWrite(PINO_LED_VERMELHO, HIGH);
  digitalWrite(PINO_LED_VERDE, HIGH);
  digitalWrite(PINO_LED_AMARELO, HIGH);

  // Servo fora do escopo: linha de sinal parada em nível baixo (sem pulsos, o servo não se move).
  pinMode(PINO_SERVO, OUTPUT);
  digitalWrite(PINO_SERVO, LOW);

  SensorDistancia::iniciar();
  // DS18B20: procura o sensor e já dispara a 1ª conversão (sem bloquear). Sem sensor, o firmware
  // segue só com distância. Fica ANTES da NVS e do Wi-Fi só para a 1ª leitura estar pronta cedo.
  SensorTemperatura::iniciar();
  // OLED (opcional): sonda o I2C e mostra a abertura. Sem tela, só registra no serial e segue.
  TelaOled::iniciar();
  // RFID (opcional, só diagnóstico): sonda o MFRC522 no SPI. Sem leitor, só registra no serial e segue.
  LeitorRfid::iniciar();
  ColetaRfid::iniciar();  // só informa no serial se a coleta por RFID está ligada

  // 1) boot_count ANTES de qualquer medição ou envio (contrato §8, regra 1).
  bootCountValido = ContadorBoot::incrementarEPersistir(&bootCount);
  if (bootCountValido) {
    Serial.printf("[BOOT] boot_count=%lu (gravado e conferido na NVS); sequencia recomeca em 0\n",
                  (unsigned long)bootCount);
  } else {
    Serial.println("[BOOT] !!! boot_count NAO persistido: este boot NAO envia leituras (sem estado da lixeira: LEDs apagados)");
  }

  // 2) Configuração (sem imprimir token nem senha).
  configuracaoValida = ClienteApi::configurar(API_URL_BASE, DISPOSITIVO_TOKEN);
  Serial.printf("[CONFIG] API: %s | dispositivo id: %s | token: %s\n", ClienteApi::urlTelemetria(),
                ClienteApi::idDoDispositivo(), configuracaoValida ? "formato ok" : "INVALIDO");
  if (MODO_DIAGNOSTICO_HTTP) {
    Serial.println("[MODO DIAGNOSTICO HTTP] ATIVO: NENHUM POST sera enviado (telemetria/eventos). "
                   "A fila nao e esvaziada. Digite h + Enter para testar GET /api/v1/health.");
  }

  delay(500);
  digitalWrite(PINO_LED_VERMELHO, LOW);
  digitalWrite(PINO_LED_VERDE, LOW);
  digitalWrite(PINO_LED_AMARELO, LOW);

  // 3) Wi-Fi por último (começa a puxar corrente).
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  Serial.printf("[WIFI] conectando em \"%s\"...\n", WIFI_SSID);
  iniciarWifi();
  imprimirAjuda();
}

void loop() {
  tarefaComandos();
  tarefaWifi();
  SensorTemperatura::atualizar();  // antes da medição: a leitura pronta já está disponível
  tarefaMedicao();
  tarefaEnvio();
  tarefaLeds();
  tarefaStatus();
  tarefaTela();
  tarefaRfid();  // opcional: sem leitor só sonda de vez em quando; sem a flag da coleta, o cartão só aparece no serial
  delay(10);
}
