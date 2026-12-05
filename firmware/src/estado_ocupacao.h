#pragma once

// Estado de ocupação da lixeira nos LEDs: regras PURAS (sem Arduino, sem hardware, sem relógio próprio).
//
// O firmware NÃO calcula ocupação, limiares nem histerese. O estado vem pronto do Laravel, no campo
// `lixeira.estado` da resposta 200 de POST /api/v1/telemetria (contrato-telemetria §5.6.1): "normal",
// "atencao" ou "critico", derivado dos alertas abertos da lixeira. Este arquivo só decide:
//   1) como TRADUZIR o texto recebido (qualquer coisa fora dos três valores é DESCONHECIDO);
//   2) quando um estado confirmado deixa de valer (3 x o intervalo de envio sem nova confirmação);
//   3) quais LEDs acendem: no máximo UM, e nenhum se o estado é desconhecido ou expirou;
//   4) a sequência do autoteste dos LEDs (comando serial "l").
//
// Regra de segurança: "sem informação" NUNCA vira "normal". Resposta ausente, ilegível, com valor
// desconhecido, falha de rede e estado expirado deixam TODOS os LEDs apagados, nunca o verde.
//
// Fica num arquivo próprio para o compilador conferir os casos (static_assert no fim): não há g++ de PC
// nesta máquina para testes comuns, e testar em placa exigiria gravar o ESP32. Se alguém mudar uma regra e
// quebrar um caso conhecido, o firmware NÃO COMPILA. C++11 (-std=gnu++11): cada constexpr tem UM return.

#include <stdint.h>

