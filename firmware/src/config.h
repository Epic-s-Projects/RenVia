#pragma once

// Configuração FIXA do firmware: pinos, tempos e limites. Nada aqui é segredo.
// Credenciais e endereço da API ficam em secrets.h (fora do Git).
//
// Fontes:
//   - Pinos: docs/hardware/RenVia_Relatorio_Hardware.pdf, seção 4 (ligações finais).
//   - HC-SR04: relatório, seção 5, e sketch 06_hcsr04.
//   - API: docs/api/contrato-telemetria.md (§4.2, §4.3, §5, §7, §8, §12).

#include <stdint.h>

// ---------------------------------------------------------------- versão
// Enviada no campo "firmware" do envelope (contrato §5.1: string de 1 a 32 caracteres).
#define FIRMWARE_VERSAO "0.2.0"  // 0.2.0: integração do DS18B20 (temperatura_c opcional)

// ---------------------------------------------------------------- modo diagnóstico HTTP
// true  = o firmware NUNCA faz POST (telemetria nem eventos): a fila de leituras só enche e
//         nada sai dela. Só o comando serial "h" (GET /api/v1/health, sem token e sem gravar
//         nada) fala com o Laravel. Use para validar rede/IP/porta sem tocar no banco.
// false = operação normal (telemetria enviada em lotes, README).
// Para sair do modo diagnóstico: troque para false, recompile e grave de novo.
constexpr bool MODO_DIAGNOSTICO_HTTP = false;

// Comando "d" (só no modo diagnóstico): GET /api/v1/dispositivo com o token do secrets.h.
// Valores que a bancada ESPERA na resposta (não são segredo; contrato-telemetria §1.1).
// Se o token for de outro dispositivo/lixeira, o diagnóstico avisa que NÃO confere.
#define DIAGNOSTICO_DISPOSITIVO_ESPERADO "ESP32-001"
#define DIAGNOSTICO_LIXEIRA_ESPERADA "REN-001"
#define DIAGNOSTICO_TIPO_ESPERADO "real"

// ---------------------------------------------------------------- pinos (PINOUT.md)
constexpr uint8_t PINO_TRIG = 27;          // HC-SR04 TRIG, ligação direta
constexpr uint8_t PINO_ECHO = 34;          // HC-SR04 ECHO, via divisor 1 kΩ / 2 kΩ (só entrada)
// LEDs de ESTADO DA LIXEIRA (estado_ocupacao.h): verde = normal, amarelo = atenção, vermelho = crítico.
// Um por vez; todos apagados quando o estado é desconhecido ou expirou. NÃO indicam Wi-Fi nem envio (OLED e serial).
constexpr uint8_t PINO_LED_VERMELHO = 4;   // resistor de 330 Ω
constexpr uint8_t PINO_LED_VERDE = 17;     // resistor de 330 Ω
constexpr uint8_t PINO_LED_AMARELO = 25;   // resistor de 330 Ω
// Servo da tampa: NÃO é usado nesta etapa. O pino é mantido em nível baixo, sem pulsos,
// para a linha de sinal não ficar flutuando (o servo sem pulso fica parado).
constexpr uint8_t PINO_SERVO = 13;
// DS18B20 (temperatura): DATA no GPIO16, sensor em 3,3 V, pull-up de 4,7 kΩ entre DATA e 3V3.
// Nunca ligar o sensor ou o pull-up ao 5 V: a linha chegaria ao ESP32 com 5 V (PINOUT.md).
constexpr uint8_t PINO_DS18B20 = 16;
// OLED I2C (tela_oled): SDA no GPIO21 e SCL no GPIO22 (os pinos I2C padrão do ESP32 DevKit),
// módulo em 3,3 V e GND comum. Pull-ups do I2C: módulos SSD1306 costumam trazê-los, mas o relatório
// de hardware não confirma isso (o Wire também liga os pull-ups internos do ESP32).
constexpr uint8_t PINO_OLED_SDA = 21;
constexpr uint8_t PINO_OLED_SCL = 22;
// Leitor RFID MFRC522 (leitor_rfid), SPI (VSPI, os pinos padrão do ESP32). Módulo em 3V3, NUNCA em 5 V (queima).
// IRQ não ligado. Pinos conferidos por static_assert mais abaixo.
constexpr uint8_t PINO_RFID_SS = 5;     // SDA(SS) do módulo. GPIO5 é pino de inicialização (strapping): ver PINOUT.md
constexpr uint8_t PINO_RFID_RST = 14;   // RST do módulo. GPIO14 emite um pulso no boot: o chip é reiniciado de qualquer jeito
constexpr uint8_t PINO_RFID_SCK = 18;
constexpr uint8_t PINO_RFID_MISO = 19;
constexpr uint8_t PINO_RFID_MOSI = 23;

