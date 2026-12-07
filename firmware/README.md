# RenVia — Firmware do ESP32 (MVP)

Firmware 0.2.0 da lixeira RenVia: mede a distância até o lixo com o **HC-SR04**, lê a temperatura com o **DS18B20** (opcional) e envia as medições **brutas** para a API Laravel pelo Wi-Fi.

```
HC-SR04 → ESP32 → Wi-Fi → POST /api/v1/telemetria → Laravel → PostgreSQL → React (dashboard)
```

O ESP32 **não calcula ocupação**: o Laravel calcula `ocupacao_pct`, estado e alertas a partir de `distancia_mm` e da geometria da lixeira (contrato §9).

**Fora desta etapa:** servo, PIR, HX711 (peso) e os eventos `boot`, `erro_sensor` e `wifi_reconectado` (o único evento enviado é o `rfid_lido`, e **só** com a coleta por RFID ligada). O leitor RFID (seção 8.7) **mostra o UID no serial**; a coleta por RFID (seção 8.8) está **LIGADA** no código atual (`RFID_COLETA_HABILITADA = true` em `config.h`): um cartão lido vira um evento `rfid_lido` e o Laravel decide se registra a coleta. Com a flag em `false` o RFID só lê e mostra o UID. A temperatura (DS18B20, seção 8.5) é **opcional**: sem sensor ou com leitura inválida, a leitura sai só com a distância. A tela OLED (seção 8.6) também é **opcional** e só mostra valores que o firmware já tem; sem ela nada muda.

Contrato seguido: [`docs/api/contrato-telemetria.md`](../docs/api/contrato-telemetria.md). Pinagem: [`PINOUT.md`](PINOUT.md).

---

## 1. Estrutura

```
firmware/
├── platformio.ini            placa, versões fixadas, porta serial
├── PINOUT.md                 pinagem definitiva e cuidados elétricos
├── README.md
├── .gitignore                ignora .pio/ e src/secrets.h
└── src/
    ├── main.cpp              setup/loop e as tarefas (Wi-Fi, medição, envio, LEDs, status, comandos)
    ├── config.h              pinos, tempos e limites (nada secreto)
    ├── contador_boot.*       boot_count persistente na NVS (Preferences)
    ├── sensor_distancia.*    HC-SR04: 5 disparos, mediana, conversão para mm
    ├── sensor_temperatura.*  DS18B20: máquina de estados não bloqueante (GPIO16)
    ├── temperatura_regras.h  validação pura da temperatura (85,0, −127, faixa), conferida por static_assert
    ├── tela_oled.*           OLED SSD1306 I2C (GPIO21/22), opcional: só mostra valores já existentes
    ├── leitor_rfid.*         MFRC522 (SPI), opcional: UID no serial e entrega do cartão lido
    ├── rfid_regras.h         regras puras do RFID (versão plausível, UID em hexadecimal), conferidas por static_assert
    ├── coleta_rfid.*         coleta por RFID (ligada em config.h): cartão -> UM evento rfid_lido, com antirrepetição e resultado real na OLED
    ├── coleta_rfid_regras.h  regras puras da coleta (interpretar coleta.resultado, antirrepetição, prontidão, textos), conferidas por static_assert
    ├── estado_ocupacao.h     LEDs de estado da lixeira: interpretação de `lixeira.estado`, expiração e autoteste, conferidos por static_assert
    ├── fila_leituras.*       buffer em RAM (store-and-forward)
    ├── cliente_api.*         HTTP/JSON: monta o lote, envia, interpreta a resposta
    ├── secrets.h.example     modelo de credenciais (versionado, só placeholders)
    └── secrets.h             credenciais reais (LOCAL, fora do Git)
```

Os módulos separados permitem acrescentar os outros sensores depois (cada um vira um módulo e campos opcionais da leitura) sem mexer na NVS, na fila nem no HTTP.

## 2. Versões

| Item | Versão | Observação |
|---|---|---|
| PlatformIO Core | 6.2.0 | extensão PlatformIO IDE do VS Code |
| Plataforma | `platformio/espressif32@7.1.3` | fixada; core Arduino-ESP32 2.0.17 |
| Placa | `esp32dev` | "Espressif ESP32 Dev Module" = "ESP32 Dev Module" da Arduino IDE |
| ArduinoJson | `bblanchon/ArduinoJson@7.4.2` | montar o JSON e ler a resposta |
| OneWire | `paulstoffregen/OneWire@2.3.8` | protocolo 1-Wire do DS18B20 |
| DallasTemperature | `milesburton/DallasTemperature@4.0.6` | comandos e leitura (com CRC) do DS18B20 |
| Adafruit SSD1306 | `adafruit/Adafruit SSD1306@2.5.17` | driver da OLED (a mesma biblioteca do firmware antigo da bancada, `d096c35`) |
| Adafruit GFX | `adafruit/Adafruit GFX Library@1.12.6` | texto e linhas na OLED (a 2.0.0 é um major recente: não usada) |
| MFRC522 | `miguelbalboa/MFRC522@1.4.12` | leitor RFID por SPI (a mesma biblioteca "MFRC522" dos sketches de bancada 04 e 09; a 1.4.12 é a mais recente e declara compatibilidade com `espressif32`) |
| Adafruit BusIO | `adafruit/Adafruit BusIO@1.17.4` | dependência I2C das duas acima |

Wi-Fi, HTTPClient e Preferences (NVS) já vêm no core. Uso de memória (compilação da 0.2.0 com OLED): RAM 15,8 % (51.884 B), flash 67,2 % (880.481 B; compilação de 07/12/2026, com os LEDs de estado, o autoteste, o RFID e a coleta por RFID ligada). Sem a OLED eram 15,6 % (51.060 B) e 63,4 % (830.773 B): a tela custa ~600 B de RAM estática e ~32,6 KB de flash. O buffer de vídeo (1 KB) só é alocado no heap se a tela for encontrada.

## 3. Configurar `src/secrets.h`

```bash
cp src/secrets.h.example src/secrets.h    # e preencha
```

| Constante | O que é |
|---|---|
| `WIFI_SSID`, `WIFI_SENHA` | Rede **2,4 GHz** (o ESP32 não conecta em 5 GHz). |
| `API_URL_BASE` | `http://<IP do computador>:8000`, sem barra no final. Só `http://` (HTTPS fica para depois, contrato §15.5). |
| `DISPOSITIVO_TOKEN` | Token do dispositivo **real**, `<id>.<segredo de 43 caracteres>`. Aparece uma única vez, ao criar o dispositivo real no dashboard ou ao rotacioná-lo (Dispositivos → Rotacionar token…). O do ESP32-001 do seed de desenvolvimento está em `backend/storage/app/private/seed-tokens.txt` (fora do Git). |

**O IP muda de rede para rede.** Antes de gravar, confira no computador que roda a API:

```powershell
ipconfig     # adaptador "Wi-Fi" > Endereço IPv4 (ex.: 192.168.2.166)
```

Em 27/11/2026 o IP desta máquina era `192.168.2.166` (o `10.24.99.215` usado antes não vale mais). ESP32 e computador precisam estar **na mesma rede**. Se trocar o IP, regrave o firmware.

Na gravação, o firmware confere o formato do token e da URL e mostra `token: formato ok` ou `INVALIDO` no serial, **sem imprimir o token nem a senha do Wi-Fi**.

## 4. Deixar a API acessível ao ESP32

O `php artisan serve` padrão só escuta em `127.0.0.1`: o ESP32 não alcança. Suba a API escutando em todas as interfaces:

