#include <Arduino.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include "secrets.h"

const int TRIG_PIN = 18;
const int ECHO_PIN = 19;

// Gerenciador das redes Wi-Fi
WiFiMulti wifiMulti;

void conectarWiFi()
{
  Serial.println();
  Serial.println("Conectando ao Wi-Fi...");

  // Tenta conectar em alguma das redes cadastradas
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

  // Redes conhecidas
  wifiMulti.addAP(WIFI_TRABALHO_SSID, WIFI_TRABALHO_SENHA);
  //wifiMulti.addAP(WIFI_CASA_SSID, WIFI_CASA_SENHA);

  conectarWiFi();

  Serial.println("RenVia - HC-SR04 iniciado");
}

void loop()
{
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);

  digitalWrite(TRIG_PIN, LOW);

  unsigned long duracao = pulseIn(ECHO_PIN, HIGH, 30000);

  if (duracao == 0)
  {
    Serial.println("Sem leitura / timeout");
  }
  else
  {
    float distanciaCm = duracao * 0.0343f / 2.0f;

    Serial.print("Distancia: ");
    Serial.print(distanciaCm);
    Serial.println(" cm");
  }

  delay(1000);
}