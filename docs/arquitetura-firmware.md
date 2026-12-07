# RenVia — Firmware do ESP32 (guia prático)

Este guia explica como o firmware do RenVia foi feito. Serve para abrir o VS Code, apontar uma funcionalidade, achar os arquivos e explicar a um professor como ela funciona. Os caminhos são relativos a `firmware/src/`. O guia foi conferido contra o código da versão **0.2.0** (commit `b8be1c6`, 07/12/2026), não só contra a documentação.

**Estado real do projeto (importante ao apresentar):**

- O ESP32 **envia telemetria por HTTP/JSON** ao Laravel: distância bruta, RSSI e temperatura, em lotes, com token próprio. O firmware compila (`pio run`: RAM 15,8 %, flash 67,2 %).
- O firmware **não calcula** ocupação, estado nem alertas. Quem calcula é o Laravel, e o ESP32 só **mostra** o que o Laravel devolve (OLED e LEDs).
- A **coleta por RFID** está **ligada** no código atual (`RFID_COLETA_HABILITADA = true` em `config.h`). O README do firmware e o `CLAUDE.md` foram atualizados para refletir isso (com `false` ela volta ao modo só leitura).
- O que foi **comprovado em hardware** e o que **não** foi está separado na seção 6, com três tipos de evidência: **teste documentado** (arquivo ou banco), **relato da equipe** (sem registro em arquivo) e **não comprovado**. Em resumo: os módulos foram aprovados em bancada (relatório de hardware, 26/11) e o fluxo RFID → coleta foi comprovado em teste físico isolado (06/12). OLED e LEDs do firmware 0.2.0 não têm registro de teste físico em arquivo.
- **Não existem** neste firmware: servo da tampa, sensor PIR, balança (HX711), HTTPS, relógio de parede (NTP) e os eventos `boot`, `erro_sensor` e `wifi_reconectado`. O servo, o PIR e a balança estão ligados na placa, mas o código não os usa.

Quatro pares que o firmware nunca mistura: **medir × calcular**, **leitura × estado (alerta)**, **UID do cartão × autenticação**, **resposta 201 × coleta registrada**.

---

## 1. Visão geral

**O que o firmware faz.** O ESP32 é o "sensor inteligente" da lixeira. A cada intervalo ele mede a distância até o lixo, lê a temperatura, junta tudo numa leitura e a envia ao Laravel pelo Wi-Fi. Na resposta, o Laravel devolve a ocupação, o estado da lixeira e o próximo intervalo de envio. O ESP32 mostra isso na tela OLED e nos três LEDs. Quando um cartão RFID é aproximado, ele avisa o Laravel, que decide se registra uma coleta.

```
HC-SR04 ─┐
DS18B20 ─┼→ ESP32 ─ Wi-Fi ─ HTTP/JSON (POST /api/v1/telemetria) → Laravel → PostgreSQL → React
RC522  ──┘     ↑                                                      │
               └──────── resposta: ocupação, estado, intervalo ←──────┘
        OLED e LEDs mostram o que o Laravel respondeu
```

**Tecnologias, em linguagem simples.**

- **ESP32:** microcontrolador com Wi-Fi, um "computador minúsculo" que roda um único programa, o firmware. O RenVia usa uma placa de 38 pinos (`board = esp32dev`; a contagem vem do relatório de hardware e do `PINOUT.md`, e o modelo comercial exato da placa não está registrado nos documentos).
- **C++:** a linguagem do firmware. Os arquivos `.h` (cabeçalho) dizem o que um módulo oferece; os `.cpp` trazem o código.
- **Arduino Framework:** conjunto de funções prontas (`digitalWrite`, `millis`, `Serial`, `WiFi`) que torna o ESP32 fácil de programar. Todo programa tem `setup()` (roda uma vez ao ligar) e `loop()` (roda para sempre).
- **PlatformIO:** ferramenta (extensão do VS Code) que baixa as bibliotecas, compila e grava o programa na placa. A configuração está em `firmware/platformio.ini`, com **versões fixadas** de plataforma e bibliotecas, para uma atualização silenciosa não mudar o comportamento.

**Bibliotecas usadas** (`platformio.ini`): ArduinoJson (montar e ler JSON), OneWire e DallasTemperature (DS18B20), Adafruit SSD1306, GFX e BusIO (tela), MFRC522 (RFID). Wi-Fi, HTTPClient, SPI e Preferences (memória NVS) já vêm no ESP32.

**Princípio do firmware: medir e transmitir o dado bruto.** O ESP32 envia `distancia_mm`, `rssi` e `temperatura_c`. Ocupação, estado e alertas são regras de negócio e ficam no Laravel, para poderem ser recalculadas se a regra mudar (mesma ideia do guia do backend).

---

## 2. Organização do código

```
firmware/
├── platformio.ini            placa, versões das bibliotecas, velocidade do serial
├── PINOUT.md                 pinagem e cuidados elétricos
├── README.md                 manual de compilar, gravar e testar
└── src/
    ├── main.cpp              setup(), loop() e as tarefas (Wi-Fi, medição, envio, LEDs, status, comandos)
    ├── config.h              pinos, tempos e limites (nada secreto)
    ├── secrets.h             Wi-Fi, endereço da API e token (LOCAL, fora do Git; há um .example)
    ├── sensor_distancia.*    HC-SR04: 5 disparos, mediana, conversão para mm
    ├── sensor_temperatura.*  DS18B20: leitura sem travar o programa
    ├── tela_oled.*           tela OLED
    ├── leitor_rfid.*         leitor MFRC522: lê o UID do cartão
    ├── coleta_rfid.*         cartão lido → um evento rfid_lido enviado ao Laravel
    ├── cliente_api.*         HTTP/JSON: monta o lote, envia, interpreta a resposta
    ├── fila_leituras.*       fila em RAM das leituras ainda não enviadas
    ├── contador_boot.*       boot_count guardado na memória NVS
    └── *_regras.h, estado_ocupacao.h   regras puras (explicadas abaixo)
```

**Regras puras e `static_assert`.** Arquivos como `estado_ocupacao.h`, `ocupacao_regras.h`, `temperatura_regras.h`, `rfid_regras.h` e `coleta_rfid_regras.h` guardam só decisões (sem hardware): "esse texto é um estado válido?", "essa temperatura vale?". No fim de cada um há dezenas de `static_assert`, que são **testes que o compilador executa a cada build**: se alguém quebrar uma regra, o firmware **nem compila**. É o teste automático possível aqui, porque o ESP32 não roda testes de PC.