```powershell
cd backend
php artisan serve --host=0.0.0.0 --port=8000
```

- O dashboard continua funcionando em `http://localhost:5173` (o proxy do Vite fala com `127.0.0.1:8000`, que também é atendido).
- **Firewall do Windows:** na primeira vez o Windows pergunta se libera o `php.exe`; aceite para **rede privada**. Ou crie a regra (PowerShell como administrador): `New-NetFirewallRule -DisplayName "RenVia API 8000" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private`. A rede Wi-Fi precisa estar como **Privada** no Windows.
- Teste do celular na mesma rede: `http://<IP>:8000/api/v1/health` deve responder `{"status":"ok"}`.

> **ATENÇÃO:** a API grava no banco do `backend/.env` (hoje `DB_DATABASE=renvia`, o banco principal). Com a API no ar e o firmware gravado com um token válido, **cada leitura vira uma linha em `leituras`** e o `ultimo_contato_em` do dispositivo é atualizado.

## 5. Compilar e gravar

**VS Code:** abra a pasta `firmware/` (não a raiz do repositório) com a extensão PlatformIO IDE. Barra inferior: ✓ compila, → grava, 🔌 abre o monitor serial.

**Terminal:**

```powershell
cd firmware
pio run                         # compila
pio run -t upload               # grava (detecta a porta sozinho)
pio run -t upload --upload-port COM5   # se houver mais de uma porta
pio device monitor              # monitor serial, 115200
```

(Se `pio` não estiver no PATH: `%USERPROFILE%\.platformio\penv\Scripts\pio.exe`.)

- Se a gravação parar em `Connecting...`, segure o botão **BOOT** da placa até começar.
- Gravar pelo **cabo USB do computador**. **Nunca** com o carregador ligado ao mesmo tempo (PINOUT.md, Alimentação).
- Feche o monitor serial antes de gravar (ele ocupa a porta).

### ⚠ Nunca apagar a flash inteira

`pio run -t erase`, "Erase Flash" do PlatformIO ou **"Erase All Flash Before Sketch Upload: Enabled"** na Arduino IDE apagam a **NVS**. O `boot_count` volta a 1 e as leituras novas colidem com as antigas da mesma instalação: o servidor as descarta como `duplicada`, **em silêncio** (contrato §8, regra 4). O upload normal (`pio run -t upload`) **não** apaga a NVS. Gravar os sketches de bancada (01 a 09) pela Arduino IDE também não, desde que essa opção continue **Disabled**.

## 6. Monitor serial

Boot típico:

```
RenVia firmware 0.1.0 | reset: POWERON (ligou agora)
[BOOT] boot_count=4 (gravado e conferido na NVS); sequencia recomeca em 0
[CONFIG] API: http://192.168.2.166:8000/api/v1/telemetria | dispositivo id: 1 | token: formato ok
[WIFI] conectando em "MinhaRede"...
[WIFI] conectado | IP 192.168.2.57 | RSSI -45 dBm
[MEDICAO] boot=4 seq=0 distancia=238 mm (amostras 5/5) rssi=-45 -> fila=1
[ENVIO] 1 leituras (151 bytes) -> HTTP 200 (processada)
[CONFIG] intervalo de envio: 900 s -> 30 s (configuracao da lixeira)
```

Linha de status a cada 10 s:

```
[STATUS 120s] boot=4 seq=4 fila=0 dist=238 mm rssi=-46 wifi=OK 192.168.2.57 oled=ok rfid=ok nivel=normal(12s) | envio=OK (200 aceitas=1 dup=0 rej=0) | intervalo=30s heap=231000
```

`seq` é a **próxima** sequência a ser usada. Leitura `rejeitada` aparece destacada com `!!!`, o `erro.codigo` e os `detalhes` da API.

**Comandos** (digite e Enter; monitor em 115200 com "Nova linha"):

| Comando | Faz |
|---|---|
| `m` | Mede **agora** e mostra os 5 disparos, os valores ordenados, a mediana e o `distancia_mm`. **Não entra na fila, não é enviado, não consome sequência.** Use para a régua e para medir o fundo vazio. |
| `t` | Estado do DS18B20: sensor achado ou ausente, ROM, última temperatura válida e sua idade, última conversão bruta, contadores. **Só imprime**: não converte, não entra na fila, não consome sequência. |
| `s` | Imprime o status agora. |
| `l` | **Autoteste dos LEDs** (seção 7): verde, amarelo e vermelho, 2 s cada, um de cada vez. **Só mexe nos LEDs**: não mede, não entra na fila, não consome sequência, não chama a API e não toca em alertas nem no estado confirmado. Ao terminar volta ao estado confirmado pelo Laravel, ou apaga tudo se não houver estado válido. |
| `?` | Ajuda. |

## 7. LEDs (estado da lixeira)

Os três LEDs indicam **só o estado de ocupação da lixeira**, e **quem decide o estado é o Laravel**: o firmware não calcula ocupação, limiares nem histerese. Wi-Fi e resultado do envio continuam na **OLED** e no **monitor serial** (linha `[STATUS]`), não nos LEDs.

| LED (GPIO) | Estado (`lixeira.estado`) | Quando |
|---|---|---|
| **Verde** (17) | `normal` | Nenhum alerta de nível aberto na lixeira (ocupação abaixo do limiar de atenção, ou já fechou pela histerese). |
| **Amarelo** (25) | `atencao` | Alerta de atenção aberto, sem crítico (limiares padrão: abre em 70 %, fecha abaixo de 65 %). |
| **Vermelho** (4) | `critico` | Alerta crítico aberto (limiares padrão: abre em 90 %, fecha abaixo de 85 %). |
| nenhum | desconhecido | Sem estado confirmado: logo depois do boot, resposta sem o campo, valor não reconhecido, falha de rede/HTTP, estado **expirado**. |

- **Um LED por vez, no máximo.** Sem estado, **todos apagados**: nunca verde por padrão. Resposta sem estado, falha de comunicação e resposta inválida não são "normal".
- **Expiração:** o estado vale `FATOR_EXPIRACAO_ESTADO × intervalo` (3 × 30 s = 90 s) contados da resposta 200 que o trouxe. Sem nova confirmação, os LEDs apagam (`[NIVEL] estado '...' EXPIROU`). Um HC-SR04 sem leitura válida, Wi-Fi caído ou API fora do ar chegam, portanto, a LEDs apagados em até ~90 s.
- **A cada boot** começa desconhecido (nada na NVS): ao ligar, os três acendem por meio segundo (teste de fiação) e apagam até o Laravel confirmar o estado, normalmente no primeiro envio.
- **Histerese vem do servidor:** com a lixeira em atenção, 69 % continua amarelo (fecha abaixo de 65 %); em crítico, 89 % continua vermelho (fecha abaixo de 85 %). Partindo de normal, 69 % é verde, 70 % amarelo e 90 % vermelho. O LED mostra o estado **dos alertas**, não a faixa em que a última leitura caiu.
- **Estado atrasado de propósito:** só muda quando chega a resposta de um envio (a cada ~30 s). Uma leitura retroativa (fila descarregada) não altera o estado, porque o Laravel só avalia alertas das leituras mais novas que as já conhecidas.
- **Serial:** `[NIVEL] estado da lixeira (Laravel): normal -> atencao` a cada mudança e `nivel=atencao(12s)` (ou `nivel=--`) no `[STATUS]`.
- **Autoteste (`l`):** ver a tabela de comandos. Serve para conferir **fiação e cores** (verde, amarelo, vermelho, nessa ordem) sem depender de nenhum estado nem encher a lixeira.

