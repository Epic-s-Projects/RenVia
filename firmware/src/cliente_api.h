#pragma once

#include <stdint.h>

#include "estado_ocupacao.h"
#include "fila_leituras.h"

// POST /api/v1/telemetria (contrato §5). Este módulo monta o lote a partir da fila,
// envia, lê a resposta e remove da fila SÓ os itens que a API marcou como finais
// (aceita, duplicada ou rejeitada). A decisão de QUANDO tentar de novo fica no main.cpp.

// Classificação da resposta (contrato §4.2, "Como classificar a resposta").
enum class ClasseResposta : uint8_t {
  Processada,        // 200: cada item tem o próprio status
  NaoAutorizado,     // 401 / 403: token ou dispositivo; manter a fila, ~1 h
  SemInstalacao,     // 409: sem instalação ativa; manter a fila, ~15 min
  LimiteExcedido,    // 429: esperar Retry-After; manter a fila
  CorpoGrande,       // 413: reduzir o lote
  CorpoInvalido,     // 400 / 422: problema no corpo; não reenviar em laço
  ErroConfiguracao,  // 404 / 405 / 415 e 4xx/2xx/3xx inesperados: URL ou firmware; manter a fila
  Temporaria,        // 5xx, timeout, sem rede, resposta ilegível: reenviar o mesmo lote
};

struct ResultadoEnvio {
  ClasseResposta classe;
  int httpStatus;            // status HTTP; negativo = erro do HTTPClient (sem resposta)
  uint16_t enviadas;         // itens no lote
  uint16_t aceitas;
  uint16_t duplicadas;
  uint16_t rejeitadas;
  uint16_t semResultado;     // itens sem resultado correspondente: continuam na fila
  uint32_t intervaloEnvioS;  // configuracao.intervalo_envio_s (0 = não veio)
  uint32_t retryAfterS;      // cabeçalho Retry-After (0 = não veio)
  uint32_t tamanhoCorpo;     // bytes enviados
  char codigoErro[40];       // erro.codigo da resposta de erro ("" se não houver)
  // lixeira.estado da resposta 200 (contrato §5.6.1). estadoPresente = a API mandou o campo; estadoNivel é o
  // texto traduzido (Desconhecido se não for um dos três valores). Sem o campo: estadoPresente = false.
  bool estadoPresente;
  EstadoOcupacao::Nivel estadoNivel;
};

namespace ClienteApi {

// Confere a URL base ("http://...", sem HTTPS no MVP) e o FORMATO do token
// ("<id>.<segredo de 43 caracteres>", contrato §2.1). Devolve false se algo estiver errado;
// nesse caso nada é enviado (evita 401 em série por um secrets.h incompleto).
bool configurar(const char *urlBase, const char *token);

// Resultado do diagnóstico de conexão (GET /api/v1/health).
struct ResultadoHealth {
  int httpStatus;       // status HTTP; negativo = erro do HTTPClient (sem resposta)
  char corpo[121];      // início da resposta (no máximo 120 caracteres), "" se não houve
  uint32_t duracaoMs;   // tempo gasto na requisição
};

// GET /api/v1/health: endpoint PÚBLICO e somente leitura. Não envia o token, não envia
// corpo e não grava nada no Laravel. Permitido também no modo diagnóstico.
ResultadoHealth diagnosticarHealth();
const char *urlHealth();
const char *urlDispositivo();

// Resultado do diagnóstico de autenticação (GET /api/v1/dispositivo).
struct ResultadoDispositivo {
  int httpStatus;            // status HTTP; negativo = erro do HTTPClient (sem resposta)
  bool corpoLegivel;         // 200 com os campos esperados
  char codigoErro[40];       // erro.codigo da resposta de erro ("" se não houver)
  uint32_t retryAfterS;      // cabeçalho Retry-After (429)
  uint32_t duracaoMs;
  char dispositivoCodigo[24];  // "ESP32-001"
  char dispositivoTipo[12];    // "real" | "simulado"
  char lixeiraCodigo[24];      // "REN-001"
  char dispositivoId[20];      // id devolvido pela API
  char instalacaoId[20];
};

// GET /api/v1/dispositivo com "Authorization: Bearer" montado em configurar() (o mesmo da
// telemetria; o token NUNCA é impresso). ATENÇÃO: o servidor atualiza
// dispositivos.ultimo_contato_em em toda requisição autenticada de dispositivo ativo.
// Não grava leitura nem evento. SÓ funciona com MODO_DIAGNOSTICO_HTTP = true; fora dele
// devolve httpStatus -1 sem abrir conexão.
ResultadoDispositivo diagnosticarDispositivo();

// Explica em português um código negativo do HTTPClient (timeout, recusa de conexão...).
const char *explicarErroHttp(int codigo);

// Id do dispositivo (a parte antes do ponto no token). Não é segredo (contrato §2.2).
const char *idDoDispositivo();
const char *urlTelemetria();

// Envia até maxItens leituras do INÍCIO da fila (as mais antigas). Bloqueia até a resposta
// ou o timeout (10 s). Em 200, remove da fila os itens finais.
ResultadoEnvio enviarTelemetria(FilaLeituras &fila, uint16_t maxItens);

// Milissegundos desde o boot, em 64 bits (millis() de 32 bits volta a zero em ~49 dias).
uint64_t uptimeMs();

const char *nomeDaClasse(ClasseResposta classe);

}  // namespace ClienteApi
