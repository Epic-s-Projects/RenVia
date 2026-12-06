#include "cliente_api.h"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <esp_timer.h>

#include "config.h"
#include "temperatura_regras.h"

namespace {

String url;          // <API_URL_BASE>/api/v1/telemetria
String urlSaude;      // <API_URL_BASE>/api/v1/health (diagnóstico, público)
String urlRotaDispositivo;  // <API_URL_BASE>/api/v1/dispositivo (diagnóstico, autenticado)
String urlRotaEventos;      // <API_URL_BASE>/api/v1/eventos (só montada com RFID_COLETA_HABILITADA)
String autorizacao;   // "Bearer <id>.<segredo>" — NUNCA imprimir
char idDispositivo[20] = "?";

bool caractereDoSegredo(char c) {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_';
}

// Contrato §2.1: <id>.<segredo>; id inteiro positivo sem zero à esquerda (1 a 18 dígitos);
// segredo com exatamente 43 caracteres A-Z a-z 0-9 - _.
bool tokenTemFormatoValido(const char *token) {
  const char *ponto = strchr(token, '.');
  if (ponto == nullptr) {
    return false;
  }
  const size_t tamanhoId = (size_t)(ponto - token);
  if (tamanhoId < 1 || tamanhoId > 18 || token[0] == '0') {
    return false;
  }
  for (size_t i = 0; i < tamanhoId; i++) {
    if (token[i] < '0' || token[i] > '9') {
      return false;
    }
  }
  const char *segredo = ponto + 1;
  if (strlen(segredo) != 43) {
    return false;
  }
  for (size_t i = 0; i < 43; i++) {
    if (!caractereDoSegredo(segredo[i])) {
      return false;
    }
  }
  return true;
}

ClasseResposta classificar(int status) {
  if (status < 0) return ClasseResposta::Temporaria;  // sem resposta: conexão, timeout
  if (status == 200) return ClasseResposta::Processada;
  if (status == 401 || status == 403) return ClasseResposta::NaoAutorizado;
  if (status == 409) return ClasseResposta::SemInstalacao;
  if (status == 429) return ClasseResposta::LimiteExcedido;
  if (status == 413) return ClasseResposta::CorpoGrande;
  if (status == 400 || status == 422) return ClasseResposta::CorpoInvalido;
  if (status >= 500) return ClasseResposta::Temporaria;
  // 404, 405, 415 e qualquer outro código inesperado: configuração ou firmware errados.
  // Os DADOS estão certos, então a fila é mantida.
  return ClasseResposta::ErroConfiguracao;
}

// Monta o corpo com as n primeiras leituras. uptime_envio_ms é lido AGORA, a cada
// tentativa (contrato §7.1: reaproveitar um valor antigo deslocaria todo o lote).
void montarCorpo(const FilaLeituras &fila, uint16_t n, String &corpo) {
  JsonDocument doc;
  doc["firmware"] = FIRMWARE_VERSAO;
  doc["uptime_envio_ms"] = ClienteApi::uptimeMs();
  JsonArray leituras = doc["leituras"].to<JsonArray>();
  for (uint16_t i = 0; i < n; i++) {
    const Leitura &l = fila.em(i);
    JsonObject item = leituras.add<JsonObject>();
    item["boot_count"] = l.bootCount;
    item["sequencia"] = l.sequencia;
    item["uptime_ms"] = l.uptimeMs;  // modo B: nunca medido_em (sem NTP, contrato §7)
    item["distancia_mm"] = l.distanciaMm;
    item["rssi"] = l.rssi;
    item["leituras_rejeitadas"] = l.rejeitadas;
    if (l.temTemperatura) {
      // Número JSON EXATO a partir de décimos ("27.4", nunca "27.399999"); sem temperatura
      // válida o campo é OMITIDO, nunca enviado como null, 0, 85 ou -127 (contrato §5.1).
      // serialized(): o ArduinoJson copia este texto para o documento, então o buffer local basta.
      char temperatura[12];
      const int tamanho = TemperaturaRegras::formatarDecimos(l.temperaturaDecimos, temperatura, sizeof(temperatura));
      item["temperatura_c"] = serialized(temperatura, (size_t)tamanho);
    }
  }
  corpo = "";
  serializeJson(doc, corpo);
}

void copiarCodigoErro(JsonDocument &doc, char *destino, size_t tamanho) {
  const char *codigo = doc["erro"]["codigo"] | "";
  strlcpy(destino, codigo, tamanho);
}

// 200: casa cada resultado com o item enviado (pelo "indice" e conferindo boot_count e
// sequencia) e remove da fila os finais. Item sem resultado correspondente fica na fila
// e será reenviado (seguro: a idempotência do servidor o devolve como "duplicada").
void processarResultados(JsonDocument &doc, FilaLeituras &fila, ResultadoEnvio &r) {
  bool remover[TAMANHO_MAXIMO_LOTE] = {false};
  uint16_t finais = 0;

  for (JsonObject res : doc["resultados"].as<JsonArray>()) {
    const long indice = res["indice"] | -1L;
    if (indice < 0 || indice >= (long)r.enviadas || remover[indice]) {
      continue;
    }
    const Leitura &l = fila.em((uint16_t)indice);
    if (!res["boot_count"].is<uint32_t>() || !res["sequencia"].is<uint32_t>() ||
        res["boot_count"].as<uint32_t>() != l.bootCount || res["sequencia"].as<uint32_t>() != l.sequencia) {
      Serial.printf("[ENVIO] AVISO: resultado do indice %ld nao corresponde ao item enviado; item mantido\n", indice);
      continue;
    }

    const char *status = res["status"] | "";
    if (strcmp(status, "aceita") == 0) {
      r.aceitas++;
    } else if (strcmp(status, "duplicada") == 0) {
      r.duplicadas++;
    } else if (strcmp(status, "rejeitada") == 0) {
      r.rejeitadas++;
      String detalhes;
      serializeJson(res["erro"]["detalhes"], detalhes);
      Serial.println("[ENVIO] !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
      Serial.printf("[ENVIO] !!! LEITURA REJEITADA (final, nao sera reenviada): boot=%lu seq=%lu\n",
                    (unsigned long)l.bootCount, (unsigned long)l.sequencia);
      Serial.printf("[ENVIO] !!! erro.codigo=%s detalhes=%s\n", (const char *)(res["erro"]["codigo"] | "?"),
                    detalhes.c_str());
      Serial.println("[ENVIO] !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
    } else {
      // Status novo (mudança compatível do contrato, §11): numa resposta 200 todo status
      // é final, então o item sai da fila, mas fica registrado.
      Serial.printf("[ENVIO] AVISO: status desconhecido \"%s\" (boot=%lu seq=%lu); tratado como final\n", status,
                    (unsigned long)l.bootCount, (unsigned long)l.sequencia);
    }
    remover[indice] = true;
    finais++;
  }

  r.semResultado = r.enviadas - finais;
  fila.removerMarcadas(remover, r.enviadas);

  const long intervalo = doc["configuracao"]["intervalo_envio_s"] | 0L;
  r.intervaloEnvioS = intervalo > 0 ? (uint32_t)intervalo : 0;

  // Estado da lixeira calculado pelo Laravel (contrato §5.6.1). Campo ausente (ou null) = a API não afirmou
  // nada: nada muda. Presente mas que não seja um dos três textos (outro tipo, valor novo) = DESCONHECIDO.
  // O firmware nunca deduz "normal" de uma resposta sem estado.
  if (!doc["lixeira"]["estado"].isNull()) {
    r.estadoPresente = true;
    r.estadoNivel = EstadoOcupacao::interpretar(doc["lixeira"]["estado"] | (const char *)nullptr);
  }
  // Ocupação calculada pelo Laravel (contrato §5.6.1), a mesma do dashboard. A CHAVE ausente = a API não afirmou
  // nada (servidor antigo ou leitura do banco que falhou): nada muda. Chave presente com null, texto, decimal ou
  // fora de 0..100 = "sem valor agora": a tela mostra "--%", nunca 0 %.
  if (doc["lixeira"]["ocupacao_pct"].is<JsonVariantConst>()) {
    const JsonVariantConst v = doc["lixeira"]["ocupacao_pct"];
    r.ocupacaoPresente = true;
    r.ocupacaoPct = OcupacaoRegras::interpretar(v.is<long>(), v | 0L);
  }
}

}  // namespace

namespace ClienteApi {

uint64_t uptimeMs() {
  return (uint64_t)(esp_timer_get_time() / 1000LL);
}

bool configurar(const char *urlBase, const char *token) {
  bool ok = true;

  String base(urlBase);
  base.trim();
  while (base.endsWith("/")) {
    base.remove(base.length() - 1);
  }
  if (!base.startsWith("http://")) {
    Serial.println("[CONFIG] ERRO: API_URL_BASE deve comecar com http:// (HTTPS ainda nao e suportado no MVP)");
    ok = false;
  }
  url = base + "/api/v1/telemetria";
  urlSaude = base + "/api/v1/health";
  urlRotaDispositivo = base + "/api/v1/dispositivo";
  if (RFID_COLETA_HABILITADA) {
    urlRotaEventos = base + "/api/v1/eventos";  // com a flag desligada o endereço nem existe no firmware
  }

  if (tokenTemFormatoValido(token)) {
    const size_t tamanhoId = (size_t)(strchr(token, '.') - token);
    memcpy(idDispositivo, token, tamanhoId);
    idDispositivo[tamanhoId] = '\0';
    autorizacao = String("Bearer ") + token;
  } else {
    Serial.println("[CONFIG] ERRO: DISPOSITIVO_TOKEN fora do formato <id>.<segredo de 43 caracteres>");
    ok = false;
  }
  return ok;
}

const char *idDoDispositivo() {
  return idDispositivo;
}

const char *urlTelemetria() {
  return url.c_str();
}

const char *urlHealth() {
  return urlSaude.c_str();
}

const char *urlDispositivo() {
  return urlRotaDispositivo.c_str();
}

const char *urlEventos() {
  return urlRotaEventos.c_str();
}

const char *explicarErroHttp(int codigo) {
  switch (codigo) {
    case HTTPC_ERROR_CONNECTION_REFUSED: return "conexao recusada (Laravel desligado, porta errada ou firewall do Windows)";
    case HTTPC_ERROR_SEND_HEADER_FAILED: return "falha ao enviar o cabecalho";
    case HTTPC_ERROR_SEND_PAYLOAD_FAILED: return "falha ao enviar o corpo";
    case HTTPC_ERROR_NOT_CONNECTED: return "nao conectado (IP errado, computador desligado ou rede diferente)";
    case HTTPC_ERROR_CONNECTION_LOST: return "conexao perdida no meio da resposta";
    case HTTPC_ERROR_NO_STREAM: return "sem fluxo de resposta";
    case HTTPC_ERROR_NO_HTTP_SERVER: return "o endereco nao respondeu como servidor HTTP";
    case HTTPC_ERROR_TOO_LESS_RAM: return "memoria insuficiente";
    case HTTPC_ERROR_ENCODING: return "codificacao de resposta nao suportada";
    case HTTPC_ERROR_STREAM_WRITE: return "erro ao escrever o fluxo";
    case HTTPC_ERROR_READ_TIMEOUT: return "timeout: o servidor nao respondeu a tempo";
    default: return "erro de comunicacao desconhecido";
  }
}

// Somente GET, sem Authorization e sem corpo: nao altera nada no Laravel nem no banco.
ResultadoHealth diagnosticarHealth() {
  ResultadoHealth r = {};
  r.httpStatus = -1;
  const uint32_t inicio = millis();

  WiFiClient conexao;
  HTTPClient http;
  http.setReuse(false);
  http.setConnectTimeout(TIMEOUT_CONEXAO_MS);
  http.setTimeout(TIMEOUT_CONEXAO_MS);

  if (!http.begin(conexao, urlSaude)) {
    r.duracaoMs = millis() - inicio;
    return r;  // URL invalida: httpStatus -1
  }
  http.addHeader("Accept", "application/json");

  r.httpStatus = http.GET();
  if (r.httpStatus > 0) {
    const String resposta = http.getString();
    strlcpy(r.corpo, resposta.c_str(), sizeof(r.corpo));
  }
  http.end();
  r.duracaoMs = millis() - inicio;
  return r;
}

// GET autenticado. Reaproveita `autorizacao` (montada em configurar, a mesma da telemetria).
// Sem corpo, sem POST. O servidor atualiza ultimo_contato_em (contrato-telemetria §1.1).
ResultadoDispositivo diagnosticarDispositivo() {
  ResultadoDispositivo r = {};
  r.httpStatus = -1;

  // Barreira: este GET é exclusivo do modo diagnóstico e exige token em formato válido.
  if (!MODO_DIAGNOSTICO_HTTP || autorizacao.length() == 0) {
    return r;
  }
  const uint32_t inicio = millis();

  WiFiClient conexao;
  HTTPClient http;
  http.setReuse(false);
  http.setConnectTimeout(TIMEOUT_CONEXAO_MS);
  http.setTimeout(TIMEOUT_CONEXAO_MS);

  if (!http.begin(conexao, urlRotaDispositivo)) {
    r.duracaoMs = millis() - inicio;
    return r;
  }
  http.addHeader("Accept", "application/json");
  http.addHeader("Authorization", autorizacao);
  const char *cabecalhos[] = {"Retry-After"};
  http.collectHeaders(cabecalhos, 1);

  r.httpStatus = http.GET();
  if (r.httpStatus > 0) {
    r.retryAfterS = (uint32_t)http.header("Retry-After").toInt();
    const String resposta = http.getString();

    // Só os campos que o diagnóstico mostra; o resto da resposta é descartado.
    JsonDocument filtro;
    filtro["dispositivo"]["id"] = true;
    filtro["dispositivo"]["codigo"] = true;
    filtro["dispositivo"]["tipo"] = true;
    filtro["instalacao"]["id"] = true;
    filtro["instalacao"]["lixeira"]["codigo"] = true;
    filtro["erro"]["codigo"] = true;

    JsonDocument doc;
    const DeserializationError erroJson = deserializeJson(doc, resposta, DeserializationOption::Filter(filtro));
    if (!erroJson) {
      copiarCodigoErro(doc, r.codigoErro, sizeof(r.codigoErro));
      if (r.httpStatus == 200) {
        const char *codigo = doc["dispositivo"]["codigo"] | "";
        const char *tipo = doc["dispositivo"]["tipo"] | "";
        const char *lixeira = doc["instalacao"]["lixeira"]["codigo"] | "";
        strlcpy(r.dispositivoCodigo, codigo, sizeof(r.dispositivoCodigo));
        strlcpy(r.dispositivoTipo, tipo, sizeof(r.dispositivoTipo));
        strlcpy(r.lixeiraCodigo, lixeira, sizeof(r.lixeiraCodigo));
        snprintf(r.dispositivoId, sizeof(r.dispositivoId), "%lld", (long long)(doc["dispositivo"]["id"] | 0LL));
        snprintf(r.instalacaoId, sizeof(r.instalacaoId), "%lld", (long long)(doc["instalacao"]["id"] | 0LL));
        r.corpoLegivel = codigo[0] != '\0' && lixeira[0] != '\0';
      }
    }
  }
  http.end();
  r.duracaoMs = millis() - inicio;
  return r;
}

ResultadoEnvio enviarTelemetria(FilaLeituras &fila, uint16_t maxItens) {
  ResultadoEnvio r = {};
  r.classe = ClasseResposta::Temporaria;

  // Barreira de seguranca: no modo diagnostico NENHUM POST sai deste modulo, mesmo que
  // alguem chame esta funcao por engano. Nada e montado, enviado ou removido da fila.
  if (MODO_DIAGNOSTICO_HTTP) {
    strlcpy(r.codigoErro, "modo_diagnostico", sizeof(r.codigoErro));
    return r;
  }

  uint16_t n = fila.tamanho();
  if (n > maxItens) n = maxItens;
  if (n > TAMANHO_MAXIMO_LOTE) n = TAMANHO_MAXIMO_LOTE;
  if (n == 0) {
    r.classe = ClasseResposta::Processada;
    return r;
  }

  String corpo;
  montarCorpo(fila, n, corpo);
  // Garantia local do limite de 16384 bytes (contrato §4.3): reduz o lote até caber.
  while (corpo.length() > TAMANHO_MAXIMO_CORPO && n > 1) {
    n /= 2;
    montarCorpo(fila, n, corpo);
  }
  r.enviadas = n;
  r.tamanhoCorpo = corpo.length();

  WiFiClient conexao;
  HTTPClient http;
  http.setReuse(false);
  http.setConnectTimeout(TIMEOUT_CONEXAO_MS);
  http.setTimeout(TIMEOUT_HTTP_MS);

  if (!http.begin(conexao, url)) {
    r.httpStatus = -1;
    strlcpy(r.codigoErro, "url_invalida", sizeof(r.codigoErro));
    return r;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Accept", "application/json");
  http.addHeader("Authorization", autorizacao);
  const char *cabecalhos[] = {"Retry-After"};
  http.collectHeaders(cabecalhos, 1);

  r.httpStatus = http.POST((uint8_t *)corpo.c_str(), corpo.length());
  r.classe = classificar(r.httpStatus);

  if (r.httpStatus < 0) {
    strlcpy(r.codigoErro, HTTPClient::errorToString(r.httpStatus).c_str(), sizeof(r.codigoErro));
    http.end();
    return r;
  }

  r.retryAfterS = (uint32_t)http.header("Retry-After").toInt();
  const String resposta = http.getString();
  http.end();

  // Lê só o necessário (filtro): resultados, configuracao, lixeira.estado, lixeira.ocupacao_pct e erro.codigo.
  JsonDocument filtro;
  filtro["resultados"][0]["indice"] = true;
  filtro["resultados"][0]["boot_count"] = true;
  filtro["resultados"][0]["sequencia"] = true;
  filtro["resultados"][0]["status"] = true;
  filtro["resultados"][0]["erro"]["codigo"] = true;
  filtro["resultados"][0]["erro"]["detalhes"] = true;
  filtro["configuracao"]["intervalo_envio_s"] = true;
  filtro["lixeira"]["estado"] = true;
  filtro["lixeira"]["ocupacao_pct"] = true;
  filtro["erro"]["codigo"] = true;

  JsonDocument doc;
  const DeserializationError erroJson = deserializeJson(doc, resposta, DeserializationOption::Filter(filtro));

  if (r.classe != ClasseResposta::Processada) {
    if (!erroJson) {
      copiarCodigoErro(doc, r.codigoErro, sizeof(r.codigoErro));
    }
    return r;
  }

  if (erroJson || !doc["resultados"].is<JsonArray>()) {
    // 200 sem corpo legível: não dá para saber o que foi gravado. Reenviar o mesmo lote é
    // seguro (contrato §8), então é tratado como temporário.
    Serial.printf("[ENVIO] AVISO: resposta 200 ilegivel (%s); o lote sera reenviado\n",
                  erroJson ? erroJson.c_str() : "sem resultados");
    r.classe = ClasseResposta::Temporaria;
    strlcpy(r.codigoErro, "resposta_ilegivel", sizeof(r.codigoErro));
    return r;
  }

  processarResultados(doc, fila, r);
  return r;
}

ResultadoEvento enviarEventoRfid(const char *uid, uint64_t uptimeLeituraMs) {
  ResultadoEvento r = {};
  r.httpStatus = -1;

  // Barreira: sem a flag, ou no modo diagnóstico, NENHUM POST de evento sai daqui, mesmo que alguém chame esta função
  // por engano. A condição é constante em tempo de compilação: com a flag desligada, o resto da função (o corpo
  // "rfid_lido", a requisição) nem entra no binário.
  if (!RFID_COLETA_HABILITADA || MODO_DIAGNOSTICO_HTTP || autorizacao.length() == 0 || uid == nullptr || uid[0] == '\0') {
    strlcpy(r.codigoErro, "envio_rfid_desligado", sizeof(r.codigoErro));
    return r;
  }
  const uint32_t inicio = millis();

  // Corpo exato do contrato §6.1: tipo, modo B (uptime_ms <= uptime_envio_ms, ambos lidos no mesmo relógio) e
  // payload.uid. Nada de lixeira, usuário, organização, firmware, ocupação ou horário de coleta.
  String corpo;
  {
    JsonDocument doc;
    doc["tipo"] = "rfid_lido";
    doc["uptime_ms"] = uptimeLeituraMs;
    doc["uptime_envio_ms"] = uptimeMs();
    doc["payload"]["uid"] = uid;
    serializeJson(doc, corpo);
  }

  WiFiClient conexao;
  HTTPClient http;
  http.setReuse(false);
  http.setConnectTimeout(TIMEOUT_CONEXAO_EVENTO_MS);
  http.setTimeout(TIMEOUT_HTTP_EVENTO_MS);

  if (!http.begin(conexao, urlRotaEventos)) {
    strlcpy(r.codigoErro, "url_invalida", sizeof(r.codigoErro));
    r.duracaoMs = millis() - inicio;
    return r;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Accept", "application/json");
  http.addHeader("Authorization", autorizacao);
  const char *cabecalhos[] = {"Retry-After"};
  http.collectHeaders(cabecalhos, 1);

  r.httpStatus = http.POST((uint8_t *)corpo.c_str(), corpo.length());

  if (r.httpStatus <= 0) {
    // Sem resposta (timeout, conexão perdida): o servidor PODE ter gravado o evento. Quem chama não reenvia.
    strlcpy(r.codigoErro, HTTPClient::errorToString(r.httpStatus).c_str(), sizeof(r.codigoErro));
    http.end();
    r.duracaoMs = millis() - inicio;
    return r;
  }

  r.retryAfterS = (uint32_t)http.header("Retry-After").toInt();
  const String resposta = http.getString();
  http.end();
  r.duracaoMs = millis() - inicio;

  // Só o necessário: evento.tipo (confere que a resposta é de um evento rfid_lido), coleta.resultado e .motivo, e erro.codigo.
  JsonDocument filtro;
  filtro["evento"]["tipo"] = true;
  filtro["coleta"]["resultado"] = true;
  filtro["coleta"]["motivo"] = true;
  filtro["erro"]["codigo"] = true;

  JsonDocument doc;
  const DeserializationError erroJson = deserializeJson(doc, resposta, DeserializationOption::Filter(filtro));
  if (erroJson) {
    // Corpo ilegível: resultado e motivo ficam vazios, e o status sozinho NUNCA conta como coleta registrada.
    strlcpy(r.codigoErro, "resposta_ilegivel", sizeof(r.codigoErro));
    return r;
  }

  copiarCodigoErro(doc, r.codigoErro, sizeof(r.codigoErro));
  r.eventoGravado = r.httpStatus == 201 && strcmp(doc["evento"]["tipo"] | "", "rfid_lido") == 0;
  // Só se a resposta for de um evento gravado: um "coleta" solto numa resposta de outro formato não vale.
  if (r.eventoGravado) {
    strlcpy(r.coletaResultado, doc["coleta"]["resultado"] | "", sizeof(r.coletaResultado));
    strlcpy(r.coletaMotivo, doc["coleta"]["motivo"] | "", sizeof(r.coletaMotivo));
  }
  return r;
}

const char *nomeDaClasse(ClasseResposta classe) {
  switch (classe) {
    case ClasseResposta::Processada: return "processada";
    case ClasseResposta::NaoAutorizado: return "nao_autorizado";
    case ClasseResposta::SemInstalacao: return "sem_instalacao";
    case ClasseResposta::LimiteExcedido: return "limite_excedido";
    case ClasseResposta::CorpoGrande: return "corpo_grande";
    case ClasseResposta::CorpoInvalido: return "corpo_invalido";
    case ClasseResposta::ErroConfiguracao: return "erro_configuracao";
    case ClasseResposta::Temporaria: return "temporaria";
  }
  return "?";
}

}  // namespace ClienteApi