O contrato do campo é o `docs/api/contrato-telemetria.md` §5.6.1. As regras puras (tradução do texto, expiração com volta do `millis()`, saída dos LEDs e autoteste) estão em `estado_ocupacao.h` e são conferidas por `static_assert` a cada build.

## 8. Como funciona

### 8.1 `boot_count` e `sequencia` (idempotência, contrato §8)

- No `setup()`, **antes** de medir: lê `boot_count` da NVS (namespace `renvia`, chave `boot_count`), soma 1, grava, **relê e confere**. Primeiro boot = 1.
- Se a gravação ou a releitura falhar: aviso no serial (e, sem envio, nunca há estado: LEDs apagados) e **nenhuma leitura é enfileirada neste boot** (o contador poderia estar errado).
- `sequencia` começa em 0 a cada boot e é consumida por **todo** ciclo de medição, inclusive o que falhou (buraco 41, 42, 44 = o ciclo 43 falhou; contrato §10).
- Cada leitura guarda seu `boot_count` e sua `sequencia` na criação; o reenvio usa **exatamente** os mesmos valores. Nunca há renumeração.
- Por que NVS e não `RTC_NOINIT_ATTR` (sketches 01 e 09): a memória RTC zera quando a alimentação é cortada.
- Reset pelo botão EN, queda de energia ou travamento: `boot_count` sobe 1 e `sequencia` volta a 0.

### 8.2 Medição (HC-SR04)

Baseada no sketch `06_hcsr04` (não no `09_integrado`):

1. 5 disparos, ≥ 60 ms entre eles, timeout de eco de 25 ms (`pulseIn` devolve 0 = sem eco).
2. Menos de **3** amostras válidas: a medição é **descartada** (nenhum item é enviado; contrato §10: nunca inventar 0, 9999 nem a última medida).
3. Ordena as válidas e tira a **mediana** (com 4 amostras, média das duas centrais).
4. `distancia_cm = mediana_us × 0,0343 / 2` (som a 343 m/s, ida e volta, como no sketch).
5. **`distancia_mm = arredondar(distancia_cm × 10)`**, para o inteiro mais próximo (`lroundf`; meio-ponto se afasta do zero). O contrato exige milímetros inteiros.
6. `leituras_rejeitadas = 5 − amostras válidas` (disparos sem eco). Definição do banco: "medições individuais descartadas no ciclo".
7. `distancia_desvio_mm` **não é enviado**: o contrato e o banco não definem a fórmula da dispersão; fica para uma decisão própria.

O sensor fica na tampa: o relatório pede medir **só com a tampa fechada**. Como o servo não é usado nesta etapa, a tampa fica fechada; se alguém abrir à mão bem na hora do ciclo, aquela leitura sai errada.

### 8.3 Tempo: modo B (contrato §7)

Cada leitura leva `uptime_ms` (ms desde o boot no instante da medição, 64 bits via `esp_timer`, sem a volta a zero do `millis()`), e o envelope leva `uptime_envio_ms`, **relido a cada tentativa**. O servidor calcula `medido_em = recebido_em − (uptime_envio_ms − uptime_ms)`. Sem NTP, sem fuso, sem relógio no ESP32. Nunca se mistura com `medido_em`.

### 8.4 Ciclo, fila e envio

- **Ciclo:** a primeira medição do boot sai assim que o Wi-Fi conecta (ou em 20 s sem Wi-Fi); depois, uma a cada `intervalo_envio_s`.
- **Intervalo:** começa em 900 s (padrão do banco) e passa a ser o `configuracao.intervalo_envio_s` de cada resposta 200, ignorando valores < 10 s (contrato §5.6). Fica só em RAM: a cada boot recomeça em 900 s até o primeiro 200 (a primeira medição sai imediatamente de qualquer jeito). Para a demonstração, reduza o intervalo da lixeira no dashboard (seção 10).
- **Fila (store-and-forward):** buffer em RAM de **200 leituras** (~5 KB). Cheia: descarta a **mais antiga** e avisa no serial.
- **Lote:** até **50** leituras por requisição, as mais antigas primeiro (~6,4 KB no pior caso, longe dos 16 KB). O corpo é medido antes de enviar e o lote é reduzido se passar de 16384 bytes.
- **Rate limit:** no mínimo **7 s** entre requisições (≤ 9/min; o servidor permite 10/min por dispositivo, balde compartilhado com `/eventos`).
- **Timeout:** 5 s para conectar, 10 s para a resposta. A chamada HTTP bloqueia o `loop()` nesse intervalo (limitação aceita no MVP).

| Resposta | O firmware |
|---|---|
| 200 | Cada item com `aceita`, `duplicada` ou `rejeitada` sai da fila (os três são finais; `rejeitada` vai ao serial com `!!!`). Item sem resultado correspondente (pelo `indice`, conferindo `boot_count` e `sequencia`) fica e é reenviado. Aplica o intervalo. Havendo fila, manda o próximo lote 7 s depois. 200 com corpo ilegível = temporário (reenviar é seguro). |
| 401 / 403 | Mantém a fila; nova tentativa em **~1 h** (contrato §4.2). Reiniciar a placa força uma tentativa imediata (mas perde a fila em RAM). |
| 409 `sem_instalacao_ativa` | Mantém a fila; nova tentativa em **~15 min**. |
| 429 | Mantém a fila; espera o `Retry-After` (60 s se faltar). |
| 5xx, timeout, sem resposta | Mantém a fila; espera crescente **5, 10, 20 s…** até o intervalo de envio. Quando o Wi-Fi volta depois de uma falha de rede, tenta na hora. |
| 413 | Reduz o lote pela metade e tenta de novo. |
| 400 / 422 | Corpo recusado (bug do firmware): até 3 tentativas com 60 s entre elas, depois **descarta o lote** (contrato §12: não reenviar o mesmo corpo em laço). |
| 404 / 405 / 415 / outro | Erro de configuração (URL errada etc.): **mantém a fila**, nova tentativa em ~15 min. |

Sem Wi-Fi não há tentativa: as leituras ficam na fila com `rssi = -127` (seção 11) até a conexão voltar.

### 8.5 Temperatura (DS18B20, GPIO16)

Módulo `sensor_temperatura.*` (regras de validação em `temperatura_regras.h`). Ligação: DATA no GPIO16, sensor no **3V3**, GND e **pull-up de 4,7 kΩ entre DATA e 3V3** (nunca no 5 V; PINOUT.md).

