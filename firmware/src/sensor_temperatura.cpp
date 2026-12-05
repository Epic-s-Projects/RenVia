#include "sensor_temperatura.h"

#include <Arduino.h>
#include <DallasTemperature.h>
#include <OneWire.h>
#include <string.h>

#include "config.h"
#include "temperatura_regras.h"

namespace {

using TemperaturaRegras::Veredito;

// Código de família do DS18B20 na ROM de 64 bits (o primeiro byte do endereço).
constexpr uint8_t FAMILIA_DS18B20 = 0x28;

OneWire barramento(PINO_DS18B20);
DallasTemperature sensores(&barramento);
DeviceAddress endereco;  // ROM de 8 bytes do sensor encontrado (não é segredo)

// Ausente     : nenhum DS18B20 encontrado; procura de novo a cada INTERVALO_REDETECCAO.
// Aguardando  : sensor ok, esperando o próximo INTERVALO_TEMPERATURA_MS para converter.
// Convertendo : conversão disparada; só lemos depois que o tempo do datasheet passou.
enum class Estado : uint8_t { Ausente, Aguardando, Convertendo };

Estado estado = Estado::Ausente;
uint32_t ultimaDeteccaoMs = 0;
uint32_t inicioConversaoMs = 0;
uint32_t tempoConversaoMs = 0;  // calculado a partir da resolução, em detectar()

bool temAmostra = false;  // existe uma leitura válida guardada
int16_t amostraDecimos = 0;
uint32_t amostraMs = 0;  // millis() no instante da leitura

uint8_t falhasSeguidas = 0;
uint32_t tentativasDeteccao = 0;
uint32_t totalValidas = 0;
uint32_t totalDescartadas = 0;
Veredito ultimoVeredito = Veredito::Valida;
float ultimoValorBruto = 0.0f;
bool ultimoValorBrutoExiste = false;

const char *nomeEstado(Estado e) {
  switch (e) {
    case Estado::Ausente: return "AUSENTE";
    case Estado::Aguardando: return "ok (aguardando proxima conversao)";
    case Estado::Convertendo: return "ok (convertendo)";
  }
  return "?";
}

const char *explicarVeredito(Veredito v) {
  switch (v) {
    case Veredito::Valida: return "valida";
    case Veredito::NaoNumero: return "nao numerica (NaN)";
    case Veredito::Desconectado: return "-127 C: sensor nao respondeu ou CRC invalido (conferir fio DATA e pull-up de 4,7k)";
    case Veredito::ResetDeLigacao: return "85,0 C: valor de fabrica do sensor, nao e temperatura (descartada)";
    case Veredito::ForaDaFaixa: return "fora de -55..125 C (127,9 C costuma indicar alimentacao insuficiente)";
  }
  return "?";
}

// "28FF1A2B3C4D5E6F": só para a pessoa conferir qual sensor foi achado. A ROM não é segredo.
void textoDoEndereco(char *destino, size_t tamanho) {
  snprintf(destino, tamanho, "%02X%02X%02X%02X%02X%02X%02X%02X", endereco[0], endereco[1], endereco[2],
           endereco[3], endereco[4], endereco[5], endereco[6], endereco[7]);
}

// Procura um DS18B20 no barramento e o deixa configurado. NÃO usa DallasTemperature::begin():
// ele espera 3 x 50 ms quando não há sensor, e esta função também roda no loop() (nova procura
// de um sensor ausente). Aqui, sem sensor, o custo é só o pulso de presença (~1 ms).
// O sensor é alimentado pelo 3V3 (não parasita), então o modo de alimentação não precisa ser lido.
bool detectar() {
  barramento.reset_search();
  uint8_t candidato[8];
  while (barramento.search(candidato)) {
    if (OneWire::crc8(candidato, 7) != candidato[7]) continue;  // ROM corrompida no fio
    if (candidato[0] != FAMILIA_DS18B20) continue;              // outro tipo de dispositivo 1-Wire
    memcpy(endereco, candidato, sizeof(endereco));
    // Escreve só no scratchpad (RAM do sensor), nunca na EEPROM dele (setAutoSaveScratchPad(false)
    // em iniciar()): sem desgaste, e a resolução é reaplicada a cada detecção.
    if (!sensores.setResolution(endereco, RESOLUCAO_DS18B20_BITS)) return false;
    tempoConversaoMs = DallasTemperature::millisToWaitForConversion(RESOLUCAO_DS18B20_BITS) +
                       MARGEM_CONVERSAO_DS18B20_MS;
    return true;
  }
  return false;
}

void iniciarConversao(uint32_t agora) {
  // Pula a ROM (um sensor só no barramento) e manda converter. Com setWaitForConversion(false)
  // a chamada volta na hora; o sensor trabalha sozinho pelos próximos 750 ms.
  sensores.requestTemperatures();
  inicioConversaoMs = agora;
  estado = Estado::Convertendo;
}

void procurarSensor(uint32_t agora) {
  ultimaDeteccaoMs = agora;
  tentativasDeteccao++;
  if (detectar()) {
    char texto[17];
    textoDoEndereco(texto, sizeof(texto));
    Serial.printf("[TEMP] DS18B20 detectado no GPIO%u (ROM %s, %u bits)\n", PINO_DS18B20, texto,
                  RESOLUCAO_DS18B20_BITS);
    falhasSeguidas = 0;
    iniciarConversao(agora);
    return;
  }
  estado = Estado::Ausente;
  // Sem repetir a mensagem a cada tentativa: a 1a e depois uma a cada 10 (5 min).
  if (tentativasDeteccao == 1 || tentativasDeteccao % 10 == 0) {
    Serial.printf("[TEMP] DS18B20 NAO detectado no GPIO%u (tentativa %lu): conferir DATA no GPIO16, 3V3, GND e o "
                  "pull-up de 4,7k entre DATA e 3V3. Leituras seguem SEM temperatura; nova busca em %lu s.\n",
                  PINO_DS18B20, (unsigned long)tentativasDeteccao,
                  (unsigned long)(INTERVALO_REDETECCAO_TEMPERATURA_MS / 1000));
  }
}

void concluirConversao(uint32_t agora) {
  // getTempC confere o CRC do scratchpad; falha de CRC ou sensor mudo voltam como −127.
  const float c = sensores.getTempC(endereco);
  const Veredito v = TemperaturaRegras::classificar(c);
  ultimoVeredito = v;
  ultimoValorBruto = c;
  ultimoValorBrutoExiste = true;

  if (v == Veredito::Valida) {
    const bool primeira = !temAmostra && totalValidas == 0;
    amostraDecimos = (int16_t)TemperaturaRegras::paraDecimos(c);
    amostraMs = agora;
    temAmostra = true;
    falhasSeguidas = 0;
    totalValidas++;
    if (primeira) {
      char texto[12];
      TemperaturaRegras::formatarDecimos(amostraDecimos, texto, sizeof(texto));
      Serial.printf("[TEMP] primeira leitura valida: %s C\n", texto);
    }
    estado = Estado::Aguardando;
    return;
  }

  // Leitura inválida: NUNCA vira temperatura_c. A última válida (se houver) continua guardada
  // só até a idade máxima; depois disso a leitura sai sem temperatura.
  totalDescartadas++;
  falhasSeguidas++;
  Serial.printf("[TEMP] leitura DESCARTADA (%u de %u seguidas): %s\n", falhasSeguidas,
                FALHAS_TEMPERATURA_PARA_REDETECTAR, explicarVeredito(v));

  if (falhasSeguidas >= FALHAS_TEMPERATURA_PARA_REDETECTAR) {
    temAmostra = false;  // não deixa uma leitura antiga fingir que o sensor está vivo
    estado = Estado::Ausente;
    ultimaDeteccaoMs = agora;  // próxima busca daqui a INTERVALO_REDETECCAO
    Serial.printf("[TEMP] %u falhas seguidas: sensor dado como ausente; nova busca em %lu s\n", falhasSeguidas,
                  (unsigned long)(INTERVALO_REDETECCAO_TEMPERATURA_MS / 1000));
    return;
  }
  estado = Estado::Aguardando;
}

}  // namespace

