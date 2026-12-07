# RenVia — Pinagem do ESP32

Fonte: `docs/hardware/RenVia_Relatorio_Hardware.pdf` (versão 3, 26/11/2026), seções 3, 4 e 5. Nenhum GPIO deste arquivo foi definido fora do relatório.

**Placa:** ESP32 de 38 pinos (pinos impressos como G4, G13 etc.), montada numa placa de expansão com bornes de parafuso. "Borne 13" = borne ligado ao pino G13. No PlatformIO: `board = esp32dev` ("Espressif ESP32 Dev Module", o mesmo alvo "ESP32 Dev Module" da Arduino IDE usado na bancada).

## Usados pelo firmware 0.2.0 (MVP + DS18B20 + OLED + LEDs de estado + RFID de diagnóstico)

| Componente | Terminal | GPIO | Alimentação | Tensão no pino | Função no firmware | Cuidados elétricos |
|---|---|---|---|---|---|---|
| HC-SR04 | TRIG (fio laranja) | **27** | módulo em **5 V** (Wago 5V) / GND | saída do ESP32, 3,3 V | Pulso de 10 µs que dispara a medição | Ligação direta: o HC-SR04 reconhece 3,3 V como nível alto. |
| HC-SR04 | ECHO (fio amarelo) | **34** | módulo em 5 V | ~3,3 V **depois do divisor** | Entrada: duração do eco (`pulseIn`, timeout de 25 ms) | **Divisor obrigatório**: 1 kΩ em série entre ECHO e o borne 34; 2 kΩ do lado do borne até o GND (fio marrom). O ECHO sai em 5 V e o GPIO34 aguenta 3,3 V. GPIO34 é **só entrada** e não tem pull-up/pull-down interno (o 2 kΩ define o nível). Ver análise abaixo. |
| LED vermelho | anodo (fio branco) | **4** | pino do ESP32 | 3,3 V | Estado **crítico** da lixeira (ocupação ≥ limiar crítico, alerta crítico aberto no Laravel) | Resistor de 330 Ω em série (~4 mA). Catodo no GND comum (fio preto). |
| LED verde | anodo (fio vermelho) | **17** | pino do ESP32 | 3,3 V | Estado **normal** da lixeira (nenhum alerta de nível aberto) | Resistor de 330 Ω em série. |
| LED amarelo | anodo (fio marrom) | **25** | pino do ESP32 | 3,3 V | Estado **atenção** da lixeira (alerta de atenção aberto, sem crítico) | Resistor de 330 Ω em série. |
| DS18B20 | DATA (amarelo) | **16** | módulo em **3V3** (vermelho) / GND (preto) | 3,3 V (linha com pull-up de 4,7 kΩ ao 3V3) | Temperatura (opcional): conversão não bloqueante a cada 10 s; `temperatura_c` só vai no JSON se a leitura for válida. | Pull-up de 4,7 kΩ entre DATA e **3V3** (no 5 V a linha chegaria ao ESP32 com 5 V). Sem o pull-up o sensor não é achado (o firmware avisa e segue só com distância). |
| OLED SSD1306 128×64 | SDA / SCL (azul / roxo) | **21 / 22** | módulo em **3V3** / GND | 3,3 V (I2C) | Tela (opcional): ocupação (do Laravel), temperatura, Wi-Fi e situação do envio. Só mostra valores já existentes. Atualiza no máximo 1×/s. | Relatório: endereço I2C **0x3C**. O firmware sonda 0x3C e 0x3D e usa o que responder (o endereço aparece no serial), então a tela ausente não trava nada. Se a imagem sair deslocada, o módulo pode ser SH1106 (ver README 8.6). Os pull-ups do I2C não estão documentados no relatório. |
| Servo da tampa | sinal (fio amarelo) | **13** | servo em **5 V** / GND, capacitor de 470–1000 µF ao lado | saída do ESP32, 3,3 V | **Não usado nesta etapa.** O firmware só põe o pino em nível baixo (sem pulsos: o servo não se move e a linha não flutua). | Nunca alimentar o servo pelo 3V3 (derruba o regulador e reinicia o ESP32). |
| RC522 (RFID) | SDA(SS) / RST (cinza / laranja) | **5 / 14** | módulo em **3V3** / GND | 3,3 V (SPI) | Leitor **opcional, só diagnóstico**: o UID de um cartão aparece no serial. Nada é enviado, enfileirado ou guardado. | **Nunca no 5 V** (queima). IRQ (amarelo) não ligado, ponta isolada. Módulo clone (versão **0x82** no relatório; o firmware não compara com lista de versões). **GPIO5 é pino de inicialização** (strapping): só muda o timing de um modo SDIO que o projeto não usa, não impede o boot, mas não deve ser forçado a nível baixo por fio externo. **GPIO14** emite um pulso no boot (o RST do módulo é reiniciado de qualquer jeito). Sem o módulo o firmware segue normalmente. |
| RC522 (RFID) | SCK / MOSI / MISO (roxo / azul / verde) | **18 / 23 / 19** | 3V3 | 3,3 V (SPI) | Barramento SPI (VSPI): os pinos padrão do ESP32, os mesmos do objeto `SPI` da biblioteca. | Sem outro dispositivo no SPI. Os pinos não colidem com nenhum outro módulo (`static_assert` em `config.h`). |