- **Não bloqueia.** O `loop()` chama `SensorTemperatura::atualizar()` a cada volta. Uma máquina de estados dispara a conversão (12 bits, 750 ms, feita pelo próprio sensor), segue o `loop()` normal e só lê o resultado depois de 800 ms. Uma conversão nova começa a cada 10 s, **independente** do intervalo de envio.
- **A temperatura acompanha a leitura de distância, nunca a comanda.** No ciclo de medição o firmware pergunta pela última temperatura **válida e com no máximo 30 s**. Se houver, entra como `temperatura_c`; se não houver, o campo é **omitido** (nunca `null`, `0`, `85` ou `-127`). Falha da temperatura não impede a leitura de distância.
- **Valor inválido nunca é enviado:** `85,0` (valor de fábrica do sensor: conversão não feita ou sensor reiniciado), `-127` (sensor mudo ou CRC ruim), `NaN`, fora de −55 a 125 °C (inclui 127,9, alimentação insuficiente) e infinitos. O valor sai com 1 casa decimal, montado a partir de décimos inteiros (`27.4`, não `27.399999`).
- **Sensor ausente não é erro:** o firmware avisa uma vez no serial (`[TEMP] DS18B20 NAO detectado...`), segue só com distância e procura de novo a cada 30 s (custo de ~1 ms). Depois de 3 leituras inválidas seguidas o sensor é dado como ausente e a busca recomeça (uma leitura antiga não finge que o sensor está vivo).
- **Detecção própria:** não usa `DallasTemperature::begin()`, que espera até 150 ms sem sensor. A resolução é gravada só no scratchpad (RAM do sensor), nunca na EEPROM dele.
- **Regras conferidas pelo compilador:** os casos de `temperatura_regras.h` (85,0, 84,96, −127, 127,9, ±125/−55, NaN, infinito...) são `static_assert`: se uma regra for quebrada, o firmware não compila.
- **O `boot_count`, a `sequencia`, a NVS, os GPIOs e o intervalo não foram tocados.**

### 8.6 Tela OLED (I2C, GPIO21/GPIO22)

Módulo `tela_oled.*`. Ligação: SDA no GPIO21, SCL no GPIO22, módulo no **3V3** e GND comum (PINOUT.md). Controlador **SSD1306 128×64**, com a biblioteca Adafruit usada no firmware antigo da bancada (commit `d096c35`: `Wire.begin(21, 22)`, `begin(SSD1306_SWITCHCAPVCC, 0x3C)`).

**Só mostra, nunca decide.** A tela recebe, a cada volta do `loop()`, valores que o firmware já tem (a ocupação que o Laravel confirmou, a última temperatura válida, Wi-Fi, situação do último envio). Não mede, não envia, não enfileira, não consome sequência e **não calcula ocupação**: isso continua sendo do Laravel (campo `lixeira.ocupacao_pct` da resposta de telemetria, contrato §5.6.1, a mesma do dashboard). A distância bruta do HC-SR04 continua sendo medida, enfileirada e enviada como sempre; ela só deixou de aparecer na tela (segue no `[STATUS]` do serial). Nenhuma senha, token, IP ou MAC é mostrado.

```
REN-001            v0.2.0      y=0    cabeçalho (rótulo fixo OLED_IDENTIFICACAO e versão)
Ocup.            59%          y=11   tamanho 2: ocupação do Laravel (a do dashboard); "--%" se não houver valor válido
Temp.          24.6°C          y=27   tamanho 2: DS18B20 válido e com até 30 s; "---" se ausente/inválido
WiFi: conectado                y=44   ou "desconectado"
Envio: OK                      y=54   aguardando, OK, falha de rede, nao autorizado, sem instalacao...
```

**Geometria (128×64 px, fonte padrão 5×7 em célula de 6×8; tamanho 2 = célula 12×16).** Os descendentes (`g`, `p`, `q`, `y`) usam a 8ª linha da célula, então a célula inteira tem de caber e não encostar na de baixo. As posições ficam em `namespace Layout` (`tela_oled.cpp`) e **`static_assert`** trava: nada acima do topo nem abaixo de y=63, nenhuma célula tocando a outra, valor nunca invadindo o rótulo, linha de texto com no máximo 21 colunas. Mover uma linha e criar sobreposição ou corte faz o firmware **não compilar**. Sem linhas decorativas. A primeira versão (0.2.0 de bancada) tinha a linha "Envio" em y=57: a célula ia até y=64 (fora da tela, descendentes cortados) e encostava na linha do Wi-Fi.

**Abertura de diagnóstico.** Ao ligar, a tela mostra por 3 s ("RenVia", versão e **uma moldura de 1 px nas quatro bordas**). Serve para validar o painel no hardware: quatro bordas visíveis = área 128×64 inteira e alinhada; sem a borda de baixo = painel menor (ex.: 128×32); borda direita faltando, deslocada ou ruído na lateral = suspeita de **SH1106**.

- **Opcional de verdade.** `iniciar()` sonda o I2C (0x3C, depois 0x3D) com um `beginTransmission`/`endTransmission`: sem tela é um NACK imediato, o firmware registra `[OLED] nenhuma tela...` e segue. O buffer de vídeo nem é alocado. A cada 30 s sonda de novo (cabo solto, tela ligada depois do boot).
- **Não trava o `loop()`.** Depois da abertura, a tela é atualizada no máximo uma vez por segundo, e só se o texto mudou (ou a cada 10 s, por segurança). Um quadro leva ~30 ms de I2C a 400 kHz. Antes de cada quadro há um teste de ACK; 3 quadros seguidos sem resposta dão a tela por perdida (`[OLED] tela sem resposta...`) e o desenho para. O tempo máximo de espera do barramento por transferência é 20 ms (`TIMEOUT_I2C_MS`; o padrão do core é 50 ms).
- **Endereço não presumido:** o endereço realmente encontrado aparece no serial (`[OLED] tela encontrada em 0x3C`). Se fosse 0x3D, o firmware usa esse e avisa.
- **Ocupação (`Ocup.: 59%`):** vem da resposta 200 da telemetria (`lixeira.ocupacao_pct`, contrato §5.6.1), calculada pelo Laravel, a mesma do dashboard; o firmware não calcula nada (`ocupacao_regras.h`, verificado por `static_assert`). Mostra `--%` (nunca `0%`) enquanto não houver valor: a cada boot até o primeiro 200, quando a API devolve `null` (lixeira sem leitura, ou coleta posterior à última medição numa lixeira real), valor inválido (texto, decimal, fora de 0 a 100) ou depois de 3 × `intervalo_envio_s` sem nova confirmação (o mesmo prazo dos LEDs). Falha de rede e respostas que não sejam 200 não mudam o valor. O número só muda quando um envio é respondido (a cada `intervalo_envio_s`).
- **Atualidade dos valores:** a temperatura mostrada é a última leitura válida do DS18B20, que converte sozinho a cada 10 s (`INTERVALO_TEMPERATURA_MS`), independente do ciclo de envio; com mais de 30 s sem leitura válida a tela mostra `---`. A ocupação só muda quando chega a resposta de um envio. A tela não faz medições extras, para não alterar o ciclo do HC-SR04. Durante um envio HTTP (até ~15 s) a tela também espera.
- **Fonte sem acentos:** a fonte padrão da Adafruit é ASCII/CP437; por isso os textos da tela não têm acento (o grau é o caractere CP437 0xF8).
- **Se a imagem sair deslocada ou com "lixo" nas bordas:** o módulo pode ser um **SH1106** vendido como "SSD1306" (o código do projeto presume SSD1306). Não corrigir no escuro: registrar o que o serial mostrou e decidir a biblioteca (U8g2 cobre os dois).
- Os GPIOs, o `boot_count`, a `sequencia`, a NVS, a fila e o cliente HTTP **não foram tocados**.

### 8.7 Leitor RFID MFRC522 (SPI)

Módulos `leitor_rfid.*` e `rfid_regras.h`. Aproximou um cartão ou chaveiro: o **UID aparece no monitor serial**. Com a coleta por RFID desligada (`RFID_COLETA_HABILITADA = false`, seção 8.8), é só isso; o texto abaixo descreve esse modo. No código atual a coleta está ligada.

