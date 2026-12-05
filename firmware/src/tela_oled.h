// Tela OLED I2C (SSD1306 128x64), OPCIONAL.
//
// Só MOSTRA valores que o firmware já tem (distância, temperatura, Wi-Fi, situação do envio).
// Não mede nada, não decide nada e não calcula ocupação: isso continua sendo do Laravel.
// Sem a tela (ausente, solta ou sem resposta) o resto do firmware não muda de comportamento.
#pragma once

#include <Arduino.h>

// O que o loop() entrega à tela. Tudo vem de variáveis que já existem no main.cpp.
struct DadosTela {
  bool distanciaValida;       // a última medição do HC-SR04 foi válida?
  uint16_t distanciaMm;       // só vale se distanciaValida
  bool temperaturaValida;     // o DS18B20 tem leitura válida e recente?
  int16_t temperaturaDecimos; // décimos de °C; só vale se temperaturaValida
  bool wifiConectado;
  const char *envio;          // situação do último envio, texto curto (até 14 caracteres)
};

namespace TelaOled {

// Inicia o I2C e procura a tela (0x3C, depois 0x3D). Não trava: sem resposta, desliga a tela
// e o firmware segue. Mostra uma abertura ("RenVia / versão") se a tela existir.
void iniciar();

// Chamada a cada volta do loop(). Só trabalha uma vez por INTERVALO_OLED_MS, e só redesenha se
// o conteúdo mudou. Tela perdida: sonda de novo a cada INTERVALO_REDETECCAO_OLED_MS.
void atualizar(const DadosTela &dados);

// "ok" (tela respondendo) ou "ausente" (sem tela, solta ou ainda não iniciada). Para o [STATUS].
const char *situacao();

}  // namespace TelaOled
