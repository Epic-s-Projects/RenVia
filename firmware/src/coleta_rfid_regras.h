#pragma once

// Regras PURAS da coleta por RFID: sem Arduino, sem HTTP, sem estado. Num arquivo próprio para o compilador
// conferi-las (static_assert no fim): não há g++ de PC nesta máquina para testes comuns, e testar em placa
// exigiria gravar o ESP32. C++11 (-std=gnu++11): cada constexpr tem UM return.
//
// Contrato: docs/api/contrato-telemetria.md §6.5.1. O dispositivo envia POST /api/v1/eventos com `rfid_lido` e
// o UID; o Laravel responde 201 quando o EVENTO foi gravado e diz em `coleta.resultado` o que aconteceu com a
// COLETA. HTTP 201 sozinho NUNCA significa "coleta registrada": só `coleta.resultado = "registrada"` significa.
//
// O UID não autentica ninguém (é um número de série copiável). Quem decide se o cartão vale é o Laravel.

#include <stddef.h>
#include <stdint.h>

namespace ColetaRfidRegras {

// ------------------------------------------------------------------------------ texto

constexpr bool igual(const char *a, const char *b) {
  return a != nullptr && b != nullptr && *a == *b && (*a == '\0' || igual(a + 1, b + 1));
}

constexpr size_t tamanho(const char *s) {
  return *s == '\0' ? 0 : 1 + tamanho(s + 1);
}

// ------------------------------------------------------------------------------ desfecho

// O que o firmware conclui de UMA tentativa de coleta. Só `Registrada` quer dizer "coleta feita".
// A ordem é a da tabela TEXTOS (conferida por static_assert): ao acrescentar um valor, acrescente a linha.
enum class Desfecho : uint8_t {
  Registrada,                // 201 + coleta.resultado = registrada
  Duplicada,                 // 201 + duplicada: já há coleta desta lixeira a até 60 s; nada novo
  CartaoDesconhecido,        // 201 + cartao_desconhecido: UID sem cadastro nesta organização
  CartaoNaoAutorizado,       // 201 + recusada/cartao_nao_autorizado: cadastro inativo ou sem papel
  SemLeitura,                // 201 + recusada/sem_leitura: a lixeira não tem medição até o toque
  SemMedicao,                // 201 + recusada/sem_medicao_apos_coleta: precisa de nova medição
  RecusadaOutroMotivo,       // 201 + recusada com outro motivo (ou motivo que este firmware não conhece)
  UidInvalido,               // 201 + uid_invalido
  SemUid,                    // 201 + sem_uid
  RespostaInesperada,        // 201 sem coleta.resultado, ou com um valor desconhecido, ou HTTP 2xx/3xx fora do contrato
  LimiteExcedido,            // 429
  DispositivoNaoAutorizado,  // 401 / 403
  SemInstalacao,             // 409
  ErroDeRequisicao,          // outros 4xx: URL, corpo ou versão do contrato
  FalhaComunicacao,          // sem resposta (timeout, rede) ou 5xx: o evento PODE ter sido gravado
  NaoEnviada,                // o cartão não pôde ser enviado a tempo (Wi-Fi, espera, fila): nada saiu
};

constexpr uint8_t TOTAL_DESFECHOS = 16;

// Só `Registrada` é coleta registrada. Qualquer outro desfecho, inclusive os desconhecidos, NÃO é.
constexpr bool foiRegistrada(Desfecho d) {
  return d == Desfecho::Registrada;
}

// O resultado no servidor é INCERTO: o evento (e até a coleta) podem ter sido gravados sem que o firmware saiba.
// Nesses casos o firmware NUNCA reenvia sozinho (eventos não têm idempotência): quem decide é a pessoa, olhando
// o dashboard. Reaproximar o cartão é seguro: a janela de 60 s do servidor responde "duplicada".
constexpr bool resultadoIncerto(Desfecho d) {
  return d == Desfecho::FalhaComunicacao || d == Desfecho::RespostaInesperada;
}

// Depois destes desfechos o firmware espera mais antes de uma nova tentativa (a causa não é do cartão).
constexpr bool exigeEsperaAposTentativa(Desfecho d) {
  return d == Desfecho::RespostaInesperada || d == Desfecho::LimiteExcedido || d == Desfecho::DispositivoNaoAutorizado ||
         d == Desfecho::SemInstalacao || d == Desfecho::ErroDeRequisicao || d == Desfecho::FalhaComunicacao;
}

constexpr Desfecho desfechoDaRecusa(const char *motivo) {
  return igual(motivo, "cartao_nao_autorizado") ? Desfecho::CartaoNaoAutorizado
         : igual(motivo, "sem_leitura")         ? Desfecho::SemLeitura
         : igual(motivo, "sem_medicao_apos_coleta") ? Desfecho::SemMedicao
                                                    : Desfecho::RecusadaOutroMotivo;
}

// `resultado` e `motivo` são o texto de coleta.resultado e coleta.motivo ("" ou nullptr se a resposta não os trouxe).
constexpr Desfecho desfechoDoResultado(const char *resultado, const char *motivo) {
  return igual(resultado, "registrada")          ? Desfecho::Registrada
         : igual(resultado, "duplicada")         ? Desfecho::Duplicada
         : igual(resultado, "cartao_desconhecido") ? Desfecho::CartaoDesconhecido
         : igual(resultado, "recusada")          ? desfechoDaRecusa(motivo)
         : igual(resultado, "uid_invalido")      ? Desfecho::UidInvalido
         : igual(resultado, "sem_uid")           ? Desfecho::SemUid
                                                 : Desfecho::RespostaInesperada;
}

// Classifica a resposta de POST /api/v1/eventos. `httpStatus` <= 0 = o HTTPClient não obteve resposta.
// SÓ um 201 com coleta.resultado reconhecido produz um desfecho de domínio; um 201 SEM o campo (ou com um valor
// novo) é RespostaInesperada, nunca Registrada.
constexpr Desfecho interpretarResposta(int httpStatus, const char *resultado, const char *motivo) {
  return httpStatus <= 0                           ? Desfecho::FalhaComunicacao
         : httpStatus >= 500                       ? Desfecho::FalhaComunicacao
         : httpStatus == 429                       ? Desfecho::LimiteExcedido
         : (httpStatus == 401 || httpStatus == 403) ? Desfecho::DispositivoNaoAutorizado
         : httpStatus == 409                       ? Desfecho::SemInstalacao
         : httpStatus == 201                       ? desfechoDoResultado(resultado, motivo)
         : httpStatus >= 400                       ? Desfecho::ErroDeRequisicao
                                                   : Desfecho::RespostaInesperada;
}

// ------------------------------------------------------------------------------ textos

// Colunas da OLED (tela_oled: 128 px / 6 px por caractere). Sem acento: a fonte padrão da Adafruit GFX não os tem.
constexpr size_t COLUNAS_OLED = 21;

struct Textos {
  const char *serial;  // linha do monitor serial (depois de "[COLETA] ")
  const char *linha1;  // OLED, até 21 caracteres; sem UID, token nem dado pessoal
  const char *linha2;  // OLED, até 21 caracteres ("" = em branco)
};

constexpr Textos TEXTOS[TOTAL_DESFECHOS] = {
    {"REGISTRADA: o Laravel gravou a coleta desta lixeira. Aguarde a proxima medicao para confirmar o nivel.",
     "Coleta registrada", "Aguarde nova medicao"},
    {"DUPLICADA: ja existe uma coleta desta lixeira ha menos de 60 s; nada novo foi gravado.",
     "Coleta ja registrada", "Nada novo gravado"},
    {"CARTAO DESCONHECIDO: o UID nao esta cadastrado nesta organizacao; nenhuma coleta foi criada.",
     "Cartao nao cadastrado", "Nenhuma coleta criada"},
    {"CARTAO SEM PERMISSAO: o cadastro esta inativo ou nao pode registrar coleta; nenhuma coleta foi criada.",
     "Cartao sem permissao", "Nenhuma coleta criada"},
    {"RECUSADA (sem_leitura): a lixeira ainda nao tem medicao ate este instante; nenhuma coleta foi criada.",
     "Lixeira sem leitura", "Nenhuma coleta criada"},
    {"RECUSADA (sem_medicao_apos_coleta): ja ha uma coleta depois da ultima medicao; aguarde uma nova medicao.",
     "Aguarde nova medicao", "Ha coleta anterior"},
    {"RECUSADA: o Laravel recusou a coleta por outro motivo; nenhuma coleta foi criada. Veja o motivo no log do Laravel.",
     "Coleta recusada", "Veja o monitor serial"},
    {"UID INVALIDO: o Laravel nao aceitou o formato do UID; nenhuma coleta foi criada.",
     "UID invalido", "Nenhuma coleta criada"},
    {"SEM UID: o Laravel diz que o evento nao trazia UID (bug do firmware); nenhuma coleta foi criada.",
     "Resposta inesperada", "Nenhuma coleta criada"},
    {"RESPOSTA INESPERADA: a resposta nao trouxe coleta.resultado reconhecido. NAO e coleta registrada; confira o dashboard.",
     "Resposta inesperada", "Confira o dashboard"},
    {"LIMITE DE REQUISICOES (429): o servidor pediu para esperar; o cartao nao foi processado.",
     "Limite de requisicoes", "Tente em instantes"},
    {"DISPOSITIVO NAO AUTORIZADO (401/403): token invalido ou dispositivo desativado; nenhuma coleta foi criada.",
     "Dispositivo recusado", "Nenhuma coleta criada"},
    {"SEM INSTALACAO ATIVA (409): instale o dispositivo em uma lixeira no dashboard; nenhuma coleta foi criada.",
     "Sem instalacao ativa", "Nenhuma coleta criada"},
    {"ERRO NA REQUISICAO (4xx): conferir API_URL_BASE e a versao do contrato; nenhuma coleta foi criada.",
     "Erro de requisicao", "Veja o monitor serial"},
    {"FALHA DE COMUNICACAO: sem resposta valida. O resultado e INCERTO (o evento pode ter sido gravado); NAO ha reenvio automatico. "
     "Confira o dashboard antes de aproximar o cartao de novo.",
     "Falha de comunicacao", "Resultado incerto"},
    {"NAO ENVIADA: o cartao nao pode ser enviado a tempo (Wi-Fi, espera do servidor ou fila); nada saiu. Aproxime o cartao de novo.",
     "Coleta nao enviada", "Aproxime de novo"},
};

constexpr const Textos &textos(Desfecho d) {
  return TEXTOS[(uint8_t)d];
}

// Confere, de i para baixo, que as duas linhas da OLED cabem e que a primeira não está vazia.
constexpr bool textosCabem(size_t i) {
  return i == 0 ? true
                : (tamanho(TEXTOS[i - 1].linha1) > 0 && tamanho(TEXTOS[i - 1].linha1) <= COLUNAS_OLED &&
                   tamanho(TEXTOS[i - 1].linha2) <= COLUNAS_OLED && tamanho(TEXTOS[i - 1].serial) > 0 && textosCabem(i - 1));
}

// ------------------------------------------------------------------------------ tempo e antirrepetição

// Há `duracao` ms ou mais desde `desde`? Aritmética de 32 bits: continua certa quando millis() volta a zero (~49 dias).
constexpr bool decorreu(uint32_t agora, uint32_t desde, uint32_t duracao) {
  return (uint32_t)(agora - desde) >= duracao;
}

// Um cartão lido de novo dentro da janela (o MESMO UID) não gera outro envio. O leitor já "para" o cartão que
// continua sobre ele (HaltA), mas tirar e pôr de volta o leria de novo; esta regra e a janela de 60 s do
// servidor impedem coletas repetidas.
constexpr bool cartaoRepetido(bool temAnterior, bool mesmoUid, uint32_t agora, uint32_t anteriorMs, uint32_t janelaMs) {
  return temAnterior && mesmoUid && !decorreu(agora, anteriorMs, janelaMs);
}

// ------------------------------------------------------------------------------ prontidão para enviar

// Por que o cartão guardado ainda não pode ser enviado. A ordem dos testes em avaliarProntidao() é a ordem de
// importância: sem rede nada sai; a espera da telemetria (429, 401, 409, 5xx...) vale também para o evento
// (o balde de 10 requisições por minuto é compartilhado, contrato §4.3); e a TELEMETRIA TEM PRIORIDADE.
enum class Prontidao : uint8_t {
  Pronta,
  SemWifi,
  SemConfiguracao,
  ServidorEmEspera,    // a telemetria está esperando (429, 401/403, 409, 5xx, timeout...)
  AposFalhaRfid,       // a tentativa anterior de coleta falhou: espera para não insistir
  TelemetriaPrimeiro,  // há leituras na fila para enviar: elas vão antes do evento
  IntervaloMinimo,     // menos de INTERVALO_MINIMO_ENTRE_ENVIOS_MS desde a última requisição (telemetria OU evento)
};

constexpr Prontidao avaliarProntidao(bool wifiConectado, bool configuracaoValida, bool telemetriaEmEspera,
                                     bool emEsperaAposFalha, bool filaTemLeituras, bool houveRequisicao,
                                     uint32_t desdeUltimaRequisicaoMs, uint32_t intervaloMinimoMs) {
  return !wifiConectado        ? Prontidao::SemWifi
         : !configuracaoValida ? Prontidao::SemConfiguracao
         : telemetriaEmEspera  ? Prontidao::ServidorEmEspera
         : emEsperaAposFalha   ? Prontidao::AposFalhaRfid
         : filaTemLeituras     ? Prontidao::TelemetriaPrimeiro
         : (houveRequisicao && desdeUltimaRequisicaoMs < intervaloMinimoMs) ? Prontidao::IntervaloMinimo
                                                                            : Prontidao::Pronta;
}

// ------------------------------------------------------------------------------ verificações
// Avaliadas pelo compilador a cada build. Cada linha é um caso que não pode quebrar.

// --- texto
static_assert(igual("registrada", "registrada"), "textos iguais");
static_assert(!igual("registrada", "registrad"), "prefixo nao e igual");
static_assert(!igual("registrada", "registradaa"), "sufixo a mais nao e igual");
static_assert(!igual("registrada", "Registrada"), "maiusculas diferem: o contrato usa minusculas");
static_assert(!igual(nullptr, "registrada") && !igual("registrada", nullptr) && !igual(nullptr, nullptr), "nulo nunca e igual");
static_assert(igual("", "") && !igual("", "x"), "texto vazio");

// --- 201: cada coleta.resultado do contrato
static_assert(interpretarResposta(201, "registrada", nullptr) == Desfecho::Registrada, "201 + registrada");
static_assert(interpretarResposta(201, "registrada", "") == Desfecho::Registrada, "registrada com motivo vazio");
static_assert(interpretarResposta(201, "duplicada", nullptr) == Desfecho::Duplicada, "201 + duplicada");
static_assert(interpretarResposta(201, "cartao_desconhecido", nullptr) == Desfecho::CartaoDesconhecido, "201 + desconhecido");
static_assert(interpretarResposta(201, "uid_invalido", nullptr) == Desfecho::UidInvalido, "201 + uid_invalido");
static_assert(interpretarResposta(201, "sem_uid", nullptr) == Desfecho::SemUid, "201 + sem_uid");
static_assert(interpretarResposta(201, "recusada", "cartao_nao_autorizado") == Desfecho::CartaoNaoAutorizado, "recusada: sem permissao");
static_assert(interpretarResposta(201, "recusada", "sem_leitura") == Desfecho::SemLeitura, "recusada: sem leitura");
static_assert(interpretarResposta(201, "recusada", "sem_medicao_apos_coleta") == Desfecho::SemMedicao, "recusada: sem medicao");
static_assert(interpretarResposta(201, "recusada", "inconsistencia_organizacao") == Desfecho::RecusadaOutroMotivo, "recusada: outro motivo");
static_assert(interpretarResposta(201, "recusada", "motivo_do_futuro") == Desfecho::RecusadaOutroMotivo, "motivo desconhecido continua RECUSADA");
static_assert(interpretarResposta(201, "recusada", nullptr) == Desfecho::RecusadaOutroMotivo, "recusada sem motivo continua recusada");
static_assert(interpretarResposta(201, "recusada", "") == Desfecho::RecusadaOutroMotivo, "recusada com motivo vazio continua recusada");

// --- 201 SEM resultado reconhecido NUNCA e coleta registrada (o ponto central da regra)
static_assert(interpretarResposta(201, nullptr, nullptr) == Desfecho::RespostaInesperada, "201 sem coleta.resultado");
static_assert(interpretarResposta(201, "", "") == Desfecho::RespostaInesperada, "201 com resultado vazio");
static_assert(interpretarResposta(201, "resultado_do_futuro", nullptr) == Desfecho::RespostaInesperada, "201 com resultado novo");
static_assert(interpretarResposta(201, "Registrada", nullptr) == Desfecho::RespostaInesperada, "maiuscula nao e registrada");
static_assert(interpretarResposta(201, "registrada ", nullptr) == Desfecho::RespostaInesperada, "espaco no fim nao e registrada");
static_assert(interpretarResposta(201, nullptr, "cartao_nao_autorizado") == Desfecho::RespostaInesperada, "motivo sem resultado");

// --- so o 201 conta; "registrada" em outro status nao vale
static_assert(interpretarResposta(200, "registrada", nullptr) == Desfecho::RespostaInesperada, "200 nao e o contrato de eventos");
static_assert(interpretarResposta(202, "registrada", nullptr) == Desfecho::RespostaInesperada, "202 idem");
static_assert(interpretarResposta(204, nullptr, nullptr) == Desfecho::RespostaInesperada, "204 idem");
static_assert(interpretarResposta(301, "registrada", nullptr) == Desfecho::RespostaInesperada, "redirecionamento idem");
static_assert(interpretarResposta(422, "registrada", nullptr) == Desfecho::ErroDeRequisicao, "422 com texto de sucesso continua erro");
static_assert(interpretarResposta(500, "registrada", nullptr) == Desfecho::FalhaComunicacao, "500 com texto de sucesso continua falha");

// --- erros HTTP
static_assert(interpretarResposta(429, nullptr, nullptr) == Desfecho::LimiteExcedido, "429");
static_assert(interpretarResposta(401, nullptr, nullptr) == Desfecho::DispositivoNaoAutorizado, "401");
static_assert(interpretarResposta(403, nullptr, nullptr) == Desfecho::DispositivoNaoAutorizado, "403");
static_assert(interpretarResposta(409, nullptr, nullptr) == Desfecho::SemInstalacao, "409");
static_assert(interpretarResposta(400, nullptr, nullptr) == Desfecho::ErroDeRequisicao, "400");
static_assert(interpretarResposta(404, nullptr, nullptr) == Desfecho::ErroDeRequisicao, "404");
static_assert(interpretarResposta(413, nullptr, nullptr) == Desfecho::ErroDeRequisicao, "413");
static_assert(interpretarResposta(415, nullptr, nullptr) == Desfecho::ErroDeRequisicao, "415");
static_assert(interpretarResposta(422, nullptr, nullptr) == Desfecho::ErroDeRequisicao, "422");
static_assert(interpretarResposta(500, nullptr, nullptr) == Desfecho::FalhaComunicacao, "500");
static_assert(interpretarResposta(503, nullptr, nullptr) == Desfecho::FalhaComunicacao, "503");
static_assert(interpretarResposta(-1, nullptr, nullptr) == Desfecho::FalhaComunicacao, "sem conexao");
static_assert(interpretarResposta(-11, nullptr, nullptr) == Desfecho::FalhaComunicacao, "timeout do HTTPClient");
static_assert(interpretarResposta(0, nullptr, nullptr) == Desfecho::FalhaComunicacao, "status 0 = sem resposta");

// --- so Registrada e coleta registrada
static_assert(foiRegistrada(Desfecho::Registrada), "Registrada e registrada");
static_assert(!foiRegistrada(Desfecho::Duplicada) && !foiRegistrada(Desfecho::CartaoDesconhecido) &&
                  !foiRegistrada(Desfecho::CartaoNaoAutorizado) && !foiRegistrada(Desfecho::SemLeitura) &&
                  !foiRegistrada(Desfecho::SemMedicao) && !foiRegistrada(Desfecho::RecusadaOutroMotivo) &&
                  !foiRegistrada(Desfecho::UidInvalido) && !foiRegistrada(Desfecho::SemUid) &&
                  !foiRegistrada(Desfecho::RespostaInesperada) && !foiRegistrada(Desfecho::LimiteExcedido) &&
                  !foiRegistrada(Desfecho::DispositivoNaoAutorizado) && !foiRegistrada(Desfecho::SemInstalacao) &&
                  !foiRegistrada(Desfecho::ErroDeRequisicao) && !foiRegistrada(Desfecho::FalhaComunicacao) &&
                  !foiRegistrada(Desfecho::NaoEnviada),
              "nenhum outro desfecho e coleta registrada");

// --- incerteza e espera
static_assert(resultadoIncerto(Desfecho::FalhaComunicacao) && resultadoIncerto(Desfecho::RespostaInesperada),
              "timeout e 201 sem resultado sao incertos");
static_assert(!resultadoIncerto(Desfecho::Registrada) && !resultadoIncerto(Desfecho::Duplicada) &&
                  !resultadoIncerto(Desfecho::CartaoDesconhecido) && !resultadoIncerto(Desfecho::NaoEnviada),
              "os desfechos de dominio e 'nada saiu' nao sao incertos");
static_assert(exigeEsperaAposTentativa(Desfecho::FalhaComunicacao) && exigeEsperaAposTentativa(Desfecho::LimiteExcedido) &&
                  exigeEsperaAposTentativa(Desfecho::DispositivoNaoAutorizado) &&
                  exigeEsperaAposTentativa(Desfecho::SemInstalacao) && exigeEsperaAposTentativa(Desfecho::ErroDeRequisicao) &&
                  exigeEsperaAposTentativa(Desfecho::RespostaInesperada),
              "causas fora do cartao esperam");
static_assert(!exigeEsperaAposTentativa(Desfecho::Registrada) && !exigeEsperaAposTentativa(Desfecho::Duplicada) &&
                  !exigeEsperaAposTentativa(Desfecho::CartaoDesconhecido) &&
                  !exigeEsperaAposTentativa(Desfecho::CartaoNaoAutorizado) && !exigeEsperaAposTentativa(Desfecho::SemLeitura) &&
                  !exigeEsperaAposTentativa(Desfecho::SemMedicao),
              "respostas de dominio nao pedem espera extra");

// --- textos: um por desfecho, cabem na OLED e nenhum outro se passa por "Coleta registrada"
static_assert((uint8_t)Desfecho::NaoEnviada + 1 == TOTAL_DESFECHOS, "TOTAL_DESFECHOS acompanha o enum");
static_assert(textosCabem(TOTAL_DESFECHOS), "todo texto da OLED cabe em 21 colunas e nenhum e vazio");
static_assert(igual(textos(Desfecho::Registrada).linha1, "Coleta registrada"), "texto de sucesso");
static_assert(!igual(textos(Desfecho::Duplicada).linha1, "Coleta registrada") &&
                  !igual(textos(Desfecho::CartaoDesconhecido).linha1, "Coleta registrada") &&
                  !igual(textos(Desfecho::RespostaInesperada).linha1, "Coleta registrada") &&
                  !igual(textos(Desfecho::FalhaComunicacao).linha1, "Coleta registrada") &&
                  !igual(textos(Desfecho::NaoEnviada).linha1, "Coleta registrada"),
              "so o sucesso diz 'Coleta registrada'");
static_assert(igual(textos(Desfecho::FalhaComunicacao).linha1, "Falha de comunicacao"), "texto da falha");
static_assert(igual(textos(Desfecho::CartaoDesconhecido).linha1, "Cartao nao cadastrado"), "texto do desconhecido");
static_assert(igual(textos(Desfecho::CartaoNaoAutorizado).linha1, "Cartao sem permissao"), "texto da recusa de permissao");
static_assert(igual(textos(Desfecho::Duplicada).linha1, "Coleta ja registrada"), "texto da duplicada");

// --- tempo e antirrepeticao
static_assert(decorreu(1000, 0, 1000) && !decorreu(999, 0, 1000), "limite inclusivo no tempo");
static_assert(decorreu(5, 0xFFFFFFFFu, 6) && !decorreu(4, 0xFFFFFFFFu, 6), "millis() de 32 bits volta a zero: a conta continua certa");
static_assert(!cartaoRepetido(false, true, 100, 0, 10000), "sem cartao anterior nunca e repetido");
static_assert(!cartaoRepetido(true, false, 100, 0, 10000), "outro UID nunca e repetido");
static_assert(cartaoRepetido(true, true, 9999, 0, 10000), "mesmo UID dentro da janela e repetido");
static_assert(!cartaoRepetido(true, true, 10000, 0, 10000), "na janela exata ja pode ler de novo");
static_assert(cartaoRepetido(true, true, 3, 0xFFFFFFF0u, 10000), "a janela tambem vale na virada do millis()");

// --- prontidao: ordem de importancia e prioridade da telemetria
static_assert(avaliarProntidao(true, true, false, false, false, false, 0, 7000) == Prontidao::Pronta, "tudo livre: pronta");
static_assert(avaliarProntidao(false, true, false, false, false, false, 0, 7000) == Prontidao::SemWifi, "sem Wi-Fi");
static_assert(avaliarProntidao(true, false, false, false, false, false, 0, 7000) == Prontidao::SemConfiguracao, "sem configuracao");
static_assert(avaliarProntidao(true, true, true, false, false, false, 0, 7000) == Prontidao::ServidorEmEspera, "telemetria em espera");
static_assert(avaliarProntidao(true, true, false, true, false, false, 0, 7000) == Prontidao::AposFalhaRfid, "espera apos falha do RFID");
static_assert(avaliarProntidao(true, true, false, false, true, false, 0, 7000) == Prontidao::TelemetriaPrimeiro, "telemetria tem prioridade");
static_assert(avaliarProntidao(true, true, false, false, false, true, 6999, 7000) == Prontidao::IntervaloMinimo, "6,999 s: cedo demais");
static_assert(avaliarProntidao(true, true, false, false, false, true, 7000, 7000) == Prontidao::Pronta, "7 s: pode");
static_assert(avaliarProntidao(true, true, false, false, false, false, 0, 7000) == Prontidao::Pronta, "nenhuma requisicao ainda: pode");
static_assert(avaliarProntidao(false, false, true, true, true, true, 0, 7000) == Prontidao::SemWifi, "sem Wi-Fi vence tudo");
static_assert(avaliarProntidao(true, true, true, true, true, true, 0, 7000) == Prontidao::ServidorEmEspera, "espera do servidor vence o resto");

}  // namespace ColetaRfidRegras