```
[RFID] MFRC522 encontrado (versao 0x82; SS GPIO5, RST GPIO14, SCK GPIO18, MISO GPIO19, MOSI GPIO23)
[RFID] cartao lido (#1): UID 6C12DB06 | 4 bytes | tipo: MIFARE 1KB
[RFID] so diagnostico: o UID NAO autentica ninguem; nada foi enviado, enfileirado nem guardado
```

- **O UID não é autenticação.** É um número de série lido sem segredo e copiável para cartões regraváveis. Nesta etapa ele **não** é enviado à API, **não** vira evento (`rfid_lido`) nem coleta, **não** entra na fila, **não** vai para a OLED e **não** é guardado em lugar nenhum (nem NVS): só a contagem de leituras do boot (`totalLeituras`). O UID identifica uma pessoa (contrato-telemetria §15.6, ainda em aberto), então ele só existe no serial.
- **Origem da pinagem e da biblioteca:** relatório de hardware (26/11/2026) e sketches de bancada `04_rfid` e `09_integrado`: SS GPIO5, RST GPIO14, SCK GPIO18, MOSI GPIO23, MISO GPIO19; módulo clone (versão **0x82**), alimentado em **3V3** (no 5 V queima), IRQ não ligado; UIDs de teste do relatório: `6C12DB06` e `769F8C06`. A integração repete a sequência que funcionou na bancada (`SPI.begin` com os pinos, `PCD_Init`, `delay(50)`, leitura de `VersionReg`, `PICC_IsNewCardPresent`/`PICC_ReadCardSerial`, `PICC_HaltA`, `PCD_StopCrypto1`).
- **Pinos (sem conflito):** os cinco GPIOs não são usados por nenhum outro módulo (HC-SR04 27/34, LEDs 4/17/25, DS18B20 16, OLED 21/22, servo 13, PIR 26, HX711 33/32). `config.h` tem `static_assert` que **recusa compilar** se um pino do RFID colidir com algum desses, cair em pino reservado do chip (0, 1, 2, 3, 6 a 12, 15) ou for uma saída nos pinos só de entrada (34 a 39). Riscos conhecidos: **GPIO5** é pino de inicialização (strapping), mas só muda o timing de um modo SDIO que o projeto não usa: não impede o boot, desde que nada force o GPIO5 a nível baixo; **GPIO14** emite um pulso no boot, que apenas reinicia o RC522 (e o `PCD_Init` o reinicia de qualquer forma). O GPIO12, o perigoso (tensão da flash), não é usado. O antigo uso do GPIO18/19 pelo HC-SR04 foi corrigido na 0.1.0 (PINOUT.md).
- **Opcional de verdade.** Sem o módulo (fio solto, sem 3V3), `iniciar()` registra `[RFID] nenhum leitor MFRC522 respondeu...` e o firmware segue igual: sensores, OLED, LEDs e telemetria não dependem dele. A detecção exige a versão do chip **estável** (duas leituras iguais) e diferente de 0x00/0xFF; não compara com lista de versões porque o clone devolve 0x82. A cada 30 s sonda de novo (`[RFID] leitor de volta`). Com o leitor presente, a cada 5 s lê o registrador de versão; 3 falhas seguidas o dão por perdido (`[RFID] leitor PERDIDO`). `RFID_HABILITADO = false` em `config.h` o desliga por completo.
- **Não trava o `loop()`.** O teste de cartão roda a cada 250 ms (`INTERVALO_RFID_MS`). Sem cartão, cada teste leva até ~25 ms (o chip espera a resposta); com o cartão, a leitura leva alguns milissegundos. Ou seja, o `loop()` fica livre por ~90 % do tempo, um custo parecido com o de um quadro da OLED. A reinicialização do chip no boot (e a cada tentativa de reencontrar um leitor ausente, de 30 em 30 s) bloqueia por até ~150 ms. Sem o IRQ ligado não há como esperar sem polling.
- **Um cartão parado sobre o leitor é lido uma vez.** Depois da leitura o cartão é "parado" (`HaltA`) e só é lido de novo depois de sair do campo e voltar.
- **Consumo:** o RC522 puxa ~13 a 26 mA do 3V3, junto com OLED, DS18B20 e o Wi-Fi (picos). Fique de olho em `reset: BROWNOUT` no boot.
- **Registro de coleta:** é a seção 8.8 (ligada no código atual). O leitor só lê; quem decide enviar é `coleta_rfid.*`. Cartões com UID de tamanho diferente de 4, 7 ou 10 bytes aparecem no serial, mas **nunca** são enviados.

### 8.8 Coleta por RFID (evento `rfid_lido`)

Módulos `coleta_rfid.*` e `coleta_rfid_regras.h`; o Laravel está em `docs/api/contrato-telemetria.md` §6.5.1. **Estado atual (conferido em 07/12/2026): `RFID_COLETA_HABILITADA = true` em `config.h`** (desde o commit `b8be1c6`). Com `false` o firmware volta ao modo só leitura.

**Com a flag desligada (`false`):** o RFID continua só lendo e mostrando o UID. **Nenhum POST de evento RFID acontece**, e isso é garantido pelo compilador: o endereço `/api/v1/eventos`, o texto `rfid_lido` e todo o código de envio **não existem no binário** (conferido procurando esses textos no `firmware.bin`: ausentes com a flag desligada, presentes com ela ligada). No boot: `[COLETA] coleta por RFID DESLIGADA (RFID_COLETA_HABILITADA = false): o cartao so aparece no serial; nenhum POST de evento RFID`.

**Com a flag ligada**, um cartão lido vira **um** `POST /api/v1/eventos`:

```
{"tipo":"rfid_lido","uptime_ms":123456,"uptime_envio_ms":125456,"payload":{"uid":"769F8C06"}}
```

- Autenticação: o **mesmo token** da telemetria (`Authorization: Bearer`, nunca impresso). O corpo **não** traz lixeira, usuário, organização, firmware, ocupação nem horário de coleta: o Laravel descobre a lixeira pela instalação ativa do token e a pessoa pelo cartão cadastrado. O horário vai em modo B (`uptime_ms` = instante da leitura; `uptime_envio_ms` = agora, no mesmo relógio), como a telemetria, porque o ESP32 não tem relógio de parede.
- **O UID não é autenticação.** É um número de série copiável. Quem decide é o Laravel: cartão **cadastrado** em usuário **ativo** da **organização da lixeira**, com a janela de 60 s e as regras de leitura da coleta manual.
- **HTTP 201 NÃO é "coleta registrada".** 201 quer dizer "o evento foi gravado". O que aconteceu com a coleta está em `coleta.resultado`, e o firmware só diz "registrada" quando o servidor disse `registrada`. Uma resposta 201 **sem** `coleta.resultado`, ou com um valor que o firmware não conhece, vira "Resposta inesperada" (resultado incerto), nunca sucesso. Conferido por `static_assert` (`coleta_rfid_regras.h`: 11 casos de 201, mais todos os códigos HTTP).
- **Antirrepetição (quatro barreiras):** (1) o leitor lê um cartão parado **uma vez** (`HaltA`); (2) o **mesmo UID** lido de novo em 10 s (`ANTIREPETICAO_RFID_MS`) é ignorado; (3) **um único slot** pendente: outro cartão enquanto há um esperando é ignorado; (4) o servidor responde `duplicada` para coleta da mesma lixeira a menos de 60 s.
- **Rate limit compartilhado e prioridade da telemetria.** O balde é de 10 requisições por minuto para telemetria **e** eventos; o firmware espera 7 s entre **quaisquer** duas requisições (no máximo 9 por minuto, conferido por `static_assert` em `config.h`). O cartão só é enviado se **não** houver leituras na fila (a telemetria vai antes), a telemetria **não** estiver em espera (429, 401/403, 409, 5xx, timeout: o evento também esperaria) e houver Wi-Fi. Cartão que não consegue sair em 20 s (`VALIDADE_CARTAO_PENDENTE_MS`) é **descartado** ("Coleta nao enviada / Aproxime de novo"): nunca se envia uma leitura velha. Um 429 com `Retry-After` faz a telemetria esperar também.
- **Sem reenvio automático.** Eventos não têm idempotência. Timeout ou 5xx = **resultado incerto**: o evento pode ter sido gravado, e o firmware **não reenvia**. Depois de qualquer falha, 15 s de espera (`ESPERA_APOS_FALHA_RFID_MS`) antes de aceitar outro cartão. Reaproximar o cartão é seguro (a janela de 60 s do servidor devolve `duplicada`), mas confira o dashboard antes.
- **Não bloqueia por muito tempo.** O POST bloqueia o `loop()` durante a requisição (3 s de conexão + 6 s de resposta no pior caso, contra 5 s + 10 s da telemetria). Sensores, OLED e LEDs voltam em seguida; nada além disso é bloqueado.
- **Opcional e isolada.** Falha do leitor, cartão ausente, API fora: nada interrompe HC-SR04, DS18B20, OLED, LEDs, Wi-Fi nem a fila de telemetria. **Os LEDs não participam:** continuam **exclusivamente** o estado da lixeira confirmado pelo Laravel na telemetria (depois da coleta, o LED só muda quando a próxima resposta da telemetria trouxer o estado novo).