**Como o programa funciona: tarefas sem travar.** O `loop()` de `main.cpp` chama uma tarefa atrás da outra, a cada 10 ms. Cada tarefa olha o relógio (`millis()`) e só age quando chegou a hora. Assim o programa "faz várias coisas ao mesmo tempo" sem usar `delay` longo.

| Tarefa (`main.cpp`) | O que faz |
|---|---|
| `tarefaComandos` | lê comandos digitados no monitor serial |
| `tarefaWifi` | conecta e reconecta |
| `SensorTemperatura::atualizar` | avança a leitura do DS18B20 |
| `tarefaMedicao` | uma medição a cada `intervalo_envio_s` e coloca na fila |
| `tarefaEnvio` | envia a fila em lotes, respeitando esperas |
| `tarefaLeds` | acende o LED do estado e apaga quando o estado vence |
| `tarefaStatus` | imprime uma linha de status a cada 10 s |
| `tarefaTela` | entrega os valores à OLED |
| `tarefaRfid` | lê cartão e deixa a coleta decidir o envio |

Os valores de tempo (intervalos, timeouts, esperas) estão **todos** em `config.h`, com comentários.

---

## 3. Funcionalidades na prática

### Medição de distância (HC-SR04)

**O que faz?** Mede a distância do sensor (na tampa) até a superfície do lixo. Arquivo: `sensor_distancia.cpp`.

**Como funciona?**

1. O ESP32 manda um pulso de 10 µs no pino TRIG (GPIO27). O sensor emite ultrassom e o pino ECHO (GPIO34) fica em nível alto pelo tempo que o som levou para ir e voltar.
2. O ESP32 mede essa duração com `pulseIn` (limite de espera de 25 ms; sem eco devolve 0).
3. Repete **5 vezes**, com pelo menos 60 ms entre disparos. Com **menos de 3 ecos válidos** a medição é descartada inteira: nada é enviado e o firmware nunca inventa um 0 nem repete o valor anterior.
4. Ordena os ecos e usa a **mediana**, que ignora um valor isolado errado (um eco perdido, uma reflexão estranha).
5. Converte: `distância_cm = duração_µs × 0,0343 ÷ 2` (som a 343 m/s; divide por 2 porque o som vai e volta). O resultado em **milímetros inteiros** é `distancia_mm`.

**Exemplo.** Eco mediano de 589 µs → 589 × 0,0343 ÷ 2 = 10,10 cm → **`distancia_mm = 101`**. Também seguem no envio `leituras_rejeitadas` (quantos dos 5 disparos não tiveram eco) e o `rssi` do Wi-Fi.

**Como o Laravel calcula a ocupação** (`Lixeira::ocupacaoPara`, no backend). Com a geometria cadastrada da lixeira:

```
ocupação = (altura_útil − distância) ÷ (altura_útil − zona_morta) × 100     (arredondada, entre 0 e 100)
```

Para a REN-001 real (altura útil 118 mm, zona morta 20 mm, 2 L, conferida no banco) e a leitura de papel dentro da lixeira, **101 mm** (eco de ~589 µs): (118 − 101) ÷ (118 − 20) = 0,173 → **17 %**. Foi exatamente o que o banco gravou em 30/11/2026. Acima de 70 % são ≤ 49 mm, e acima de 90 %, ≤ 30 mm. A distância fica gravada exatamente como veio; o firmware nunca vê essa conta.

**Cuidados.** O sensor deve medir com a tampa fechada (se alguém abrir a tampa na hora, a leitura sai errada: o firmware não tem como saber). Os 118 mm da REN-001 estão cadastrados, mas o próprio adendo de 30/11 registra uma divergência com a régua (~150 mm) e uma deriva do vazio (118 → 121–122 mm): a calibração final ainda está pendente. Com leituras gravadas a geometria fica travada (409 no backend).

**Onde está no código?** `sensor_distancia.cpp` (`SensorDistancia::medir`), constantes `DISPAROS_POR_MEDICAO`, `AMOSTRAS_VALIDAS_MINIMAS`, `TIMEOUT_ECO_US` em `config.h`.

**Como demonstrar?** Abrir o monitor serial e digitar `m`: mostra os 5 disparos, os valores ordenados, a mediana e o `distancia_mm`. **Não** entra na fila nem é enviado. Colocar uma superfície plana a 10, 20 e 30 cm e conferir.

**Como explicar ao professor?** "O ESP32 dispara o ultrassom cinco vezes, pega a mediana do tempo de eco e converte em milímetros. Ele manda só a distância. A porcentagem é calculada pelo Laravel com as medidas da lixeira cadastrada."

### Temperatura (DS18B20)

**O que faz?** Lê a temperatura e a acrescenta à leitura de distância, quando há valor válido. Arquivos: `sensor_temperatura.cpp` e `temperatura_regras.h`.

**Como funciona?**

1. O sensor está no GPIO16, ligado em **3,3 V**, com um resistor de 4,7 kΩ entre DATA e 3V3 (pull-up).
2. A conversão leva até 750 ms. Para não travar o programa, o firmware usa uma **máquina de estados**: pede a conversão, segue o `loop()` e só lê o resultado cerca de 800 ms depois. Uma conversão nova começa a cada 10 s, independente do intervalo de envio.
3. No ciclo de medição, a temperatura só entra se for **válida e com no máximo 30 s**. Senão o campo `temperatura_c` é **omitido** do JSON (nunca `null`, `0` nem `85`).
4. **Valores recusados** (`temperatura_regras.h`): `85,0` (valor de fábrica do sensor, conversão não feita), `-127` (sensor mudo ou CRC ruim), `NaN`, e tudo fora de −55 a 125 °C.
5. Sensor ausente não é erro: o firmware avisa uma vez no serial, segue só com a distância e procura de novo a cada 30 s.

**Onde está no código?** `sensor_temperatura.*`, `temperatura_regras.h`, `montarCorpo` em `cliente_api.cpp`.

**Como demonstrar?** Comando `t` no serial: mostra se o sensor foi achado, a última temperatura válida e a idade dela. Se o sensor não responder, o campo some do envio sem impedir a distância (para ver isso, desenergize a placa antes de mexer no fio de dados; nunca desconecte nada com ela ligada).