// ---------------------------------------------------------------- RFID MFRC522 (leitor_rfid)
// O leitor só LÊ o cartão e mostra o UID no serial. O envio do UID ao Laravel (evento rfid_lido) é decidido pela
// COLETA POR RFID logo abaixo (RFID_COLETA_HABILITADA, hoje true).
// false = o leitor nem é iniciado (os pinos continuam livres, sem uso).
constexpr bool RFID_HABILITADO = true;
// De quanto em quanto tempo se procura um cartão novo. Sem cartão, cada teste leva até ~25 ms (o chip espera a
// resposta), então 250 ms deixa o loop() livre por ~90 % do tempo e ainda reage em menos de meio segundo.
constexpr uint32_t INTERVALO_RFID_MS = 250;
// Com o leitor presente, a cada tanto se confere que o chip ainda responde (leitura de um registrador).
constexpr uint32_t INTERVALO_CHECAGEM_RFID_MS = 5000;
constexpr uint8_t FALHAS_RFID_PARA_PERDER = 3;
// Leitor ausente (módulo desligado, fio solto): nova tentativa a cada tanto. Cada tentativa custa até ~150 ms.
constexpr uint32_t INTERVALO_REDETECCAO_RFID_MS = 30000;

// ---------------------------------------------------------------- COLETA POR RFID (coleta_rfid)
// VALOR ATUAL: true (ligada desde o commit b8be1c6; validada em placa em 06/12/2026).
// false = o RFID só LÊ e mostra o UID no monitor serial: NENHUM POST de evento RFID é feito,
//         o endereço /api/v1/eventos nem é montado e o código de envio fica fora do binário.
// true  = um cartão lido vira UM evento `rfid_lido` (POST /api/v1/eventos, mesmo token da telemetria) e o Laravel
//         decide se registra a coleta (cartão cadastrado em usuário ativo da organização da lixeira, janela de 60 s,
//         regras de leitura). O firmware mostra o resultado REAL do servidor (coleta.resultado) na OLED e no serial.
// Com true, a API apontada em secrets.h recebe coletas REAIS (coleta não tem DELETE). Para desligar: troque para
// false, recompile e grave de novo (firmware/README.md §8.8).
// O UID NÃO é autenticação: é um número de série copiável. Só vale com o RFID_HABILITADO ligado e fora do
// MODO_DIAGNOSTICO_HTTP (que nunca faz POST).
constexpr bool RFID_COLETA_HABILITADA = true;
static_assert(!RFID_COLETA_HABILITADA || RFID_HABILITADO, "coleta por RFID exige o leitor habilitado (RFID_HABILITADO)");
// Mesmo cartão lido de novo dentro desta janela NÃO gera outro envio (o leitor já ignora o cartão parado no campo; isto
// cobre tirar e pôr de volta). A janela de 60 s por lixeira do servidor é a segunda barreira (resposta "duplicada").
constexpr uint32_t ANTIREPETICAO_RFID_MS = 10000;
// Um cartão lido espera no máximo isto por uma brecha para ser enviado (Wi-Fi, espera da telemetria, fila a enviar,
// intervalo mínimo). Passado o prazo ele é DESCARTADO e a pessoa aproxima de novo: nunca se envia uma leitura velha.
constexpr uint32_t VALIDADE_CARTAO_PENDENTE_MS = 20000;
// Depois de uma tentativa que falhou (timeout, 5xx, resposta inesperada, 429, 401/403/409, 4xx) o RFID espera isto antes
// de tentar de novo. Eventos não têm idempotência: NUNCA há reenvio automático; esta espera só vale para um cartão novo.
constexpr uint32_t ESPERA_APOS_FALHA_RFID_MS = 15000;
// Limites do POST de evento, mais curtos que os da telemetria: o loop() fica parado durante a requisição. Pior caso
// 3 s + 6 s = 9 s (a telemetria chega a 5 s + 10 s).
constexpr uint16_t TIMEOUT_CONEXAO_EVENTO_MS = 3000;
constexpr uint16_t TIMEOUT_HTTP_EVENTO_MS = 6000;
// Aviso temporário na OLED depois de uma tentativa (substitui as linhas de Wi-Fi e envio; não mostra UID nem dado pessoal).
constexpr uint32_t DURACAO_AVISO_OLED_MS = 5000;
// O aviso "Enviando..." só precisa durar o POST.
constexpr uint32_t DURACAO_AVISO_ENVIANDO_OLED_MS = 3000;