**Mensagens no monitor serial** (o UID aparece só na linha `[RFID] cartao lido`; nas linhas `[COLETA]` nunca):

| Situação | Serial | OLED (2 linhas, ~5 s) |
|---|---|---|
| Registrada | `[COLETA] REGISTRADA: o Laravel gravou a coleta ...` | `Coleta registrada` / `Aguarde nova medicao` |
| Duplicada | `[COLETA] DUPLICADA: ja existe uma coleta desta lixeira ha menos de 60 s ...` | `Coleta ja registrada` / `Nada novo gravado` |
| Cartão desconhecido | `[COLETA] CARTAO DESCONHECIDO: o UID nao esta cadastrado nesta organizacao ...` | `Cartao nao cadastrado` / `Nenhuma coleta criada` |
| Sem permissão | `[COLETA] CARTAO SEM PERMISSAO: o cadastro esta inativo ...` | `Cartao sem permissao` / `Nenhuma coleta criada` |
| Sem leitura | `[COLETA] RECUSADA (sem_leitura) ...` | `Lixeira sem leitura` / `Nenhuma coleta criada` |
| Sem medição depois da coleta | `[COLETA] RECUSADA (sem_medicao_apos_coleta) ...` | `Aguarde nova medicao` / `Ha coleta anterior` |
| Outra recusa | `[COLETA] RECUSADA: o Laravel recusou a coleta por outro motivo ...` | `Coleta recusada` / `Veja o monitor serial` |
| 429 | `[COLETA] LIMITE DE REQUISICOES (429) ...` | `Limite de requisicoes` / `Tente em instantes` |
| 401/403 | `[COLETA] DISPOSITIVO NAO AUTORIZADO (401/403) ...` | `Dispositivo recusado` / `Nenhuma coleta criada` |
| 409 | `[COLETA] SEM INSTALACAO ATIVA (409) ...` | `Sem instalacao ativa` / `Nenhuma coleta criada` |
| Outro 4xx | `[COLETA] ERRO NA REQUISICAO (4xx) ...` | `Erro de requisicao` / `Veja o monitor serial` |
| Timeout, rede, 5xx | `[COLETA] FALHA DE COMUNICACAO: ... resultado INCERTO ... NAO ha reenvio automatico` | `Falha de comunicacao` / `Resultado incerto` |
| 201 sem resultado | `[COLETA] RESPOSTA INESPERADA: ... NAO e coleta registrada; confira o dashboard` | `Resposta inesperada` / `Confira o dashboard` |
| Cartão não enviado a tempo | `[COLETA] cartao DESCARTADO: nao foi possivel enviar em 20 s (...)` | `Coleta nao enviada` / `Aproxime de novo` |
| Mesmo cartão (10 s) | `[COLETA] mesmo cartao lido ha N s (antirrepeticao de 10 s): ignorado, nenhum envio` | (nada) |

Antes do POST a OLED mostra `Cartao lido` / `Enviando coleta...` (a requisição bloqueia o `loop()`, então o aviso é desenhado antes). O aviso substitui as linhas de Wi-Fi e envio; ocupação e temperatura continuam visíveis. Sem tela, só o serial. A linha `[STATUS]` ganhou `coleta=desligada|pronta|pendente`.

**Como habilitar (histórico da primeira validação; hoje a flag já está `true` no código):**

1. No Laravel, vincule o cartão a um usuário **existente** da organização da lixeira: `php artisan renvia:vincular-cartao {usuario} {uid}` (simula por padrão; `--gravar` grava, com confirmação). Deixe o outro cartão **sem** cadastro para demonstrar `CARTAO DESCONHECIDO`.
2. **A primeira validação deve ser num banco de TESTE**, não no `renvia`: coleta não tem DELETE e cada toque que der `registrada` fica no histórico real. Suba uma segunda instância do Laravel forçada ao `renvia_test` (porta própria), crie lá a organização, a lixeira, um dispositivo `real` com instalação ativa, uma leitura e o usuário de teste com o cartão, e aponte **temporariamente** `API_URL_BASE` e `DISPOSITIVO_TOKEN` do `secrets.h` para ela (e volte ao normal depois; o `secrets.h` não vai para o Git).
3. Em `config.h`, deixe `RFID_COLETA_HABILITADA = true` (já é o valor atual), compile (`pio run`) e grave (upload normal; **nunca** apagar a flash: a NVS guarda o `boot_count`). A versão continua `0.2.0`.
4. Aproxime o cartão e confira as mensagens da tabela. **Procedimento de uso:** aproximar o cartão **imediatamente antes do esvaziamento** e esperar uma **nova medição** para confirmar o nível (a coleta encerra os alertas abertos no instante do toque; numa lixeira real a ocupação fica "aguardando confirmação" até a próxima leitura).
5. Terminado o teste, restaure o `secrets.h` de sempre. Se a demonstração não for usar a coleta, troque `RFID_COLETA_HABILITADA` para `false` (decisão da equipe, não alterada por esta revisão).

## 9. Exemplo de corpo enviado

Formato gerado pelo firmware (JSON compacto, quebrado aqui só para leitura). Este corpo, com os mesmos campos e a mesma ordem, foi enviado a uma API real ligada ao `renvia_test` e respondeu 200 com 3 `aceita`:

```json
{"firmware":"0.1.0","uptime_envio_ms":600000,"leituras":[
 {"boot_count":1,"sequencia":0,"uptime_ms":540000,"distancia_mm":240,"rssi":-45,"leituras_rejeitadas":0},
 {"boot_count":1,"sequencia":1,"uptime_ms":570000,"distancia_mm":140,"rssi":-127,"leituras_rejeitadas":2},
 {"boot_count":1,"sequencia":2,"uptime_ms":600000,"distancia_mm":30,"rssi":-47,"leituras_rejeitadas":1}]}
```

Com o DS18B20 lendo, cada item ganha `"temperatura_c":27.4` (depois de `leituras_rejeitadas`); sem leitura válida o campo não existe. O contrato aceita o campo desde a v1 (§5.1), então a API não muda.