**Como explicar ao professor?** "A temperatura é um complemento. Se o sensor falhar, o firmware não manda número inventado: omite o campo, e a distância continua sendo enviada normalmente."

### Envio da telemetria

**O que faz?** Leva as leituras ao Laravel. Arquivos: `cliente_api.cpp` (HTTP/JSON), `fila_leituras.cpp` (fila) e `tarefaEnvio` em `main.cpp`.

**Como funciona?**

1. A leitura entra numa **fila em RAM** (200 leituras). A fila serve para guardar leituras medidas sem Wi-Fi ou com a API fora do ar (*store-and-forward*).
2. O envio monta um lote de até **50 leituras**, mais antigas primeiro, e faz `POST /api/v1/telemetria`. O corpo é JSON, montado com ArduinoJson:

```json
{"firmware":"0.2.0","uptime_envio_ms":600000,"leituras":[
  {"boot_count":4,"sequencia":0,"uptime_ms":570000,"distancia_mm":101,
   "rssi":-45,"leituras_rejeitadas":0,"temperatura_c":24.6}]}
```

3. O Laravel responde com um resultado por leitura (`aceita`, `duplicada` ou `rejeitada`; os três são finais e a leitura sai da fila) e com dados extras (trecho que o firmware lê):

```json
{"resultados":[{"indice":0,"boot_count":4,"sequencia":0,"status":"aceita"}],
 "configuracao":{"intervalo_envio_s":30},
 "lixeira":{"estado":"normal","ocupacao_pct":60}}
```

4. O firmware lê só esses campos (ArduinoJson com filtro) e adota o intervalo, o estado e a ocupação.

**Horário sem relógio (modo B).** O ESP32 não tem relógio de parede. Cada leitura leva `uptime_ms` (milissegundos desde que o ESP32 ligou, no instante da medição) e o lote leva `uptime_envio_ms` (o mesmo relógio, lido na hora do envio). O Laravel calcula `medido_em = recebido_em − (uptime_envio_ms − uptime_ms)`. No exemplo, a leitura foi feita 30 s antes de chegar. Como o contador volta a zero a cada reinício, a fila em RAM não sobrevive a um reboot.

**Idempotência: `boot_count` e `sequencia`.** A cada boot o firmware soma 1 ao `boot_count`, guardado na memória **NVS** (que sobrevive a desligar a energia), e confere gravando e relendo. A `sequencia` recomeça em 0 a cada boot e **cada ciclo consome uma**, mesmo o que falhou. A chave `(instalação, boot_count, sequencia)` faz o Laravel reconhecer um reenvio como `duplicada`, sem gravar duas vezes. Nunca se apaga a flash inteira (`pio run -t erase`): isso zeraria o `boot_count` e leituras novas seriam descartadas como duplicadas.

**Como o ESP32 se autentica.** Cada requisição leva o cabeçalho `Authorization: Bearer <id>.<segredo>`. O token é do **dispositivo** (não de um usuário) e fica em `secrets.h`, fora do Git. O firmware confere o formato (id numérico, ponto, segredo de 43 caracteres) e **nunca imprime o token**. No Laravel só o *hash* do token fica no banco. O mesmo token vale para a telemetria e para os eventos RFID.

**Como o ESP32 recebe configurações.** A única configuração que vem do Laravel é `intervalo_envio_s`, definido na lixeira pelo dashboard. Começa em 900 s (padrão) e passa a valer o que cada resposta 200 trouxer; valores abaixo de 10 s são ignorados. O intervalo fica só em RAM: a cada boot volta a 900 s até o primeiro 200. Wi-Fi, endereço da API e token são fixos em `secrets.h`.

**Onde está no código?** `cliente_api.cpp` (`montarCorpo`, `processarResultados`, `classificar`), `fila_leituras.*`, `contador_boot.cpp`, `registrarResultado` e `tarefaEnvio` em `main.cpp`.

**Como demonstrar?** No monitor serial aparecem `[MEDICAO] ... -> fila=1` e `[ENVIO] 1 leituras (...) -> HTTP 200`, e depois `[CONFIG] intervalo de envio: 900 s -> 30 s`. No dashboard, a leitura aparece com o selo REAL.

**Como explicar ao professor?** "O ESP32 guarda cada leitura numa fila e envia em lote com o token do dispositivo. Cada leitura tem um número de boot e de sequência, então se a resposta se perder e ele reenviar, o Laravel reconhece e não grava duas vezes. Como ele não tem relógio, manda 'há quantos ms eu liguei' e o Laravel deduz o horário."

### Erros, reconexão e filas

**O que faz?** Impede que uma falha de rede ou de servidor perca dados ou derrube o dispositivo. Arquivos: `registrarResultado` e `tarefaWifi` em `main.cpp`, `classificar` em `cliente_api.cpp`.

**Wi-Fi.** O ESP32 liga o reconectar automático e, se ficar 30 s sem conexão, força uma nova tentativa. A primeira medição do boot espera até 20 s pelo Wi-Fi (para ter RSSI real). Sem Wi-Fi, as medições continuam entrando na fila com `rssi = -127` (marca "medida sem Wi-Fi"; é o piso da faixa e nunca ocorre com a placa conectada). Quando a rede volta depois de uma falha, a fila é enviada na hora.

**Resposta do servidor → o que o firmware faz:**

| Resposta | Ação |
|---|---|
| 200 | cada leitura com resultado sai da fila; aplica intervalo, estado e ocupação |
| 401 / 403 | token inválido ou dispositivo desativado: mantém a fila, tenta de novo em ~1 h |
| 409 | sem instalação ativa: mantém a fila, tenta em ~15 min |
| 429 | limite de requisições: espera o `Retry-After` (60 s se faltar) |
| 5xx, timeout, sem resposta | mantém a fila, espera crescente de 5, 10, 20 s... até o intervalo de envio |
| 413 | corpo grande: reduz o lote pela metade |
| 400 / 422 | corpo recusado (bug do firmware): até 3 tentativas, depois descarta o lote |
| 404 / 405 / 415 | URL ou configuração errada: mantém a fila, tenta em ~15 min |

**Limites de segurança.** Mínimo de 7 s entre duas requisições, o que dá no máximo 9 por minuto (o servidor aceita 10 por minuto por dispositivo; telemetria e eventos RFID dividem o mesmo limite, e um `static_assert` garante a conta). Timeouts de 5 s para conectar e 10 s para a resposta. Fila cheia descarta a leitura **mais antiga** e avisa no serial.

