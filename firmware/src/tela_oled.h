// Tela OLED I2C (SSD1306 128x64), OPCIONAL.
//
// Só MOSTRA valores que o firmware já tem (ocupação confirmada pelo Laravel, temperatura, Wi-Fi, situação do envio).
// Não mede nada, não decide nada e não calcula ocupação: isso continua sendo do Laravel (campo lixeira.ocupacao_pct).
// Sem a tela (ausente, solta ou sem resposta) o resto do firmware não muda de comportamento.
#pragma once

#include <Arduino.h>

// O que o loop() entrega à tela. Tudo vem de variáveis que já existem no main.cpp.
struct DadosTela {
  bool ocupacaoValida;        // o Laravel confirmou uma ocupação e ela ainda vale? (senão a tela mostra "--%")
  int16_t ocupacaoPct;        // 0 a 100, só vale se ocupacaoValida; nunca 0 por falta de valor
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

// Aviso TEMPORÁRIO no lugar das duas últimas linhas (Wi-Fi e envio): até 21 caracteres cada, sem acento. Some sozinho
// depois de `duracaoMs` e o painel normal volta. Desenha NA HORA (um quadro, ~30 ms), sem esperar o intervalo normal:
// serve para avisar antes de uma operação que bloqueia o loop(). Sem tela (ausente ou perdida) não faz nada: o
// chamador deve ter registrado o mesmo texto no serial. Não use para UID, token nem dado pessoal.
void mostrarAviso(const char *linha1, const char *linha2, uint32_t duracaoMs);

// "ok" (tela respondendo) ou "ausente" (sem tela, solta ou ainda não iniciada). Para o [STATUS].
const char *situacao();

}  // namespace TelaOled