namespace SensorTemperatura {

void iniciar() {
  sensores.setWaitForConversion(false);  // NUNCA bloquear esperando a conversão
  sensores.setAutoSaveScratchPad(false);  // não escrever na EEPROM do sensor
  procurarSensor(millis());
}

void atualizar() {
  const uint32_t agora = millis();
  switch (estado) {
    case Estado::Ausente:
      if ((uint32_t)(agora - ultimaDeteccaoMs) >= INTERVALO_REDETECCAO_TEMPERATURA_MS) procurarSensor(agora);
      break;
    case Estado::Aguardando:
      if ((uint32_t)(agora - inicioConversaoMs) >= INTERVALO_TEMPERATURA_MS) iniciarConversao(agora);
      break;
    case Estado::Convertendo:
      if ((uint32_t)(agora - inicioConversaoMs) >= tempoConversaoMs) concluirConversao(agora);
      break;
  }
}

AmostraTemperatura ultimaValida() {
  AmostraTemperatura r = {false, 0, 0};
  if (!temAmostra) return r;
  const uint32_t idade = (uint32_t)(millis() - amostraMs);
  if (idade > IDADE_MAXIMA_TEMPERATURA_MS) return r;  // velha demais para acompanhar a medição
  r.valida = true;
  r.decimos = amostraDecimos;
  r.idadeMs = idade;
  return r;
}

void imprimirDiagnostico() {
  Serial.printf("[TEMP] sensor DS18B20 (GPIO%u): %s\n", PINO_DS18B20, nomeEstado(estado));
  if (estado != Estado::Ausente) {
    char rom[17];
    textoDoEndereco(rom, sizeof(rom));
    Serial.printf("[TEMP] ROM %s | resolucao %u bits | nova conversao a cada %lu s\n", rom, RESOLUCAO_DS18B20_BITS,
                  (unsigned long)(INTERVALO_TEMPERATURA_MS / 1000));
  }
  const AmostraTemperatura a = ultimaValida();
  if (a.valida) {
    char texto[12];
    TemperaturaRegras::formatarDecimos(a.decimos, texto, sizeof(texto));
    Serial.printf("[TEMP] ultima leitura valida: %s C (ha %lu s) -> iria no JSON\n", texto,
                  (unsigned long)(a.idadeMs / 1000));
  } else {
    Serial.println("[TEMP] sem leitura valida recente -> a leitura sairia SEM temperatura_c");
  }
  if (ultimoValorBrutoExiste) {
    Serial.printf("[TEMP] ultima conversao bruta: %.2f C (%s)\n", ultimoValorBruto, explicarVeredito(ultimoVeredito));
  }
  Serial.printf("[TEMP] validas=%lu descartadas=%lu falhas seguidas=%u buscas=%lu\n", (unsigned long)totalValidas,
                (unsigned long)totalDescartadas, falhasSeguidas, (unsigned long)tentativasDeteccao);
}

}  // namespace SensorTemperatura