**Leituras inválidas.** Menos de 3 ecos: descartada, mas a sequência é consumida (um buraco na numeração mostra que aquele ciclo falhou). Falha ao gravar o `boot_count` na NVS: nenhuma leitura é enfileirada naquele boot, porque o contador poderia estar errado. Temperatura inválida: campo omitido.

**Onde está no código?** `main.cpp` (`registrarResultado`, `tarefaWifi`, `tarefaEnvio`), `config.h` (`ESPERA_*`, `TIMEOUT_*`, `CAPACIDADE_FILA`).

**Como demonstrar?** Desligar o roteador por alguns ciclos: `[WIFI] CAIU`, `fila` crescendo no `[STATUS]`. Religar: `[WIFI] conectado` e, em seguida, o lote sai e a fila volta a 0.

**Como explicar ao professor?** "Se a rede cai, o ESP32 não perde as leituras: guarda numa fila e envia quando a rede volta. Cada tipo de erro tem a espera certa, e ele nunca insiste em laço: no máximo 9 requisições por minuto, abaixo do limite de 10 do servidor."

### Tela OLED

**O que faz?** Mostra, num display de 128×64, o que o ESP32 já sabe. Arquivo: `tela_oled.cpp`. A tela é **opcional**: sem ela o firmware mede e envia do mesmo jeito.

```
REN-001            v0.2.0     cabeçalho: rótulo fixo e versão
Ocup.            17%          ocupação que o LARAVEL devolveu (a mesma do dashboard); "--%" se não houver
Temp.          24.6°C         DS18B20 válido e recente; "---" se não houver
WiFi: conectado               ou desconectado
Envio: OK                     aguardando, OK, falha de rede, nao autorizado, sem instalacao...
```

**Como funciona?**

1. A ocupação **vem do Laravel** (`lixeira.ocupacao_pct` da resposta 200). O firmware não calcula nada: `ocupacao_regras.h` só decide se o valor pode ser mostrado.
2. Só vale um **número inteiro de 0 a 100**. `null`, texto, decimal ou fora da faixa viram `--%`.
3. **Nunca aparece `0%` por falta de informação**: sem confirmação (logo depois do boot, lixeira sem leitura, coleta real aguardando nova medição) a tela mostra `--%`.
4. O valor **vence** depois de 3 × `intervalo_envio_s` sem nova confirmação (90 s com intervalo de 30 s) e volta a `--%`.
5. Ao ligar, a tela mostra por 3 s o nome, a versão e uma moldura nas quatro bordas, só para conferir o painel.
6. O desenho é refeito no máximo uma vez por segundo e só se o texto mudou. A fonte não tem acentos. Quando um cartão RFID é lido, duas linhas de aviso substituem as de Wi-Fi e envio por cerca de 5 s.

**Layout travado pelo compilador.** As posições de cada linha ficam em `Layout` (`tela_oled.cpp`) e `static_assert` impedem texto cortado ou sobreposto (inclusive `100%`).

**Opcional de verdade.** O firmware sonda o endereço I2C 0x3C e depois 0x3D; sem resposta, registra no serial e segue. Uma sondagem nova a cada 30 s.

**Como demonstrar?** Ligar a placa e ver a abertura. Depois do primeiro envio com sucesso, `Ocup.` troca de `--%` para o número. Comparar com a ocupação operacional do dashboard.

**Como explicar ao professor?** "A tela só mostra. A ocupação é a mesma que o Laravel mostra no dashboard, devolvida na resposta do envio. Sem informação confiável, ela mostra `--%`, nunca um zero que pareça lixeira vazia."

### LEDs de estado

**O que faz?** Três LEDs mostram o **estado da lixeira**: verde = normal (GPIO17), amarelo = atenção (GPIO25), vermelho = crítico (GPIO4). Um de cada vez. Arquivo: `estado_ocupacao.h` e `tarefaLeds` em `main.cpp`.

**Como funciona?**

1. O Laravel devolve `lixeira.estado` (`normal`, `atencao` ou `critico`), **derivado dos alertas abertos** da lixeira. O firmware **não recalcula** limiares nem histerese.
2. `EstadoOcupacao::interpretar` aceita só esses três textos, exatamente. Qualquer outra coisa (maiúscula, texto novo, `null`) é **desconhecido**.
3. **Estado desconhecido, ausente, inválido ou vencido = todos os LEDs apagados.** Nunca verde por padrão: "sem informação" não é "normal".
4. O estado vale 3 × `intervalo_envio_s` desde a resposta que o trouxe. Sem nova confirmação (Wi-Fi caído, API fora, sensor sem leitura), os LEDs apagam. Falha de rede ou resposta que não seja 200 nunca muda o estado.
5. A cada boot os três acendem por meio segundo (teste de fiação) e apagam até o Laravel confirmar o estado. Os LEDs **não** indicam Wi-Fi nem envio; isso está na OLED e no serial.
6. Por causa da histerese vinda do servidor, o LED mostra o estado dos **alertas**, não a faixa da última leitura: com a lixeira em atenção, 69 % continua amarelo (o alerta só fecha abaixo de 65 %).

**Onde está no código?** `estado_ocupacao.h` (regras e `static_assert`), `adotarNivel` e `tarefaLeds` em `main.cpp`.

**Como demonstrar?** Comando `l` no serial: autoteste, verde, amarelo e vermelho por 2 s cada, sem medir nem enviar. Com a lixeira enviando, o LED acompanha o estado no dashboard (com atraso de até um ciclo de envio).

**Como explicar ao professor?** "Quem decide a cor é o Laravel, pelos alertas. O ESP32 só acende o LED correspondente. Se ele perde contato por tempo demais, apaga tudo, porque uma luz verde antiga seria uma afirmação que ninguém confirmou."

### Leitor RFID e coleta

**O que faz?** Quando um cartão é aproximado do leitor MFRC522, o ESP32 manda um evento `rfid_lido` ao Laravel, que decide se registra uma **coleta** (esvaziamento da lixeira). Arquivos: `leitor_rfid.cpp` (leitura), `coleta_rfid.cpp` e `coleta_rfid_regras.h` (envio e interpretação da resposta).

**Como funciona?**