namespace EstadoOcupacao {

// Desconhecido = 0: um ResultadoEnvio zerado ({}) já significa "sem estado".
enum class Nivel : uint8_t {
  Desconhecido = 0,  // nunca recebido, resposta inválida/ausente ou expirado: LEDs apagados
  Normal,            // LED verde
  Atencao,           // LED amarelo
  Critico,           // LED vermelho
};

// Os LEDs de ocupação. Um struct, não três variáveis soltas, para a regra "no máximo um aceso" ser testável.
struct Leds {
  bool verde;
  bool amarelo;
  bool vermelho;
};

constexpr bool iguais(Leds a, Leds b) {
  return a.verde == b.verde && a.amarelo == b.amarelo && a.vermelho == b.vermelho;
}

constexpr uint8_t quantosAcesos(Leds l) {
  return (uint8_t)((l.verde ? 1 : 0) + (l.amarelo ? 1 : 0) + (l.vermelho ? 1 : 0));
}

// ------------------------------------------------------------------------------ interpretação

constexpr bool textosIguais(const char *a, const char *b) {
  return *a == *b && (*a == '\0' || textosIguais(a + 1, b + 1));
}

// Comparação EXATA, em minúsculas e sem acento (é o que a API envia; contrato §5.6.1). "NORMAL", "Normal",
// "normal " ou um valor futuro (por exemplo "alerta") são desconhecidos: nunca se adivinha o estado.
constexpr Nivel interpretar(const char *texto) {
  return texto == nullptr                 ? Nivel::Desconhecido
         : textosIguais(texto, "normal")  ? Nivel::Normal
         : textosIguais(texto, "atencao") ? Nivel::Atencao
         : textosIguais(texto, "critico") ? Nivel::Critico
                                          : Nivel::Desconhecido;
}

constexpr const char *nome(Nivel n) {
  return n == Nivel::Normal    ? "normal"
         : n == Nivel::Atencao ? "atencao"
         : n == Nivel::Critico ? "critico"
                               : "desconhecido";
}

// ------------------------------------------------------------------------------ validade

// Quanto tempo uma confirmação do Laravel vale: `fator` x o intervalo de envio configurado (o mesmo critério
// de 3x do online/offline do backend, CLAUDE.md §10.2). Em 64 bits: intervalo x fator x 1000 não estoura.
constexpr uint64_t prazoMs(uint32_t intervaloS, uint8_t fator) {
  return (uint64_t)intervaloS * (uint64_t)fator * 1000ULL;
}

// `agoraMs - confirmadoMs` em uint32 acompanha a volta do millis() (a cada ~49,7 dias). Vale enquanto
// decorrido < prazo; com decorrido == prazo já expirou. Intervalo 0 expira na hora (nada vale sem prazo).
constexpr bool expirou(uint32_t agoraMs, uint32_t confirmadoMs, uint32_t intervaloS, uint8_t fator) {
  return (uint64_t)(uint32_t)(agoraMs - confirmadoMs) >= prazoMs(intervaloS, fator);
}

// ------------------------------------------------------------------------------ saída dos LEDs

constexpr Leds ledsDoNivel(Nivel n) {
  return n == Nivel::Normal    ? Leds{true, false, false}
         : n == Nivel::Atencao ? Leds{false, true, false}
         : n == Nivel::Critico ? Leds{false, false, true}
                               : Leds{false, false, false};
}

// Autoteste (comando "l"): verde, amarelo e vermelho, `passoMs` cada, um de cada vez; depois, apagado.
// Só olha o tempo decorrido: não mede, não enfileira, não chama a API e não toca nos alertas.
constexpr bool autotesteEmAndamento(uint32_t decorridoMs, uint32_t passoMs) {
  return decorridoMs < 3ULL * passoMs;
}

constexpr Leds ledsDoAutoteste(uint32_t decorridoMs, uint32_t passoMs) {
  return decorridoMs < passoMs          ? Leds{true, false, false}
         : decorridoMs < 2ULL * passoMs ? Leds{false, true, false}
         : decorridoMs < 3ULL * passoMs ? Leds{false, false, true}
                                        : Leds{false, false, false};
}

// ------------------------------------------------------------------------------ verificações
// Avaliadas pelo compilador a cada build. Cada linha é um caso que não pode quebrar.

// Interpretação: só os três valores exatos valem.
static_assert(interpretar("normal") == Nivel::Normal, "normal -> verde");
static_assert(interpretar("atencao") == Nivel::Atencao, "atencao -> amarelo");
static_assert(interpretar("critico") == Nivel::Critico, "critico -> vermelho");
static_assert(interpretar(nullptr) == Nivel::Desconhecido, "campo sem texto NAO e normal");
static_assert(interpretar("") == Nivel::Desconhecido, "texto vazio NAO e normal");
static_assert(interpretar("NORMAL") == Nivel::Desconhecido, "maiusculas: nao adivinhar");
static_assert(interpretar("normal ") == Nivel::Desconhecido, "espaco sobrando: nao adivinhar");
static_assert(interpretar("norma") == Nivel::Desconhecido, "prefixo de 'normal' NAO e normal");
static_assert(interpretar("normall") == Nivel::Desconhecido, "'normal' com sobra NAO e normal");
static_assert(interpretar("atenção") == Nivel::Desconhecido, "com acento: nao e o que a API envia");
static_assert(interpretar("alerta") == Nivel::Desconhecido, "valor futuro desconhecido");
static_assert(interpretar("null") == Nivel::Desconhecido, "texto 'null' NAO e normal");
static_assert(interpretar("critico") != interpretar("normal"), "criticos e normais distintos");

// Cada nível acende UM LED, o certo; desconhecido apaga todos.
static_assert(iguais(ledsDoNivel(Nivel::Normal), Leds{true, false, false}), "normal: so o verde");
static_assert(iguais(ledsDoNivel(Nivel::Atencao), Leds{false, true, false}), "atencao: so o amarelo");
static_assert(iguais(ledsDoNivel(Nivel::Critico), Leds{false, false, true}), "critico: so o vermelho");
static_assert(iguais(ledsDoNivel(Nivel::Desconhecido), Leds{false, false, false}), "desconhecido: TODOS apagados");
static_assert(quantosAcesos(ledsDoNivel(Nivel::Normal)) == 1, "no maximo um LED (normal)");
static_assert(quantosAcesos(ledsDoNivel(Nivel::Atencao)) == 1, "no maximo um LED (atencao)");
static_assert(quantosAcesos(ledsDoNivel(Nivel::Critico)) == 1, "no maximo um LED (critico)");
static_assert(quantosAcesos(ledsDoNivel(Nivel::Desconhecido)) == 0, "nenhum LED sem estado");
static_assert(!ledsDoNivel(Nivel::Desconhecido).verde, "verde NUNCA acende por omissao");

// Expiração: 3 x 30 s = 90 s. Vale até 89 999 ms; com 90 000 ms já expirou.
static_assert(prazoMs(30, 3) == 90000ULL, "3 x 30 s = 90 s");
static_assert(!expirou(1000 + 89999, 1000, 30, 3), "89,999 s depois ainda vale");
static_assert(expirou(1000 + 90000, 1000, 30, 3), "90 s depois expirou (o limite ja nao vale)");
static_assert(!expirou(1000, 1000, 30, 3), "recem-confirmado vale");
static_assert(!expirou(1000 + 2699999UL, 1000, 900, 3), "no intervalo padrao de 900 s vale ate 45 min");
static_assert(expirou(1000 + 2700000UL, 1000, 900, 3), "45 min no intervalo de 900 s expira");
static_assert(expirou(5, 5, 0, 3), "intervalo 0: nao ha prazo, expira na hora");
// Volta do millis() (uint32): confirmado a 10 s do fim; 20 s depois o millis voltou a 10 000.
static_assert(!expirou(10000UL, 0xFFFFFFFFUL - 9999UL, 30, 3), "a volta do millis nao expira antes da hora");
static_assert(expirou(10000UL + 70000UL, 0xFFFFFFFFUL - 9999UL, 30, 3), "a volta do millis nao atrasa a expiracao");
// Intervalo enorme vindo da API não estoura a conta.
static_assert(prazoMs(0xFFFFFFFFUL, 255) > 0xFFFFFFFFULL, "prazo em 64 bits nao estoura");

// Autoteste: verde, amarelo e vermelho, 2 s cada; depois acabou e apaga.
static_assert(iguais(ledsDoAutoteste(0, 2000), Leds{true, false, false}), "autoteste: comeca no verde");
static_assert(iguais(ledsDoAutoteste(1999, 2000), Leds{true, false, false}), "autoteste: verde ate 1999 ms");
static_assert(iguais(ledsDoAutoteste(2000, 2000), Leds{false, true, false}), "autoteste: amarelo a partir de 2 s");
static_assert(iguais(ledsDoAutoteste(3999, 2000), Leds{false, true, false}), "autoteste: amarelo ate 3999 ms");
static_assert(iguais(ledsDoAutoteste(4000, 2000), Leds{false, false, true}), "autoteste: vermelho a partir de 4 s");
static_assert(iguais(ledsDoAutoteste(5999, 2000), Leds{false, false, true}), "autoteste: vermelho ate 5999 ms");
static_assert(iguais(ledsDoAutoteste(6000, 2000), Leds{false, false, false}), "autoteste: depois de 6 s, apagado");
static_assert(autotesteEmAndamento(5999, 2000), "autoteste em andamento ate 5999 ms");
static_assert(!autotesteEmAndamento(6000, 2000), "autoteste termina em 6 s");
static_assert(quantosAcesos(ledsDoAutoteste(0, 2000)) == 1 && quantosAcesos(ledsDoAutoteste(2500, 2000)) == 1 &&
                  quantosAcesos(ledsDoAutoteste(4500, 2000)) == 1,
              "um LED por vez tambem no autoteste");

}  // namespace EstadoOcupacao