Cabeçalhos: `Content-Type: application/json`, `Accept: application/json`, `Authorization: Bearer <id>.<segredo>`.

## 10. Roteiro de validação

Faça na ordem. Os passos 6 em diante **gravam no banco do `.env`** (`renvia`).

> **Calibração sem sujar o histórico:** os passos 1 a 5 (e a medição do fundo vazio) podem ser feitos com a API **desligada**: nada é gravado. Mas os ciclos automáticos continuam entrando na fila em RAM (um logo no boot) e **seriam enviados** quando a API subisse. Antes de subir a API, **reinicie a placa (botão EN)**: a fila é descartada e o boot novo começa limpo. O comando `m` nunca entra na fila.

| # | Teste | Como | Esperado |
|---|---|---|---|
| 1 | Compila | `pio run` | `SUCCESS` |
| 2 | Wi-Fi | gravar, abrir o monitor | `[WIFI] conectado` |
| 3 | IP | idem | `IP 192.168.x.y` no serial |
| 4 | Régua | objeto plano a 10, 20 e 30 cm; comando `m` em cada | ~100, ~200, ~300 mm (±10 mm) |
| 5 | Mediana | comando `m` com a mão mexendo / objeto inclinado | valores ordenados, mediana no meio; com < 3 ecos, `DESCARTADA` |
| 6 | Envio | API no ar (seção 4) | `[ENVIO] ... HTTP 200` |
| 7 | 200 + aceita | idem | `200 aceitas=1` (e `[NIVEL] ... -> normal` com o LED verde, se a lixeira está em estado normal) |
| 8 | PostgreSQL | `select boot_count, sequencia, distancia_mm, ocupacao_pct, medido_em from leituras where instalacao_id = 1 order by medido_em desc limit 5;` | linha nova |
| 9 | Distância | comparar com o serial | `distancia_mm` igual ao enviado |
| 10 | Ocupação | `(altura_util_mm − distancia_mm) / (altura_util_mm − zona_morta_mm) × 100`, arredondado e limitado a 0–100 | igual ao `ocupacao_pct` gravado |
| 11 | Dashboard | encher/esvaziar a lixeira; esperar o próximo ciclo (+ até 30 s de atualização da tela) | ocupação muda |
| 12 | Reset (botão EN) | apertar e olhar o serial | `boot_count` +1, `seq=0`, reset `EXT` |
| 13 | Desligar a energia | tirar a alimentação 10 s e religar | `boot_count` +1 (a NVS sobreviveu), reset `POWERON`, nenhuma `duplicada` |
| 14 | Wi-Fi fora | desligar o roteador/hotspot por alguns ciclos e religar | `[WIFI] CAIU`, `fila` crescendo (o estado nos LEDs expira em ~90 s e eles apagam); ao voltar, envio do lote e `fila=0` |

No passo 13 o buffer em RAM **não** sobrevive (esperado); o que se valida é a NVS.

**LEDs de estado (seção 7).** Passos 15 a 20. Só o 15 não gera nenhuma leitura; os demais seguem o ciclo normal de telemetria (que grava no banco como sempre).

| # | Teste | Como | Esperado |
|---|---|---|---|
| 15 | Autoteste | comando `l` | verde 2 s, amarelo 2 s, vermelho 2 s, depois `[TESTE LED] fim`. Nenhum `[MEDICAO]` nem `[ENVIO]` novo, `fila` e `seq` iguais |
| 16 | Boot sem estado | apertar EN e olhar os LEDs | os três acendem ~0,5 s e apagam; **nenhum** LED aceso até o primeiro `[NIVEL]`. `nivel=--` no `[STATUS]` |
| 17 | Estado confirmado | esperar o primeiro envio 200 | `[NIVEL] ... desconhecido -> <estado>` e **só** o LED desse estado aceso (compare com a ocupação e os alertas no dashboard) |
| 18 | Expiração | derrubar a API ou o Wi-Fi e esperar > 90 s | `[NIVEL] estado '...' EXPIROU` e todos os LEDs apagam; ao voltar, o LED volta no envio seguinte |
| 19 | Autoteste restaura | com estado confirmado, `l` | depois dos 6 s volta ao LED do estado (e, sem estado, apaga tudo) |
| 20 | Cada estado com leitura REAL | ver o aviso abaixo | LED verde → amarelo → vermelho conforme os alertas abertos, e a histerese descendo |

**Passo 20 grava leituras REAIS na REN-001 e pode abrir alertas reais.** Não existe leitura "de mentira" para a REN-001: o simulador do dashboard só aceita dispositivo `simulado`, e é proibido enviar telemetria manual com o token do ESP32 (nenhum dado simulado como REAL). A única forma honesta é medir um objeto de verdade: ponha uma superfície plana na frente do HC-SR04 na distância que corresponde ao percentual desejado **segundo a calibração REAL da REN-001** (a atual, lida em Lixeiras → REN-001 → editar: `altura_util_mm` e `zona_morta_mm`), pela fórmula `distância = altura_util − (ocupação ÷ 100) × (altura_util − zona_morta)`. Confira no dashboard o `ocupacao_pct` gravado (e o estado) antes de dar o teste por feito, e lembre que essas leituras ficam no histórico real. Para só conferir fiação e cores, o `l` basta.

**RFID (seção 8.7).** Passos 21 a 26. **Nenhum grava no banco nem envia o UID:** o UID só aparece no serial. Antes de ligar, confira com a placa **desligada** que o módulo está no **3V3** (nunca no 5 V) e que os fios estão como no PINOUT.md (SDA/SS 5, RST 14, SCK 18, MOSI 23, MISO 19).

| # | Teste | Como | Esperado |
|---|---|---|---|
| 21 | Leitor encontrado | gravar (upload normal, que não apaga a NVS) e abrir o monitor | `[RFID] MFRC522 encontrado (versao 0x82; SS GPIO5 ...)` (o clone do relatório devolve 0x82; qualquer versão estável vale) |
| 22 | UID de um cartão | aproximar um cartão ou chaveiro a poucos centímetros da antena | `[RFID] cartao lido (#1): UID <hex> | 4 bytes | tipo: ...`. Para o chaveiro/cartão de teste do relatório: `6C12DB06` ou `769F8C06` |
| 23 | Leitura única | deixar o cartão parado ~5 s sobre o leitor | **uma** linha só, sem repetição; afastar e aproximar de novo = `#2` |
| 24 | Outro cartão | trocar de cartão | UID diferente; o mesmo cartão sempre mostra o mesmo UID |
| 25 | Nada mais mudou | olhar `[STATUS]`, OLED, LEDs e o dashboard por alguns minutos, lendo cartões no meio | `rfid=ok`; OLED atualizando; LED do estado certo; envio HTTP 200 a cada 30 s; **nenhum** `[MEDICAO]`/`[ENVIO]` extra por causa do cartão; nenhum `reset: BROWNOUT` |
| 26 | Leitor ausente (opcional) | **só com a placa totalmente desenergizada** (sem USB nem carregador), tirar o fio 3V3 do módulo; só então ligar | `[RFID] nenhum leitor MFRC522 respondeu...`, `rfid=ausente`, e todo o resto funcionando (OLED, LEDs, telemetria 200). Para reverter: desenergizar de novo, recolocar o 3V3 e só então ligar: o leitor volta. **Nunca soltar ou recolocar fios com a placa ligada.** |