// ---------------------------------------------------------------- conferência dos pinos (compilação)
// Se alguém trocar um GPIO e criar colisão com outro módulo, ou usar um pino que não serve ao SPI, o firmware NÃO
// COMPILA. Pinos de módulos ligados na placa mas ainda fora do firmware (PINOUT.md) entram como números.
constexpr bool pinoReservadoDoChip(uint8_t p) {
  // 0, 2, 12, 15: inicialização (12 define a tensão da flash); 1 e 3: serial USB; 6 a 11: flash interna.
  return p == 0 || p == 1 || p == 2 || p == 3 || (p >= 6 && p <= 12) || p == 15;
}
constexpr bool pinoDiferenteDe(uint8_t p, uint8_t a, uint8_t b, uint8_t c, uint8_t d) {
  return p != a && p != b && p != c && p != d;
}
constexpr bool pinoRfidLivre(uint8_t p) {
  // contra todos os pinos já usados pelo firmware (HC-SR04, LEDs, servo, DS18B20, OLED) e os ligados na placa
  // sem uso no firmware (PIR 26, HX711 33 e 32)
  return !pinoReservadoDoChip(p) && pinoDiferenteDe(p, PINO_TRIG, PINO_ECHO, PINO_LED_VERMELHO, PINO_LED_VERDE) &&
         pinoDiferenteDe(p, PINO_LED_AMARELO, PINO_SERVO, PINO_DS18B20, PINO_OLED_SDA) &&
         pinoDiferenteDe(p, PINO_OLED_SCL, 26, 33, 32);
}
static_assert(pinoRfidLivre(PINO_RFID_SS), "RFID SS colide com outro modulo ou usa pino reservado do chip");
static_assert(pinoRfidLivre(PINO_RFID_RST), "RFID RST colide com outro modulo ou usa pino reservado do chip");
static_assert(pinoRfidLivre(PINO_RFID_SCK), "RFID SCK colide com outro modulo ou usa pino reservado do chip");
static_assert(pinoRfidLivre(PINO_RFID_MISO), "RFID MISO colide com outro modulo ou usa pino reservado do chip");
static_assert(pinoRfidLivre(PINO_RFID_MOSI), "RFID MOSI colide com outro modulo ou usa pino reservado do chip");
static_assert(PINO_RFID_SS != PINO_RFID_RST && PINO_RFID_SS != PINO_RFID_SCK && PINO_RFID_SS != PINO_RFID_MISO &&
                  PINO_RFID_SS != PINO_RFID_MOSI && PINO_RFID_RST != PINO_RFID_SCK &&
                  PINO_RFID_RST != PINO_RFID_MISO && PINO_RFID_RST != PINO_RFID_MOSI &&
                  PINO_RFID_SCK != PINO_RFID_MISO && PINO_RFID_SCK != PINO_RFID_MOSI &&
                  PINO_RFID_MISO != PINO_RFID_MOSI,
              "dois sinais do RFID no mesmo pino");
