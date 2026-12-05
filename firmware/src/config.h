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
