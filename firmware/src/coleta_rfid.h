#pragma once

// Coleta por RFID: transforma um cartão lido em UM evento `rfid_lido` para o Laravel e mostra o resultado REAL.
//
// SÓ FUNCIONA com RFID_COLETA_HABILITADA = true (config.h; é o valor atual). Desligada, este módulo não guarda cartão,
// não monta requisição e não abre conexão: o RFID continua só mostrando o UID no serial (leitor_rfid).
//
// Regras (contrato-telemetria §6.5.1; regras puras e testadas em coleta_rfid_regras.h):
// - UM slot de cartão pendente. Um cartão novo enquanto há outro esperando é ignorado (o primeiro vence).
// - O mesmo UID lido de novo em ANTIREPETICAO_RFID_MS é ignorado (o leitor já para o cartão parado; isto cobre tirar
//   e pôr de volta). O servidor tem a segunda barreira: janela de 60 s por lixeira ("duplicada").
// - O envio só acontece quando há Wi-Fi, configuração válida, a telemetria NÃO está em espera, a fila de telemetria
//   está VAZIA (a telemetria tem prioridade) e passaram 7 s desde a última requisição (telemetria OU evento; o balde
//   de 10 por minuto é compartilhado). Cartão que não consegue sair em VALIDADE_CARTAO_PENDENTE_MS é descartado.
// - NUNCA há reenvio automático: eventos não têm idempotência. Timeout ou resposta duvidosa = resultado INCERTO,
//   mostrado como tal; quem decide é a pessoa (reaproximar é seguro: o servidor responde "duplicada").
// - HTTP 201 NÃO é coleta registrada: só coleta.resultado = "registrada" é. Cada resultado vira uma mensagem própria
//   no serial e na OLED (sem UID, token nem dado pessoal na OLED).
// - Falha aqui (leitor, API, tela) nunca interrompe sensores, OLED, LEDs, Wi-Fi nem a fila de telemetria.
// - Os LEDs NÃO são tocados: continuam exclusivamente o estado da lixeira confirmado pelo Laravel na telemetria.

#include <stdint.h>

namespace ColetaRfid {

// O que o main.cpp sabe sobre a telemetria e a rede, entregue a cada volta.
struct Condicoes {
  bool wifiConectado;
  bool configuracaoValida;
  bool telemetriaEmEspera;   // emEspera() do main: 429, 401/403, 409, 5xx, timeout...
  bool filaTemLeituras;      // há leituras para enviar: elas vão primeiro
  bool houveRequisicao;      // já houve alguma requisição neste boot (telemetria ou evento)
  uint32_t desdeUltimaRequisicaoMs;
};

// O que a volta fez, para o main.cpp manter o rate limit COMPARTILHADO.
struct Saida {
  bool requisicaoFeita;   // um POST de evento saiu nesta volta: o main marca o instante da última requisição
  uint32_t retryAfterS;   // > 0 se o servidor respondeu 429 com Retry-After: o main espera também com a telemetria
};

// Escreve no serial se a coleta está ligada ou desligada. Chame uma vez no setup().
void iniciar();

// Um cartão acabou de ser lido (LeitorRfid::atualizar() devolveu true). Aplica a antirrepetição e, se valer, guarda o
// cartão no slot. `uid` em hexadecimal maiúsculo sem separadores; `uptimeLeituraMs` = ClienteApi::uptimeMs() agora.
// Desligada: não faz nada.
void cartaoLido(const char *uid, uint64_t uptimeLeituraMs, uint32_t agoraMs);

// Chamada a cada volta do loop(). Com um cartão pendente e as condições livres, envia UM evento (bloqueia até
// ~9 s no pior caso) e interpreta a resposta. Sem cartão pendente não faz nada.
Saida atualizar(const Condicoes &condicoes);

// "desligada", "pronta" ou "pendente", para a linha [STATUS].
const char *situacao();

}  // namespace ColetaRfid