1. O leitor usa o barramento SPI (SS 5, RST 14, SCK 18, MISO 19, MOSI 23), alimentado em **3,3 V**. A cada 250 ms o firmware procura um cartão e lê o **UID** (número de série do cartão, em hexadecimal maiúsculo, de 4, 7 ou 10 bytes). Um cartão parado sobre o leitor é lido **uma vez**.
2. A coleta evita repetição: o mesmo UID em 10 s é ignorado; só um cartão fica pendente por vez; e o cartão que não consegue ser enviado em 20 s é **descartado** (nunca se envia uma leitura velha).
3. O evento só sai quando é seguro: há Wi-Fi, **não há leituras de telemetria na fila** (a telemetria vai primeiro), passaram 7 s desde a última requisição e não há espera por falha anterior.
4. O envio é um `POST /api/v1/eventos` com o mesmo token da telemetria:

```json
{"tipo":"rfid_lido","uptime_ms":123456,"uptime_envio_ms":125456,"payload":{"uid":"769F8C06"}}
```

   O corpo não leva lixeira, usuário nem horário de coleta: o Laravel descobre a lixeira pela instalação ativa do token e a pessoa pelo cartão cadastrado.
5. **HTTP 201 não significa "coleta registrada".** 201 quer dizer "o evento foi gravado". O resultado da coleta vem em `coleta.resultado` (`registrada`, `duplicada`, `cartao_desconhecido`, `recusada`...). O firmware só diz "registrada" quando o servidor disse `registrada`; um 201 sem esse campo, ou com valor desconhecido, vira "Resposta inesperada" (incerto). O `static_assert` de `coleta_rfid_regras.h` confere todos esses casos.
6. Cada resultado tem um texto no serial e duas linhas na OLED (por exemplo "Coleta registrada / Aguarde nova medicao" ou "Cartao nao cadastrado / Nenhuma coleta criada"). O UID aparece só na linha de leitura do serial.
7. **Sem reenvio automático.** Eventos não têm chave de idempotência: se a resposta se perder (timeout), o resultado é **incerto** e o firmware não reenvia; espera 15 s e aceita um novo cartão. O POST bloqueia o `loop()` por até cerca de 9 s.

**O UID não é autenticação.** É um número de série que pode ser copiado. A confiança vem do token do dispositivo somado ao cartão **cadastrado em um usuário ativo da organização da lixeira**, o que o Laravel confere. Cartão desconhecido grava o evento, mas não cria coleta. O vínculo cartão–usuário é feito no Laravel (`php artisan renvia:vincular-cartao`), nunca pelo firmware.

**Opcional e isolado.** Sem o módulo, o firmware segue igual (nova sondagem a cada 30 s). Uma falha do RFID não interrompe medição, fila, OLED, LEDs nem Wi-Fi. Os LEDs não participam da coleta: depois dela, só mudam quando a próxima resposta da telemetria trouxer o estado novo.

**Cuidado.** Com a flag ligada e o firmware apontando para a API principal, um cartão cadastrado **registra uma coleta real**, e coleta não tem rota de exclusão. Por isso o teste físico foi feito em banco isolado (seção 5).

**Onde está no código?** `leitor_rfid.cpp`, `rfid_regras.h`, `coleta_rfid.cpp`, `coleta_rfid_regras.h`, `ClienteApi::enviarEventoRfid` em `cliente_api.cpp`, constantes `ANTIREPETICAO_RFID_MS`, `VALIDADE_CARTAO_PENDENTE_MS`, `ESPERA_APOS_FALHA_RFID_MS` em `config.h`.

**Como demonstrar?** Aproximar um cartão cadastrado: `[COLETA] HTTP 201 ... coleta.resultado=registrada` e a OLED mostra "Coleta registrada". Aproximar um cartão sem cadastro: "Cartao nao cadastrado", sem coleta. **Só em ambiente de teste.** Depois, conferir a coleta no painel de coletas do detalhe da lixeira.

**Como explicar ao professor?** "O ESP32 lê o número do cartão e pergunta ao Laravel. Quem decide é o Laravel: ele confere se o cartão é de um operador ativo daquela organização. O número do cartão sozinho não prova nada, porque pode ser copiado."

### Comandos do monitor serial

Para diagnóstico, no monitor serial (115200, "Nova linha"): `m` mede agora (não envia), `t` estado do DS18B20, `s` status, `l` autoteste dos LEDs, `h` testa a API (`GET /api/v1/health`, sem token e sem gravar), `?` ajuda. A linha de status, a cada 10 s, traz fila, distância, temperatura, RSSI, Wi-Fi, OLED, RFID, coleta, estado dos LEDs, ocupação, situação do envio e memória livre.

---

## 4. Fluxos completos

Legenda: **[E]** ESP32 · **[B]** Laravel · **[D]** PostgreSQL · **[F]** React.

### Fluxo 1 — Uma medição chega ao dashboard

1. **[E]** `tarefaMedicao` dispara o HC-SR04 cinco vezes, calcula a mediana e obtém `distancia_mm` (101). Junta RSSI e temperatura (se válida) e coloca na fila com `boot_count` e `sequencia`.
2. **[E]** `tarefaEnvio` monta o JSON e faz `POST /api/v1/telemetria` com o token do dispositivo.
3. **[B]** O middleware do dispositivo confere o token, acha a instalação ativa e valida a leitura. O horário é deduzido de `uptime_ms`.
4. **[D]** A leitura é gravada com `ocupacao_pct` calculada (17 %). Se a chave `(instalação, boot_count, sequencia)` já existir, vira `duplicada`.
5. **[B]** O serviço de alertas avalia a leitura e, depois do commit, o Laravel lê o estado e a ocupação da lixeira.
6. **[B→E]** A resposta 200 traz o resultado, `intervalo_envio_s`, `lixeira.estado` e `lixeira.ocupacao_pct`.
7. **[E]** A leitura sai da fila; o intervalo é aplicado; a OLED passa a mostrar `Ocup.: 17%` e o LED do estado acende.
8. **[F]** Em até 30 s o React refaz a consulta e o dashboard mostra a nova ocupação.

### Fluxo 2 — A lixeira enche e o LED muda

1. A lixeira passa de 70 % de ocupação; o ESP32 envia a distância correspondente.
2. **[B]** O Laravel abre o alerta de atenção, e a resposta passa a trazer `lixeira.estado = "atencao"`.
3. **[E]** `adotarNivel` registra `[NIVEL] ... normal -> atencao` e o LED amarelo acende (o verde apaga).
4. Se a ocupação sobe a 90 %, o Laravel abre o crítico e o LED vermelho acende. Na descida, a histerese mantém o estado até a ocupação cair abaixo do limite de fechamento.
5. Se o ESP32 deixar de receber 200 por mais de 3 × o intervalo, os LEDs apagam.

