#pragma once

#include <stdint.h>

// DS18B20 (temperatura) no GPIO16, sensor em 3,3 V com pull-up de 4,7 kΩ (PINOUT.md).
//
// Diferente do HC-SR04, este módulo NÃO bloqueia: a conversão do sensor leva até 750 ms, e
// esperar isso dentro do ciclo atrasaria os LEDs, o Wi-Fi e o envio. Em vez disso o loop()
// chama SensorTemperatura::atualizar() a cada volta, e a máquina de estados interna dispara
// a conversão, deixa o sensor trabalhar sozinho e só lê o resultado quando ele já está pronto.
// O ciclo de medição apenas PERGUNTA pela última temperatura válida (ultimaValida()).
//
// A temperatura é sempre opcional: sensor ausente, leitura inválida ou leitura velha demais
// só fazem a leitura sair SEM temperatura_c. A distância nunca depende deste módulo.

struct AmostraTemperatura {
  bool valida;      // false: NÃO incluir temperatura_c no JSON
  int16_t decimos;  // décimos de °C (274 = 27,4 °C); só faz sentido com valida = true
  uint32_t idadeMs; // há quanto tempo o sensor foi lido; só com valida = true
};

namespace SensorTemperatura {

// Chamar uma vez no setup(). Procura o sensor (~15 ms com sensor, ~1 ms sem) e, se achar,
// já dispara a primeira conversão. Sem sensor NÃO é erro: o firmware segue só com distância.
void iniciar();

// Chamar a cada volta do loop(). Nunca espera: cada chamada leva microssegundos, exceto os
// poucos milissegundos de conversa no barramento quando uma etapa da máquina de estados roda.
void atualizar();

// Última temperatura válida, desde que lida há no máximo IDADE_MAXIMA_TEMPERATURA_MS.
AmostraTemperatura ultimaValida();

// Comando "t" do monitor serial: estado do sensor, última leitura e contadores. Só imprime.
void imprimirDiagnostico();

}  // namespace SensorTemperatura