// Saídas (SS, RST, SCK, MOSI) não podem estar nos pinos 34 a 39 (só entrada). MISO é entrada e serve qualquer um.
static_assert(PINO_RFID_SS < 34 && PINO_RFID_RST < 34 && PINO_RFID_SCK < 34 && PINO_RFID_MOSI < 34,
              "saida do RFID em pino que so aceita entrada (34 a 39)");
// O objeto SPI (VSPI) da biblioteca usa estes pinos por padrão; o firmware os passa explicitamente.
static_assert(PINO_RFID_SCK == 18 && PINO_RFID_MISO == 19 && PINO_RFID_MOSI == 23 && PINO_RFID_SS == 5,
              "pinagem do RFID diferente da definida no relatorio de hardware (PINOUT.md)");

// ---------------------------------------------------------------- DS18B20 (sensor_temperatura)
// A leitura é uma máquina de estados NÃO bloqueante: a conversão (750 ms em 12 bits) roda no
// próprio sensor enquanto o loop() segue medindo distância, enviando e piscando LEDs.
constexpr uint8_t RESOLUCAO_DS18B20_BITS = 12;  // 0,0625 °C por passo; conversão de até 750 ms
constexpr uint32_t MARGEM_CONVERSAO_DS18B20_MS = 50;  // folga sobre os 750 ms do datasheet
// De quanto em quanto tempo uma conversão nova começa (independe do intervalo de envio).
constexpr uint32_t INTERVALO_TEMPERATURA_MS = 10000;
// Uma leitura mais velha que isto NÃO acompanha a medição de distância (vira "sem temperatura").
// 3 conversões seguidas perdidas (por exemplo, durante um envio HTTP longo) ainda são toleradas.
constexpr uint32_t IDADE_MAXIMA_TEMPERATURA_MS = 30000;
// Leituras inválidas seguidas (CRC ruim, −127, 85,0, fora da faixa) até dar o sensor por
// ausente e voltar a procurá-lo no barramento.
constexpr uint8_t FALHAS_TEMPERATURA_PARA_REDETECTAR = 3;
// Sensor ausente: nova procura a cada tanto (custa ~1 ms sem sensor; o fio pode ter só soltado).
constexpr uint32_t INTERVALO_REDETECCAO_TEMPERATURA_MS = 30000;

// ---------------------------------------------------------------- HC-SR04 (sketch 06)
constexpr uint8_t DISPAROS_POR_MEDICAO = 5;        // disparos por ciclo
constexpr uint8_t AMOSTRAS_VALIDAS_MINIMAS = 3;    // menos que isso: medição descartada
constexpr uint32_t TIMEOUT_ECO_US = 25000;         // 25 ms (~4,3 m ida e volta)
constexpr uint32_t INTERVALO_ENTRE_DISPAROS_MS = 60;  // o HC-SR04 pede >= 60 ms

// ---------------------------------------------------------------- ciclo de medição
// Padrão local até a API informar configuracao.intervalo_envio_s (contrato §5.6).
// 900 s é o padrão de lixeiras.intervalo_envio_s no banco.
constexpr uint32_t INTERVALO_PADRAO_S = 900;
// Contrato §5.6: ignorar valores da API abaixo de 10 s.
constexpr uint32_t INTERVALO_MINIMO_ACEITO_S = 10;
// A primeira medição do boot espera o Wi-Fi (para ter RSSI real) por no máximo este tempo.
constexpr uint32_t ESPERA_WIFI_PRIMEIRA_MEDICAO_MS = 20000;