### Fluxo 3 — Aproximar o cartão e registrar a coleta

1. **[E]** O leitor lê o UID; `ColetaRfid::cartaoLido` aplica a antirrepetição e guarda o cartão como pendente.
2. **[E]** Quando não há telemetria na fila nem espera, a OLED mostra "Cartao lido / Enviando coleta..." e o ESP32 faz `POST /api/v1/eventos`.
3. **[B]** O Laravel grava o evento, confere se o UID pertence a um usuário ativo da organização da lixeira, aplica a janela de 60 s e as regras de leitura, e cria a coleta.
4. **[D]** Nova linha em `eventos` e, se aprovada, em `coletas` (origem `rfid`), e os alertas abertos são resolvidos pela coleta.
5. **[B→E]** A resposta 201 traz `coleta.resultado = registrada`.
6. **[E]** Serial e OLED mostram "Coleta registrada / Aguarde nova medicao".
7. **[F]** O dashboard mostra a coleta; numa lixeira real, a ocupação fica "aguardando confirmação" até a próxima leitura do ESP32.

### Fluxo 4 — O Wi-Fi cai e volta

1. **[E]** `tarefaWifi` detecta `[WIFI] CAIU`. As medições continuam, entram na fila com `rssi = -127`.
2. **[E]** Passados 90 s sem confirmação, os LEDs apagam e a OLED volta a `--%`.
3. **[E]** Com 30 s sem conexão, o firmware força nova tentativa.
4. **[E]** Ao reconectar, esvazia a fila em lotes de até 50, a cada 7 s no mínimo.
5. **[B]** O Laravel calcula o `medido_em` de cada leitura pelo `uptime`, então, enquanto o ESP32 não reiniciou, as antigas entram com o horário certo; leituras já recebidas voltam `duplicada`.
6. **[E]** A primeira resposta 200 devolve estado e ocupação, e LEDs e OLED voltam.

---

## 5. Pinout, alimentação e cuidados elétricos

**Pinos usados** (`config.h`, conferidos com `PINOUT.md`; o `config.h` **não compila** se um pino do RFID colidir com outro módulo ou cair em pino reservado):

| Módulo | Pinos (GPIO) | Alimentação | Cuidado |
|---|---|---|---|
| HC-SR04 | TRIG 27, ECHO 34 | **5 V** | O ECHO sai em 5 V e o GPIO34 aguenta 3,3 V: **divisor** de 1 kΩ (série) e 2 kΩ (para o GND). GPIO34 só serve de entrada |
| LED vermelho / verde / amarelo | 4 / 17 / 25 | pino do ESP32 | resistor de 330 Ω em cada um |
| DS18B20 | DATA 16 | **3,3 V** | pull-up de 4,7 kΩ entre DATA e **3V3** (no 5 V a linha chegaria ao ESP32 com 5 V) |
| OLED SSD1306 | SDA 21, SCL 22 (I2C) | 3,3 V | endereço 0x3C (o firmware também tenta 0x3D) |
| RC522 (RFID) | SS 5, RST 14, SCK 18, MISO 19, MOSI 23 (SPI) | **3,3 V** | **nunca em 5 V** (queima); IRQ não ligado |
| Servo (GPIO13), PIR (26), HX711 (33 e 32) | ligados na placa | — | **não usados** pelo firmware 0.2.0; o GPIO13 só fica em nível baixo |

**Alimentação** (relatório de hardware, seção 3): uma fonte só, carregador de **5 V e pelo menos 2 A**, pela USB do ESP32; a placa distribui 5 V e 3,3 V. O carregador e a USB do computador **nunca** podem estar ligados ao mesmo tempo (o diodo de proteção entre as duas não foi confirmado). A USB do computador serve para gravar e ver o serial; testes longos, só no carregador.

**Regra de segurança:** nunca ligar, soltar ou trocar fios e módulos com o ESP32 energizado (USB ou carregador conectado). Desenergize primeiro, mexa na fiação, confira os pinos e só então religue. O RC522 só no 3V3.

**Outros cuidados.** Evitar os pinos 0, 2, 12 e 15 (inicialização; o 12 trava a placa se for forçado a nível alto) e nunca usar TX, RX e os pinos da flash. O GPIO5 (RFID) é pino de inicialização: não deve ser forçado a nível baixo por um fio. Se o ESP32 reiniciar sozinho, o serial mostra o motivo no boot (`BROWNOUT` indica queda de tensão: conferir a alimentação).

---

## 6. O que já foi comprovado no hardware físico

Quatro níveis, do mais forte ao mais fraco, e três tipos de evidência: **documentada** (arquivo ou banco que qualquer um pode conferir), **relato da equipe** (aconteceu, segundo a equipe, mas não há registro em arquivo) e **não comprovada**. Sem arredondar para cima.

**A. Compila (conferido em 07/12/2026).** `pio run` terminou com sucesso: RAM 15,8 % (51.884 de 327.680 bytes) e flash 67,2 % (880.481 de 1.310.720 bytes). Todas as regras puras passam pelos `static_assert`. Compilar não prova funcionamento na placa.

**B. Bancada: módulos aprovados** (*Relatório de hardware*, 26/11/2026, versão 3, `docs/hardware/`). Cada módulo foi testado em protoboard e depois na placa final, com os sketches de bancada pela Arduino IDE (não com este firmware):

| Módulo | Situação no relatório |
|---|---|
| ESP32 e Wi-Fi | aprovado, sinal de −40 a −49 dBm, sem quedas |
| LEDs, RFID RC522, DS18B20, OLED (0x3C) | aprovados; RFID lendo tags (clone, versão 0x82) |
| HC-SR04 | aprovado **em bancada**; confirmar na base com o divisor soldado (régua a 10, 20 e 30 cm) |
| Balança (HX711) | calibração pendente (fora do firmware) |

Pendências do próprio relatório: medir a distância do fundo vazio com a tampa fechada, teste integrado de 1 hora no carregador de 2 A e investigar um reinício aos 240 s no primeiro teste integrado (que estava na USB do computador).

**B2. Ciclo físico de telemetria (30/11/2026, firmware 0.1.0 na época; evidência documentada).** Relatório `renvia_2026-11-30_094408_MVP-FISICO-VALIDADO` e adendo de envio periódico, na pasta `RenVia-backups` (fora do Git), com auditoria do banco `renvia`:

