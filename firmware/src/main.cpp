#include <Arduino.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "secrets.h"

// Sensor ultrassônico
const int TRIG_PIN = 18;
const int ECHO_PIN = 19;

// Display OLED
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

Adafruit_SSD1306 display(
    SCREEN_WIDTH,
    SCREEN_HEIGHT,
    &Wire,
    OLED_RESET);

WiFiMulti wifiMulti;

void conectarWiFi()
{
  Serial.println();
  Serial.println("Conectando ao Wi-Fi...");

  while (wifiMulti.run() != WL_CONNECTED)
  {
    Serial.print(".");
    delay(500);
  }

  Serial.println();
  Serial.println("Wi-Fi conectado!");

  Serial.print("IP do ESP32: ");
  Serial.println(WiFi.localIP());

  Serial.print("Sinal (RSSI): ");
  Serial.print(WiFi.RSSI());
  Serial.println(" dBm");
  Serial.println();
}

void setup()
{
  Serial.begin(115200);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);

  Serial.println("RenVia - Inicializando");

  // Inicializar comunicação I2C
  // SDA = GPIO 21 | SCL = GPIO 22
  Wire.begin(21, 22);

  // Inicializar OLED
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C))
  {
    Serial.println("OLED nao encontrado!");
  }
  else
  {
    Serial.println("OLED inicializado!");

    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);

    display.setCursor(0, 10);
    display.println("RenVia");

    display.setCursor(0, 30);
    display.println("Sistema iniciado!");

    display.display();
  }

  // Redes Wi-Fi
  // wifiMulti.addAP(WIFI_TRABALHO_SSID, WIFI_TRABALHO_SENHA);
  wifiMulti.addAP(WIFI_CASA_SSID, WIFI_CASA_SENHA);

  conectarWiFi();

  Serial.println("RenVia - HC-SR04 iniciado");
}

void loop()
{
  // Enviar pulso ao sensor ultrassônico
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);

  digitalWrite(TRIG_PIN, LOW);

  // Ler distância
  unsigned long duracao = pulseIn(ECHO_PIN, HIGH, 30000);

  // Limpar display para atualizar informações
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);

  // Título
  display.setCursor(0, 0);
  display.println("RenVia");

  display.drawLine(0, 12, 127, 12, SSD1306_WHITE);

  // Distância medida
  display.setCursor(0, 22);

  if (duracao == 0)
  {
    Serial.println("Sem leitura / timeout");
    display.println("Sensor: sem leitura");
  }
  else
  {
    float distanciaCm = duracao * 0.0343f / 2.0f;

    Serial.print("Distancia: ");
    Serial.print(distanciaCm);
    Serial.println(" cm");

    display.print("Distancia: ");
    display.print(distanciaCm, 1);
    display.println(" cm");
  }

  // Status da conexão Wi-Fi
  display.setCursor(0, 45);

  if (WiFi.status() == WL_CONNECTED)
  {
    display.println("Wi-Fi: Conectado");
  }
  else
  {
    display.println("Wi-Fi: Offline");
  }

  // Atualizar tela
  display.display();

  delay(1000);
}