Anote para o relatório: a versão que o chip informou, os UIDs lidos, se houve leitura repetida, e qualquer reinício ou travada do `loop()` (o intervalo de 30 s da telemetria tem de se manter).

**Coleta por RFID (seção 8.8).** O passo 27 exige a flag **desligada** (`false`): não envia nada. Os passos 28 a 34 exigem `RFID_COLETA_HABILITADA = true` e, na primeira validação, um Laravel **forçado a um banco de TESTE** (seção 8.8, "Como habilitar"): coleta não tem exclusão, e cada coleta registrada no `renvia` fica no histórico real.

| # | Teste | Como | Esperado |
|---|---|---|---|
| 27 | Desligada = nada enviado | flag `false` (modo só leitura), gravar, aproximar um cartão | `[COLETA] coleta por RFID DESLIGADA ...` no boot; `[RFID] cartao lido ...` com `so diagnostico`; `[STATUS] ... coleta=desligada`; **nenhuma** requisição de evento no log do Laravel e nenhuma linha nova em `eventos` |
| 28 | Cartão cadastrado | flag `true`, cartão vinculado a um operador de teste, lixeira de teste com leitura, aproximar | `[COLETA] cartao aceito ...`, `[COLETA] enviando evento rfid_lido ...`, `[COLETA] HTTP 201 ... coleta.resultado=registrada`, `[COLETA] REGISTRADA ...`; OLED `Coleta registrada`; **uma** coleta `origem = rfid` no banco de teste |
| 29 | Cartão parado | deixar o cartão ~10 s sobre o leitor | **um** envio só |
| 30 | Mesmo cartão de novo | tirar e pôr de volta em menos de 10 s | `[COLETA] mesmo cartao lido ha N s ... ignorado`; nada enviado |
| 31 | Duplicada | tocar de novo entre 10 e 60 s depois do primeiro | `coleta.resultado=duplicada`, OLED `Coleta ja registrada`; ainda **uma** coleta no banco |
| 32 | Cartão sem cadastro | aproximar o outro cartão | `CARTAO DESCONHECIDO`, OLED `Cartao nao cadastrado`; nenhuma coleta nova |
| 33 | API fora | desligar o Laravel e aproximar o cartão | `FALHA DE COMUNICACAO ... resultado INCERTO ... NAO ha reenvio automatico`, OLED `Falha de comunicacao`; **sem** reenvio; telemetria e LEDs seguem (a fila enche) |
| 34 | Nada mais mudou | olhar `[STATUS]`, OLED, LEDs e o dashboard durante os toques | medição a cada intervalo, envio de telemetria 200, LED do estado do Laravel (não muda por causa do cartão), `rfid=ok`, nenhum `reset: BROWNOUT`, e a telemetria nunca atrasa mais que ~9 s por um toque |

**Teste prolongado (1 h):** só no **carregador de 5 V / 2 A** (sem a USB do computador). Para ver o serial sem USB, observe os LEDs e depois confira no banco: leituras a cada intervalo, `boot_count` constante (nenhum reinício) e nenhum buraco grande de `sequencia`. Anotar: reinícios, quedas de Wi-Fi, falhas de medição, temperatura do regulador.

**Para a demonstração:** reduza o intervalo de envio da lixeira no dashboard (Lixeiras → editar → Configurações avançadas, em minutos; ex.: 0,5 = 30 s). O ESP32 adota o novo valor na resposta seguinte. Não é geometria: a alteração é permitida mesmo com leituras. Lembre que offline = sem contato por 3 × intervalo.

## 11. Limitações conhecidas

- **Fila em RAM:** queda de energia ou reinício perde o que não foi transmitido. E o modo B não permitiria reenviar depois do reboot (o uptime zera).
- **`rssi = -127` em leitura feita sem Wi-Fi (decisão provisória):** o contrato exige `rssi` em toda leitura e não define o valor sem conexão. −127 é o piso da faixa aceita e nunca ocorre com a placa conectada, então marca "medida sem Wi-Fi" sem parecer sinal real. Análises de RSSI devem excluir −127. Constante `RSSI_SEM_CONEXAO` em `config.h`.
- **HTTP bloqueante:** durante um envio (até ~15 s no pior caso) o `loop()` para; LEDs, medição e a atualização da OLED esperam.
- **Leitura do RFID (seção 8.7):** funcionou na bancada (relatório de hardware, 26/11) e a leitura do UID acompanhou o teste físico de 06/12 (seção 8.8). Os passos 21 a 26 não têm registro de execução em arquivo. Com a coleta desligada, o UID é só diagnóstico: nada o envia ou guarda.
- **Coleta por RFID (seção 8.8):** ligada no código e comprovada em placa, com evidência no banco (teste isolado de 06/12 e 2 coletas RFID na REN-001 do banco principal no mesmo dia). **Não há registro em arquivo** das mensagens da OLED e do serial, de `duplicada`/`recusada` na placa nem de API fora durante o toque (passos 29 a 34). O POST bloqueia o `loop()` por até ~9 s; o cartão que não consegue sair em 20 s é descartado; não há fila de eventos nem reenvio (eventos não têm idempotência); o UID não é autenticação.
- **LEDs de estado sem registro de observação física:** a leitura do campo `lixeira.estado` e o apagar/expirar foram verificados no backend (testes de resposta) e por `static_assert` das regras puras, mas o trecho que lê o JSON no ESP32 só roda de verdade na placa (passos 15 a 20, sem registro de execução em arquivo). O LED só muda quando chega uma resposta 200 com o campo, a cada ~30 s; um estado que mudou no servidor leva até um ciclo para aparecer. Com Wi-Fi, API ou HC-SR04 sem resposta por mais de 3 × o intervalo, os LEDs apagam (e a causa está na OLED e no serial, não nos LEDs).
- **OLED sem registro de observação física do firmware 0.2.0:** a tela foi aprovada na bancada (relatório de hardware, 26/11, endereço 0x3C) e o Laravel devolve a ocupação que ela mostra, mas não há captura nem registro de que a `Ocup.` em % foi vista na placa. O rótulo `REN-001` da tela é fixo no `config.h` (não vem do servidor): trocando a lixeira onde o ESP32 está instalado, a tela continuaria mostrando o antigo até alguém editar a constante.
- **Sem `distancia_desvio_mm`** (fórmula não definida) e **sem eventos** (`boot`, `erro_sensor`, `wifi_reconectado`): ficam para etapa própria. Em particular, falha do DS18B20 hoje só aparece no serial: o contrato (§10) prevê um evento `erro_sensor` com `ds18b20`, ainda não enviado.
- **Temperatura durante o envio HTTP:** o `loop()` para até ~15 s e a leitura do DS18B20 espera junto; a tolerância de 30 s cobre isso, e depois a leitura sai sem temperatura.
- **Sem HTTPS** (contrato §15.5); token trafega em claro na rede local.
- **Intervalo não persistido:** a cada boot vale 900 s até o primeiro 200 (pendência 15.2 do contrato, decidida assim no MVP).
- **401/403 esperam ~1 h** (contrato): depois de corrigir o token ou reativar o dispositivo, reinicie a placa para não esperar.
- **Ocupação depende da geometria cadastrada:** enquanto a altura útil da lixeira não for medida com a tampa fechada e o sensor na posição definitiva, a ocupação do dashboard **não** representa o conteúdo físico, mesmo com a comunicação funcionando.
- **Tampa aberta durante a medição** gera leitura errada (sem servo/PIR, o firmware não sabe se a tampa está aberta).