- Lixeira vazia 118 mm → **0 %**; papel dentro 101 mm → **17 %**; papel retirado 118 mm → **0 %**. A fórmula `(118 − d) × 100 / 98` bate em todas as leituras (0 divergências), todas do dispositivo `real` ESP32-001.
- Envio periódico automático: duas leituras do mesmo boot a **899 s** uma da outra (intervalo de 900 s), sem reinício entre elas (provado pelo `boot_count` igual e sequências 0 e 1) e sem duplicação nem rejeição.
- O que o adendo marca como **relato** (monitor serial, fora do banco): 5/5 amostras válidas e fila zerada após o envio.
- Pendências que o próprio adendo lista: teste de longa duração, queda de Wi-Fi com fila, outra rede, alertas com hardware real e a calibração da geometria.

**Estado do banco `renvia` conferido em 07/12/2026** (consulta somente leitura): 564 leituras de dispositivos `real`, 467 delas com temperatura; o ESP32-001 reporta firmware **0.2.0** (então o 0.2.0 foi gravado e está enviando); a REN-001 teve 2 alertas de atenção, ambos encerrados por histerese (alerta com hardware real); há 2 coletas com `origem = rfid` e 1 cartão vinculado a um usuário. Esse banco também contém leituras simuladas, por isso o filtro por `tipo = real` é obrigatório em qualquer análise do dado físico.

**C. Firmware 0.2.0 na placa: teste físico RFID (06/12/2026).** Feito em ambiente **isolado** (banco `renvia_fisico` e API de teste própria, fora do repositório), para não gravar coleta no banco real. Pelo registro `evidencia_teste_rfid.txt` e pelo baseline do teste:

- Antes dos toques, o banco de teste já tinha **23 leituras** do dispositivo de teste, com intervalo de 30 s. O script de preparação não cria leituras: elas chegaram pela API, enviadas pelo ESP32.
- Cartão **cadastrado** (`769F8C06`): **1 evento `rfid_lido` e 1 coleta** com `origem = rfid`, `ocupacao_antes = 59`.
- Cartão **sem cadastro** (`6C12DB06`): **1 evento de auditoria e nenhuma coleta**.
- Nenhum alerta gerado, e a verificação pós-teste do script terminou validada.

**Relato da equipe, sem registro em arquivo (não afirmar como teste documentado):**

- **Carregador USB Samsung de 5 V:** a equipe relata ter alimentado a placa assim. Não há documento nem log desse teste. O que o banco prova é uma execução contínua máxima de ~50 min do ESP32-001, não de 1 hora.
- **OLED mostrando `Ocup.` em % e LEDs de estado** do firmware 0.2.0: relato de que funcionam, sem captura de tela, foto ou log. Os dados que alimentam os dois (estado e ocupação devolvidos pelo Laravel) estão no código e testados no backend.
- **Coleta RFID aparecendo no histórico da REN-001 no frontend:** o dado existe no banco (2 coletas RFID) e a tela de coletas o lista, com a origem "RFID"; há relato de ter sido visto, sem captura arquivada.

**Não comprovado em placa:** as mensagens da OLED e do serial durante os toques; `duplicada` e `recusada` com cartão físico; falha de API durante a coleta; teste prolongado de 1 hora; reinício e retomada com fila; queda de Wi-Fi com envio em lote na volta; e a calibração final da geometria. Se forem testados antes da apresentação, registrar o resultado aqui.

---

## 7. Limitações conhecidas e melhorias futuras

**Limitações atuais (verificadas no código):**

- **Fila em RAM:** queda de energia ou reinício perde o que não foi transmitido, e o modo B não permitiria reenviar depois (o `uptime` zera).
- **HTTP bloqueante:** durante um envio, o `loop()` fica parado (até ~15 s na telemetria, ~9 s num evento RFID). LEDs, medição e OLED esperam.
- **Sem HTTPS:** o token trafega em texto claro na rede local (o firmware só aceita `http://`).
- **Sem relógio de parede:** o horário é deduzido do `uptime`; não há NTP.
- **Intervalo não persistido:** a cada boot vale 900 s até o primeiro 200.
- **Estado dos LEDs e ocupação da OLED chegam só com a resposta do envio:** uma mudança no Laravel leva até um ciclo para aparecer.
- **Eventos RFID sem idempotência:** timeout deixa o resultado incerto e não há reenvio automático.
- **UID do cartão não autentica ninguém** e vai em texto claro; a decisão é do Laravel.
- **Coleta ligada no código:** quem gravar este firmware apontando para a API principal registra coletas reais ao aproximar um cartão cadastrado.
- **A ocupação depende da geometria cadastrada.** A REN-001 está cadastrada com 118 mm de altura útil, mas a calibração com a lixeira montada continua pendente (régua ~150 mm e deriva do vazio de 118 para 121–122 mm, adendo de 30/11); até fechar isso, o percentual é uma boa estimativa, não uma medida final.
- **Tampa aberta durante a medição** gera leitura errada; sem servo nem PIR, o firmware não sabe.
- **401/403 esperam ~1 h** para nova tentativa (corrigir o token exige reiniciar a placa).
- **Rótulo `REN-001` da OLED é fixo** no `config.h`; se o ESP32 mudar de lixeira, a tela mostra o rótulo antigo até editar o código.
- **Eco espúrio:** o Laravel agora abre e fecha alertas com uma leitura só. Se o sensor real oscilar, a correção prevista é filtrar no firmware (mais amostras ou mediana maior), não no backend.

**Melhorias futuras (ideias; nada disto está implementado):**

- Usar HTTPS (previsto no contrato de telemetria como pendência) e sincronizar o relógio (NTP).
- Enviar os eventos `boot`, `erro_sensor` e `wifi_reconectado`, que o contrato já prevê.
- Fila que sobreviva a reinício, e guardar o intervalo na NVS.
- Tirar o POST de dentro do `loop()` para o programa não parar durante o envio.
- Acrescentar servo e PIR (tampa automática) e a balança HX711, que exige um fluxo de calibração próprio.
- Calibrar com a lixeira montada (fundo vazio) e medir o teste prolongado de 1 hora.

---

## 8. Perguntas prováveis dos professores

