#include "tela_oled.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Wire.h>

#include "config.h"
#include "ocupacao_regras.h"
#include "temperatura_regras.h"

namespace {

// O construtor não toca no hardware nem aloca o buffer (isso só acontece em begin()): sem tela,
// nenhum byte de RAM extra é usado além do objeto.
Adafruit_SSD1306 display(LARGURA_OLED, ALTURA_OLED, &Wire, -1);

// ---------------------------------------------------------------- geometria (em pixels)
// Fonte padrão da Adafruit GFX: glifo 5x7 numa CÉLULA de 6x8 px (tamanho 1); no tamanho 2 a célula
// é 12x16. Os descendentes (g, p, q, y, j) usam a 8ª linha da célula, então a célula INTEIRA tem
// de caber na tela e não pode encostar na célula de baixo. Os static_assert abaixo travam isso:
// se alguém mover uma linha e criar sobreposição ou corte, o firmware não compila.
namespace Layout {
constexpr int16_t CELULA_LARGURA_1 = 6;
constexpr int16_t CELULA_ALTURA_1 = 8;
constexpr int16_t CELULA_ALTURA_2 = 16;
constexpr int16_t COLUNAS = LARGURA_OLED / CELULA_LARGURA_1;  // 21 caracteres por linha (tamanho 1)

// Linhas, de cima para baixo (y do topo da célula). Sem linhas decorativas.
constexpr int16_t CABECALHO_Y = 0;     // tamanho 1: REN-001 ........ v0.2.0
constexpr int16_t OCUPACAO_Y = 11;    // tamanho 2: valor grande; o rótulo vai à esquerda
constexpr int16_t TEMPERATURA_Y = 27;  // tamanho 2
constexpr int16_t WIFI_Y = 44;         // tamanho 1
constexpr int16_t ENVIO_Y = 54;        // tamanho 1 (última linha da célula = 61, folga de 2 px)
constexpr int16_t ROTULO_DESLOCAMENTO_Y = 3;  // rótulo (tamanho 1) centrado na linha de tamanho 2

constexpr int16_t ROTULO_LARGURA = 5 * CELULA_LARGURA_1;  // "Ocup." / "Temp."
constexpr int16_t VALOR_X_MINIMO = 36;                    // o valor nunca começa antes disto
constexpr int16_t VALOR_MAXIMO_CARACTERES = 7;            // "-55.0°C", "125.0°C" (a ocupação "100%" tem 4)
constexpr int16_t VALOR_LARGURA_MAXIMA = VALOR_MAXIMO_CARACTERES * 2 * CELULA_LARGURA_1;

static_assert(COLUNAS >= 21, "a linha de texto precisa de 21 colunas");
static_assert(COLUNAS * CELULA_LARGURA_1 <= LARGURA_OLED, "linha de texto mais larga que a tela");
static_assert(CABECALHO_Y >= 0, "cabecalho acima da tela");
static_assert(CABECALHO_Y + CELULA_ALTURA_1 <= OCUPACAO_Y, "cabecalho encosta na ocupacao");
static_assert(OCUPACAO_Y + CELULA_ALTURA_2 <= TEMPERATURA_Y, "ocupacao encosta na temperatura");
static_assert(TEMPERATURA_Y + CELULA_ALTURA_2 <= WIFI_Y, "temperatura encosta no Wi-Fi");
static_assert(WIFI_Y + CELULA_ALTURA_1 < ENVIO_Y, "Wi-Fi encosta no envio (precisa de folga)");
static_assert(ENVIO_Y + CELULA_ALTURA_1 <= ALTURA_OLED, "envio ultrapassa a borda de baixo");
static_assert(ROTULO_DESLOCAMENTO_Y + CELULA_ALTURA_1 <= CELULA_ALTURA_2, "rotulo sai da linha do valor");
static_assert(ROTULO_LARGURA <= VALOR_X_MINIMO, "rotulo invade a area do valor");
static_assert(VALOR_X_MINIMO + VALOR_LARGURA_MAXIMA <= LARGURA_OLED, "valor mais largo que a tela");
static_assert(OcupacaoRegras::caracteresDoTexto(100) * 2 * CELULA_LARGURA_1 <= LARGURA_OLED - ROTULO_LARGURA, "ocupacao 100% invade o rotulo");
static_assert(OcupacaoRegras::caracteresDoTexto(100) <= VALOR_MAXIMO_CARACTERES, "ocupacao mais larga que o valor maximo");
}  // namespace Layout

enum class Estado : uint8_t {
  NaoIniciada,
  Ativa,   // respondeu ao ACK no último quadro
  Ausente  // não encontrada ou perdida; tenta de novo de tempos em tempos
};

Estado estado = Estado::NaoIniciada;
uint8_t endereco = ENDERECO_OLED_PRINCIPAL;
uint8_t falhasSeguidas = 0;
uint32_t ultimaSondagemMs = 0;
uint32_t ultimoQuadroMs = 0;
uint32_t ultimoDesenhoMs = 0;
bool jaDesenhou = false;
bool emAbertura = false;  // true: a abertura continua na tela, o painel ainda não pode sobrescrevê-la
uint32_t inicioAberturaMs = 0;

// Os textos de um quadro. Comparar com o quadro anterior evita redesenhar (e ocupar o
// barramento) quando nada mudou.
struct Quadro {
  char ocupacao[10];
  char temperatura[10];
  char wifi[Layout::COLUNAS + 1];  // cabe numa linha: o que passar de 21 caracteres é cortado no texto
  char envio[Layout::COLUNAS + 1];
};
Quadro quadroAnterior;

// Aviso temporário (mostrarAviso): substitui as linhas de Wi-Fi e envio até avisoFimMs.
bool avisoAtivo = false;
uint32_t avisoFimMs = 0;
char avisoLinha1[Layout::COLUNAS + 1] = "";
char avisoLinha2[Layout::COLUNAS + 1] = "";

// Presente = alguém responde (ACK) no endereço. Não bloqueia: sem dispositivo é um NACK rápido,
// e com o barramento travado o limite é o TIMEOUT_I2C_MS.
bool sondar(uint8_t enderecoI2c) {
  Wire.beginTransmission(enderecoI2c);
  return Wire.endTransmission() == 0;
}

// Abertura: moldura de 1 px nas QUATRO bordas (0,0)-(127,63). Serve de diagnóstico no hardware:
// as quatro bordas visíveis = área 128x64 inteira e alinhada; sem a borda de baixo = painel menor
// (por exemplo 128x32); borda direita faltando ou ruído na lateral = suspeita de SH1106.
void desenharAbertura() {
  display.clearDisplay();
  display.setTextWrap(false);
  display.setTextColor(SSD1306_WHITE);
  display.drawRect(0, 0, LARGURA_OLED, ALTURA_OLED, SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(8, 8);
  display.print("RenVia");
  display.setTextSize(1);
  display.setCursor(8, 32);
  display.print("firmware ");
  display.print(FIRMWARE_VERSAO);
  display.setCursor(8, 44);
  display.print("iniciando...");
  display.display();
}

// Procura a tela e, se achar, inicializa o controlador. true = pronta para desenhar.
bool tentarAtivar() {
  uint8_t achado = 0;
  if (sondar(ENDERECO_OLED_PRINCIPAL)) {
    achado = ENDERECO_OLED_PRINCIPAL;
  } else if (sondar(ENDERECO_OLED_ALTERNATIVO)) {
    achado = ENDERECO_OLED_ALTERNATIVO;
  }
  if (achado == 0) return false;

  // periphBegin = false: o Wire já foi iniciado em iniciar() nos pinos certos. Sem reset por
  // pino (-1). begin() só falha aqui por falta de memória para o buffer de 1 KB.
  if (!display.begin(SSD1306_SWITCHCAPVCC, achado, true, false)) {
    Serial.println("[OLED] tela respondeu, mas o buffer de video nao foi alocado (RAM); tela desligada");
    return false;
  }
  endereco = achado;
  display.cp437(true);  // fonte padrão com o grau (código 0xF8)
  estado = Estado::Ativa;
  falhasSeguidas = 0;
  jaDesenhou = false;
  ultimoQuadroMs = millis();
  Serial.printf("[OLED] tela encontrada em 0x%02X (SSD1306 %ux%u)\n", achado, LARGURA_OLED, ALTURA_OLED);
  if (achado != ENDERECO_OLED_PRINCIPAL) {
    Serial.printf("[OLED] AVISO: o endereco esperado era 0x%02X; usando 0x%02X (conferir o PINOUT.md)\n",
                  ENDERECO_OLED_PRINCIPAL, achado);
  }
  return true;
}

// Alinha à direita, mas nunca começa antes de VALOR_X_MINIMO (não invade o rótulo).
void textoADireita(const char *texto, uint8_t tamanho, int16_t y) {
  const int16_t largura = (int16_t)(strlen(texto) * Layout::CELULA_LARGURA_1 * tamanho);
  int16_t x = LARGURA_OLED - largura;
  if (x < Layout::VALOR_X_MINIMO) x = Layout::VALOR_X_MINIMO;
  display.setTextSize(tamanho);
  display.setCursor(x, y);
  display.print(texto);
}

void montarQuadro(const DadosTela &d, Quadro *q) {
  memset(q, 0, sizeof(*q));
  if (d.ocupacaoValida && OcupacaoRegras::temValor(d.ocupacaoPct)) {
    snprintf(q->ocupacao, sizeof(q->ocupacao), "%d%%", (int)d.ocupacaoPct);
  } else {
    snprintf(q->ocupacao, sizeof(q->ocupacao), "--%%");
  }
  if (d.temperaturaValida) {
    char valor[8];  // pior caso de int16 em décimos: "-3276.8"
    TemperaturaRegras::formatarDecimos(d.temperaturaDecimos, valor, sizeof(valor));
    snprintf(q->temperatura, sizeof(q->temperatura), "%s%cC", valor, (char)0xF8);  // 0xF8 = grau (CP437)
  } else {
    snprintf(q->temperatura, sizeof(q->temperatura), "---");
  }
  if (avisoAtivo) {
    // O aviso ocupa as duas linhas de baixo; ocupação e temperatura continuam visíveis.
    snprintf(q->wifi, sizeof(q->wifi), "%s", avisoLinha1);
    snprintf(q->envio, sizeof(q->envio), "%s", avisoLinha2);
    return;
  }
  snprintf(q->wifi, sizeof(q->wifi), "WiFi: %s", d.wifiConectado ? "conectado" : "desconectado");
  snprintf(q->envio, sizeof(q->envio), "Envio: %s", d.envio != nullptr ? d.envio : "---");
}

void desenhar(const Quadro &q) {
  display.clearDisplay();
  display.setTextWrap(false);  // nada quebra de linha sozinho
  display.setTextColor(SSD1306_WHITE);

  // Cabeçalho: identificação da caixa e versão do firmware.
  display.setTextSize(1);
  display.setCursor(0, Layout::CABECALHO_Y);
  display.print(OLED_IDENTIFICACAO);
  char versao[12];
  snprintf(versao, sizeof(versao), "v%s", FIRMWARE_VERSAO);
  textoADireita(versao, 1, Layout::CABECALHO_Y);

  // Valores grandes (tamanho 2) com o rótulo pequeno à esquerda.
  display.setTextSize(1);
  display.setCursor(0, Layout::OCUPACAO_Y + Layout::ROTULO_DESLOCAMENTO_Y);
  display.print("Ocup.");
  textoADireita(q.ocupacao, 2, Layout::OCUPACAO_Y);

  display.setTextSize(1);
  display.setCursor(0, Layout::TEMPERATURA_Y + Layout::ROTULO_DESLOCAMENTO_Y);
  display.print("Temp.");
  textoADireita(q.temperatura, 2, Layout::TEMPERATURA_Y);

  // Situação: duas linhas de tamanho 1, com folga entre elas e da borda de baixo.
  display.setTextSize(1);
  display.setCursor(0, Layout::WIFI_Y);
  display.print(q.wifi);
  display.setCursor(0, Layout::ENVIO_Y);
  display.print(q.envio);

  display.display();  // envia o quadro (~30 ms de I2C)
}

}  // namespace

namespace TelaOled {

void iniciar() {
  Wire.begin(PINO_OLED_SDA, PINO_OLED_SCL);
  Wire.setTimeOut(TIMEOUT_I2C_MS);
  ultimaSondagemMs = millis();

  if (tentarAtivar()) {
    desenharAbertura();
    emAbertura = true;
    inicioAberturaMs = millis();
  } else {
    estado = Estado::Ausente;
    Serial.printf("[OLED] nenhuma tela em 0x%02X nem 0x%02X (SDA GPIO%u, SCL GPIO%u): seguindo SEM tela; "
                  "nova sondagem a cada %lu s\n",
                  ENDERECO_OLED_PRINCIPAL, ENDERECO_OLED_ALTERNATIVO, PINO_OLED_SDA, PINO_OLED_SCL,
                  (unsigned long)(INTERVALO_REDETECCAO_OLED_MS / 1000));
  }
}

void atualizar(const DadosTela &dados) {
  if (estado == Estado::NaoIniciada) return;
  const uint32_t agora = millis();

  if (estado == Estado::Ausente) {
    if (agora - ultimaSondagemMs < INTERVALO_REDETECCAO_OLED_MS) return;
    ultimaSondagemMs = agora;
    if (tentarAtivar()) {
      Serial.println("[OLED] tela de volta");
    }
    return;  // o primeiro quadro sai na próxima volta, depois do intervalo normal
  }

  // A abertura (com a moldura de diagnóstico) fica ABERTURA_OLED_MS na tela antes do painel.
  if (emAbertura) {
    if (agora - inicioAberturaMs < ABERTURA_OLED_MS) return;
    emAbertura = false;
    ultimoQuadroMs = agora - INTERVALO_OLED_MS;  // o primeiro painel sai já nesta volta
  }

  // O aviso temporário acaba sozinho; o quadro seguinte já volta ao painel normal (o texto muda, então redesenha).
  if (avisoAtivo && (int32_t)(agora - avisoFimMs) >= 0) {
    avisoAtivo = false;
  }

  if (agora - ultimoQuadroMs < INTERVALO_OLED_MS) return;
  ultimoQuadroMs = agora;

  // Antes de gastar ~30 ms com um quadro, confere se a tela ainda responde. Sem ACK: conta a
  // falha e, depois de algumas seguidas, dá a tela por perdida (para de tentar desenhar).
  if (!sondar(endereco)) {
    falhasSeguidas++;
    if (falhasSeguidas >= FALHAS_OLED_PARA_PERDER) {
      estado = Estado::Ausente;
      ultimaSondagemMs = agora;
      Serial.printf("[OLED] tela sem resposta ha %u quadros: desligada; o firmware segue sem tela\n", falhasSeguidas);
    }
    return;
  }
  falhasSeguidas = 0;

  Quadro quadro;
  montarQuadro(dados, &quadro);
  const bool mudou = !jaDesenhou || memcmp(&quadro, &quadroAnterior, sizeof(Quadro)) != 0;
  if (!mudou && agora - ultimoDesenhoMs < REDESENHO_FORCADO_OLED_MS) return;

  desenhar(quadro);
  quadroAnterior = quadro;
  ultimoDesenhoMs = agora;
  jaDesenhou = true;
}

void mostrarAviso(const char *linha1, const char *linha2, uint32_t duracaoMs) {
  snprintf(avisoLinha1, sizeof(avisoLinha1), "%s", linha1 != nullptr ? linha1 : "");
  snprintf(avisoLinha2, sizeof(avisoLinha2), "%s", linha2 != nullptr ? linha2 : "");
  avisoFimMs = millis() + duracaoMs;
  avisoAtivo = true;

  // Sem tela, ou ainda na abertura (o painel não pode sobrescrevê-la): o aviso fica guardado e aparece quando a tela
  // desenhar. Com a tela ativa, desenha agora; sem ACK, desiste (a tela será dada por perdida pelo caminho normal).
  if (estado != Estado::Ativa || emAbertura || !sondar(endereco)) return;

  Quadro quadro;
  if (jaDesenhou) {
    quadro = quadroAnterior;  // mantém ocupação e temperatura do último painel
  } else {
    memset(&quadro, 0, sizeof(quadro));
    snprintf(quadro.ocupacao, sizeof(quadro.ocupacao), "--%%");
    snprintf(quadro.temperatura, sizeof(quadro.temperatura), "---");
  }
  snprintf(quadro.wifi, sizeof(quadro.wifi), "%s", avisoLinha1);
  snprintf(quadro.envio, sizeof(quadro.envio), "%s", avisoLinha2);
  desenhar(quadro);
  quadroAnterior = quadro;
  const uint32_t agora = millis();
  ultimoDesenhoMs = agora;
  ultimoQuadroMs = agora;
  jaDesenhou = true;
}

const char *situacao() {
  return estado == Estado::Ativa ? "ok" : "ausente";
}

}  // namespace TelaOled