// RSSI de uma leitura feita SEM conexão Wi-Fi (store-and-forward).
// O contrato exige "rssi" em toda leitura (−127 a 0) e não define o valor quando não há
// conexão no momento da medição. −127 é o piso da faixa e nunca ocorre com a placa conectada
// (a bancada mediu de −40 a −49 dBm), então marca a leitura como "medida sem Wi-Fi" sem
// parecer um sinal real. DECISÃO PROVISÓRIA, registrada no README (Limitações).
constexpr int16_t RSSI_SEM_CONEXAO = -127;

// ---------------------------------------------------------------- fila (store-and-forward)
// Buffer em RAM; ao encher, descarta a leitura MAIS ANTIGA (contrato §12).
// 200 leituras = ~50 h no intervalo de 900 s, ~100 min no de 30 s. ~5 KB de RAM.
constexpr uint16_t CAPACIDADE_FILA = 200;
// Itens por requisição: o contrato aceita 1 a 50. Cada item do firmware tem ~110 bytes,
// então 50 itens ficam em ~6 KB, longe do limite de 16384 bytes do corpo.
constexpr uint8_t TAMANHO_MAXIMO_LOTE = 50;
constexpr uint16_t TAMANHO_MAXIMO_CORPO = 16384;  // contrato §4.3

// ---------------------------------------------------------------- HTTP
constexpr uint16_t TIMEOUT_CONEXAO_MS = 5000;
constexpr uint16_t TIMEOUT_HTTP_MS = 10000;  // contrato §4.3: 10 s sugeridos
// Rate limit do servidor: 10 requisições/min por dispositivo (contrato §4.3), balde
// compartilhado com /eventos. 7 s entre envios = no máximo 9 por minuto.
constexpr uint32_t INTERVALO_MINIMO_ENTRE_ENVIOS_MS = 7000;
// Telemetria e evento RFID dividem o mesmo balde: 7 s entre QUAISQUER duas requisições dá no máximo 9 por minuto
// (60 s ÷ 7 s), sempre abaixo do limite de 10 do servidor.
static_assert(INTERVALO_MINIMO_ENTRE_ENVIOS_MS * 10UL > 60000UL, "o intervalo minimo precisa manter < 10 requisicoes por minuto");
static_assert(VALIDADE_CARTAO_PENDENTE_MS >= 2 * INTERVALO_MINIMO_ENTRE_ENVIOS_MS,
              "o cartao pendente precisa durar mais que o intervalo minimo entre requisicoes");
static_assert(ANTIREPETICAO_RFID_MS >= INTERVALO_MINIMO_ENTRE_ENVIOS_MS, "antirrepeticao menor que o intervalo minimo nao protege nada");
static_assert(ESPERA_APOS_FALHA_RFID_MS >= INTERVALO_MINIMO_ENTRE_ENVIOS_MS, "a espera apos falha nao pode ser menor que o intervalo minimo");

// Esperas por tipo de resposta (contrato §4.2 e §12).
constexpr uint32_t ESPERA_NAO_AUTORIZADO_MS = 60UL * 60UL * 1000UL;  // 401/403: ~1 h
constexpr uint32_t ESPERA_SEM_INSTALACAO_MS = 15UL * 60UL * 1000UL;  // 409: ~15 min
constexpr uint32_t ESPERA_ERRO_CONFIGURACAO_MS = 15UL * 60UL * 1000UL;  // 404/405/415
constexpr uint32_t ESPERA_429_PADRAO_MS = 60UL * 1000UL;  // 429 sem Retry-After
constexpr uint32_t ESPERA_TEMPORARIA_INICIAL_MS = 5000;   // 5xx/timeout: 5, 10, 20 s...
constexpr uint32_t ESPERA_CORPO_INVALIDO_MS = 60UL * 1000UL;  // 400/422 antes de tentar de novo
// 400/422: o contrato manda não reenviar o mesmo corpo em laço e descartar o lote
// depois de algumas tentativas.
constexpr uint8_t TENTATIVAS_CORPO_INVALIDO = 3;