## Ligados na placa, mas NÃO usados pelo firmware 0.2.0

O firmware não configura estes pinos (ficam como entrada, o padrão do ESP32). As ligações físicas continuam como estão.

| Componente | Terminal | GPIO | Alimentação | Observações do relatório |
|---|---|---|---|---|
| PIR | OUT (preto) | 26 | **5 V** (vermelho) / GND (laranja) | Ativo em nível alto; 60 s de aquecimento. Instável em 3,3 V. |
| HX711 | SCK / DT (amarelo / marrom) | 33 / 32 | **3V3** (branco) / GND (verde) | Cores trocadas na bancada. Calibração pendente. |

## Pinos a evitar

- **Não ligar nada** em TXD, RXD (comunicação com o computador), CMD, CLK, SD0, SD1, SD2, SD3 (memória interna; travam a placa).
- Evitar 0, 2, 12 e 15 (pinos de inicialização). O **12** é o mais perigoso (um nível alto no boot muda a tensão da flash e trava a placa). Dois pinos em uso pedem atenção, sem serem proibidos: **GPIO5** (RC522 SS, strapping de timing SDIO) e **GPIO14** (RC522 RST, pulso no boot). `config.h` recusa compilar se um pino do RFID cair nesta lista ou colidir com outro módulo.
- 34 e 35 são do ADC1 e **só entrada**; funcionam com Wi-Fi ligado. O 35 ficou livre (o potenciômetro foi removido).

## Alimentação (relatório, seção 3)

- Uma fonte só: carregador de **5 V e pelo menos 2 A**, pela USB do ESP32. A placa entrega 5 V e 3,3 V nos bornes; os Wagos distribuem.
- **5 V:** servo, HC-SR04, PIR (e o + do capacitor). **3,3 V:** OLED, RC522, HX711, DS18B20 e o pull-up.
- A USB do computador serve para gravar e ver o serial; **testes longos no carregador de 2 A**.
- **Carregador e USB do computador nunca ligados ao mesmo tempo**: o diodo de proteção entre a USB e o pino 5V da placa não foi confirmado.
- **Nunca ligar, soltar ou trocar fios e módulos com o ESP32 energizado** (USB ou carregador conectado). Desenergize primeiro, mexa na fiação e só então religue; um fio solto ou em curto com a placa ligada pode danificar GPIOs e módulos.

## Análise do divisor do ECHO (HC-SR04 → GPIO34)

```
ECHO (0 / 5 V) ──[ 1 kΩ ]──┬── GPIO34
                           │
                        [ 2 kΩ ]
                           │
                          GND
```

- Nível alto no pino: 5 V × 2 kΩ / (1 kΩ + 2 kΩ) = **3,33 V**. O ESP32 reconhece nível alto a partir de 0,75 × 3,3 V ≈ 2,5 V e o limite absoluto da entrada é 3,3 V + 0,3 V = 3,6 V: **adequado**, com ~0,27 V de folga no caso típico.
- Pior caso de tolerância (resistores de 5 % no extremo desfavorável e 5,25 V na USB) chega perto de 3,6 V. Mesmo assim a corrente fica limitada pelo 1 kΩ em série a uma fração de miliampere. **Não é preciso mudar o circuito**; se quiserem conferir, meçam os dois resistores com o multímetro antes de soldar definitivamente.
- Nível baixo: 0 V. A carga no ECHO é de 3 kΩ (~1,7 mA em 5 V), aceitável para a saída do módulo.
- **Pendência do relatório (seção 6):** confirmar o ultrassom na base com o divisor **soldado** (régua a 10, 20 e 30 cm). O comando `m` do monitor serial serve para isso (README, roteiro de validação).

## Divergência corrigida

O `main.cpp` anterior (projeto PlatformIO inicial, com OLED: `Wire.begin(21, 22)`, SSD1306 em 0x3C, Adafruit SSD1306/GFX) usava TRIG no GPIO18 e ECHO no GPIO19. Esses pinos são SCK e MISO do RC522 na pinagem final. O firmware (desde a 0.1.0) usa a pinagem do relatório (TRIG 27, ECHO 34).