**1. O ESP32 já envia dados reais ao Laravel?**
"Sim. O firmware 0.2.0 envia telemetria por HTTP/JSON com token próprio e recebe ocupação, estado e intervalo na resposta. Em 06/12 o ESP32 enviou leituras a uma API de teste isolada e registrou coleta por RFID. O dashboard principal ainda mostra, em sua maioria, dados simulados, identificados com o selo SIMULADO."

**2. Onde é calculada a porcentagem de ocupação?**
"No Laravel, nunca no ESP32. O ESP32 manda a distância em milímetros; o Laravel aplica `(altura útil − distância) ÷ (altura útil − zona morta) × 100` com as medidas da lixeira. A OLED mostra o número que o Laravel devolveu."

**3. Por que o ESP32 não calcula?**
"Para o dado bruto ficar guardado e o cálculo poder ser refeito se a regra ou a calibração mudar. E para o dashboard, a OLED e os LEDs sempre mostrarem a mesma coisa."

**4. Como o HC-SR04 mede a distância?**
"Manda ultrassom e mede o tempo do eco. A distância é tempo × 0,0343 ÷ 2, em cm, porque o som vai e volta. São cinco disparos e a mediana, para ignorar um valor errado."

**5. O que acontece se o sensor falhar?**
"Com menos de 3 ecos válidos a medição é descartada: nada é enviado e nada é inventado. A falha de temperatura só omite a temperatura."

**6. Como o ESP32 prova quem é?**
"Com um token de dispositivo no cabeçalho `Authorization: Bearer`. Ele fica em `secrets.h`, fora do Git. No banco do Laravel só existe o hash. O ESP32 não é tratado como usuário."

**7. E se a internet cair?**
"As leituras ficam numa fila de 200 posições e saem em lote quando a rede volta. Cada uma tem `boot_count` e `sequencia`, então um reenvio não duplica. Se a fila encher, a mais antiga é descartada. A fila está só em RAM: um reinício a perde."

**8. Como as leituras recebem horário se o ESP32 não tem relógio?**
"Ele manda há quantos milissegundos estava ligado quando mediu e quando enviou. O Laravel subtrai a diferença do horário em que recebeu."

**9. De onde vem a cor do LED?**
"Do Laravel. A resposta traz `normal`, `atencao` ou `critico`, derivado dos alertas abertos. O ESP32 só acende o LED correspondente e apaga tudo se o estado for desconhecido ou vencer."

**10. Por que a OLED mostra `--%` em vez de 0 %?**
"Porque 0 % significaria lixeira vazia. Sem informação confirmada, mostrar zero seria afirmar algo que ninguém verificou."

**11. O cartão RFID é uma senha?**
"Não. O número do cartão pode ser copiado. Quem decide se há coleta é o Laravel, que confere se o cartão pertence a um usuário ativo da organização da lixeira."

**12. Por que HTTP 201 não basta para dizer que a coleta foi registrada?**
"201 só diz que o evento foi gravado. O resultado da coleta vem num campo à parte, `coleta.resultado`. O firmware só mostra 'Coleta registrada' quando o servidor diz `registrada`."

**13. O que já foi testado de verdade na placa?**
"Na bancada, os módulos foram aprovados individualmente (relatório de 26/11). Em 30/11, o ciclo físico completo foi comprovado no banco: lixeira vazia 0 %, papel dentro 17 %, papel retirado 0 %, e envio automático a cada 900 s. Em 06/12, o fluxo do cartão à coleta foi comprovado num teste isolado e hoje o banco tem 2 coletas RFID. O que a equipe relata mas não registrou em arquivo (carregador Samsung, OLED em % e LEDs) eu digo que é relato. Ainda faltam o teste prolongado de 1 hora e a calibração final da altura da lixeira."

---

## 9. Glossário

- **Firmware:** programa que roda dentro do microcontrolador, ligado direto ao hardware.
- **ESP32:** microcontrolador com Wi-Fi usado no RenVia.
- **GPIO:** pino de uso geral do ESP32, que pode ser entrada ou saída.
- **Arduino Framework:** funções prontas (`digitalWrite`, `millis`, `Serial`, `WiFi`) para programar o ESP32.
- **PlatformIO:** ferramenta que baixa bibliotecas, compila e grava o firmware.
- **`setup()` / `loop()`:** o que roda uma vez ao ligar / o que roda sem parar.
- **`millis()`:** milissegundos desde que o ESP32 ligou; base de todas as esperas sem `delay` longo.
- **`static_assert`:** teste que o compilador faz ao compilar; se falhar, o firmware não compila.
- **NVS:** memória do ESP32 que sobrevive a desligar a energia; guarda o `boot_count`.
- **HC-SR04:** sensor de ultrassom que mede distância pelo tempo do eco.
- **Mediana:** valor do meio de uma lista ordenada; ignora valores isolados errados.
- **Zona morta:** faixa junto ao sensor onde ele não mede bem; distância nela conta como 100 %.
- **Divisor de tensão:** dois resistores que reduzem 5 V para ~3,3 V, para proteger o pino do ESP32.
- **Pull-up:** resistor que mantém uma linha em nível alto quando ninguém a puxa para baixo.
- **DS18B20:** sensor de temperatura digital que fala pelo protocolo 1-Wire.
- **I2C:** barramento de dois fios (SDA e SCL) usado pela tela OLED.
- **SPI:** barramento de quatro fios usado pelo leitor RFID.
- **OLED SSD1306:** tela pequena de 128×64 pixels.
- **RFID / UID:** leitura por proximidade / número de série do cartão (copiável, não é senha).
- **RSSI:** intensidade do sinal Wi-Fi, em dBm (−40 é forte, −90 é fraco).
- **JSON:** formato de texto para trocar dados (`{"distancia_mm":101}`).
- **Token Bearer:** segredo enviado em cada requisição para provar quem é o dispositivo.
- **Store-and-forward:** guardar a leitura e enviar quando a rede voltar.
- **Idempotência:** reenviar a mesma leitura não a duplica (`boot_count` + `sequencia`).
- **`boot_count` / `sequencia`:** contador de inicializações (na NVS) / contador de leituras desde o boot.
- **Modo B (uptime):** o ESP32 manda tempo desde que ligou, e o Laravel deduz o horário real.
- **Histerese:** margem que evita que o estado abra e feche toda hora perto de um limiar (vem do Laravel).
- **Estado × ocupação:** estado vem dos alertas abertos (normal, atenção, crítico); ocupação é o percentual.
- **Brownout:** reinício causado por queda de tensão na alimentação.