// ---------------------------------------------------------------- Wi-Fi e serial
constexpr uint32_t INTERVALO_VERIFICA_WIFI_MS = 1000;
// Sem conexão por este tempo: força uma nova tentativa (além do auto-reconnect do core).
constexpr uint32_t ESPERA_RECONEXAO_WIFI_MS = 30000;
constexpr uint32_t INTERVALO_STATUS_MS = 10000;  // linha de status no monitor serial
constexpr uint32_t VELOCIDADE_SERIAL = 115200;

// ---------------------------------------------------------------- LEDs de estado (estado_ocupacao.h)
// O estado confirmado pelo Laravel (campo lixeira.estado da resposta de telemetria) vale FATOR x o intervalo de
// envio atual (3 x 30 s = 90 s no bancada). Sem nova confirmação nesse prazo, os LEDs apagam: um verde antigo
// não pode ficar aceso com Wi-Fi caído, sensor sem leitura ou API fora do ar. Mesmo fator do online/offline do backend.
constexpr uint8_t FATOR_EXPIRACAO_ESTADO = 3;
// Autoteste do comando serial "l": cada LED (verde, amarelo, vermelho) fica aceso este tempo.
constexpr uint32_t PASSO_AUTOTESTE_LEDS_MS = 2000;

// ---------------------------------------------------------------- OLED (tela_oled)
// A tela é OPCIONAL: sem ela (ausente, solta ou muda) o firmware mede e envia normalmente.
// Controlador: SSD1306 128x64 (o mesmo do firmware antigo da bancada, commit d096c35).
constexpr uint8_t LARGURA_OLED = 128;
constexpr uint8_t ALTURA_OLED = 64;
// Módulos SSD1306 vêm em 0x3C ou 0x3D. A inicialização sonda os dois (0x3C primeiro) e usa o
// que responder; o endereço escolhido aparece no monitor serial.
constexpr uint8_t ENDERECO_OLED_PRINCIPAL = 0x3C;
constexpr uint8_t ENDERECO_OLED_ALTERNATIVO = 0x3D;
// Texto fixo do cabeçalho: identifica ESTA caixa montada (rótulo físico, não vem do servidor).
// Se o ESP32 for instalado em outra lixeira, mude aqui.
#define OLED_IDENTIFICACAO "REN-001"
// A tela é redesenhada no máximo a cada tanto (um quadro leva ~30 ms de I2C a 400 kHz) e só se
// o conteúdo mudou; mesmo sem mudança, um quadro novo a cada REDESENHO_FORCADO_OLED_MS.
constexpr uint32_t INTERVALO_OLED_MS = 1000;
constexpr uint32_t REDESENHO_FORCADO_OLED_MS = 10000;
// A abertura (nome, versão e moldura nas 4 bordas) fica este tempo na tela antes do painel.
constexpr uint32_t ABERTURA_OLED_MS = 3000;
// Tela dada como perdida após este número de quadros seguidos sem ACK; depois disso, uma nova
// sondagem a cada INTERVALO_REDETECCAO_OLED_MS (cabo solto, tela ligada depois do boot...).
constexpr uint8_t FALHAS_OLED_PARA_PERDER = 3;
constexpr uint32_t INTERVALO_REDETECCAO_OLED_MS = 30000;
// Tempo máximo de espera do barramento por transferência. O padrão do core é 50 ms: com SDA
// travada em nível baixo, cada byte custaria isso. 20 ms limita o estrago.
constexpr uint16_t TIMEOUT_I2C_MS = 20;
