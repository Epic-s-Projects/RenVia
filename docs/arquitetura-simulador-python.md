# RenVia — Arquitetura do simulador Python

Guia para quem precisa entender, explicar e defender a pasta `RenVia/simulador/` (o **simulador de dispositivos em Python**). Pressupõe que você já leu, ao menos, a seção 1 de `docs/arquitetura-backend.md` (o caminho de uma requisição de telemetria no Laravel).

**Como ler.** A seção 1 diz o que o simulador é e o que não é. A seção 4 (arquivos JSON de estado) é a mais cobrada em perguntas e a mais fácil de explicar errado: leia com calma. A seção 9 compara o simulador Python com o simulador manual do dashboard, e a 10 traz o roteiro oral para a apresentação.

**Este documento não repete o que já está escrito em outro lugar.** Ele remete a:

- `simulador/README.md` (275 linhas): passo a passo de uso, campanhas, o que aconteceu na regeneração do histórico de 30 dias, desvios registrados (D4, D13) e pendências. Chamado de **README do simulador**.
- `docs/api/contrato-telemetria.md` (**contrato**): formato do `POST /api/v1/telemetria`, idempotência (§8), guia do simulador (§13), retentativas (§12.3).
- `docs/api/contrato-simulacao.md`: o simulador manual do dashboard (seção 9 deste documento).
- `CLAUDE.md`: decisões do projeto (principalmente §10.1, §11.2, §11.6, §12.1, §13 e §14).

**Convenção de rótulos.** Quando o texto afirma algo, ele diz de onde vem: **Implementado** (visto no código), **Decisão documentada** (registrada em CLAUDE.md, contrato ou README, com a referência), **Justificativa inferida** (por que a escolha faz sentido; não é registro de reunião), **Limitação conhecida** e **Futuro** (não existe).

**Escopo e método.** Escrito por leitura do código em 19/11/2026. Nenhum comando do simulador, do Laravel ou dos testes foi executado para escrever este documento. Os arquivos `simulador/config.toml` e as credenciais não foram lidos (podem ter segredo); de `simulador/estado/` só foi lida a **estrutura** (nomes de campos), para conferir o que o código escreve.

**Estado do hardware e do firmware (leia antes dos fluxos).**

| Situação | O que existe hoje |
|---|---|
| **Implementado** | A API de telemetria, os alertas, o dashboard e os dois simuladores (Python e manual do dashboard). |
| **Firmware real** | `firmware/src/main.cpp` (156 linhas): conecta ao Wi-Fi, mede a distância com o HC-SR04 a cada segundo e mostra o valor no display OLED. **Ainda não envia nada à API:** não monta JSON, não usa HTTP, não guarda `boot_count` na NVS e não mantém fila de reenvio. |
| **Simulado** | Tudo o que hoje chega à API vem dos simuladores. Leituras simuladas são sintéticas, não medições físicas. |
| **Futuro** | A integração ESP32 → HTTP/JSON descrita no contrato de telemetria (comportamento esperado do firmware: NVS, fila, reenvio) é **especificação**, ainda sem implementação em firmware. |
| **Limitação conhecida** | A fórmula de ocupação, o `FATOR_OFFLINE` e a estratégia de relógio do ESP32 (`CLAUDE.md` §11.3) só poderão ser validados quando o hardware real enviar dados. |

Onde este documento diz "o ESP32 envia", leia como o **contrato** que o firmware deverá cumprir, exercitado hoje pelos simuladores.

---

## Sumário

1. [Objetivo e visão geral](#1-objetivo-e-visão-geral)
2. [Guia dos arquivos](#2-guia-dos-arquivos)
3. [Os módulos do pacote renvia_sim](#3-os-módulos-do-pacote-renvia_sim)
   - [3.1 A linha de comando](#31-a-linha-de-comando)
   - [3.2 Configuração](#32-configuração)
   - [3.3 Credenciais](#33-credenciais)
   - [3.4 Tempo](#34-tempo)
   - [3.5 Perfis](#35-perfis)
   - [3.6 Mundo](#36-mundo)
   - [3.7 Sensor](#37-sensor)
   - [3.8 Estado](#38-estado)
   - [3.9 Cliente HTTP](#39-cliente-http)
   - [3.10 Emissor](#310-emissor)
   - [3.11 Testes](#311-testes)
4. [Os arquivos JSON de estado](#4-os-arquivos-json-de-estado)
   - [4.1 Por que existem](#41-por-que-existem)
   - [4.2 Quem cria e quando é atualizado](#42-quem-cria-e-quando-é-atualizado)
   - [4.3 Campos reais](#43-campos-reais)
   - [4.4 Exemplo didático](#44-exemplo-didático)
   - [4.5 Como o estado permite retomar a execução](#45-como-o-estado-permite-retomar-a-execução)
   - [4.6 Arquivo ausente e arquivo corrompido](#46-arquivo-ausente-e-arquivo-corrompido)
   - [4.7 Estado local e histórico no PostgreSQL](#47-estado-local-e-histórico-no-postgresql)
   - [4.8 JSON em arquivo e JSON enviado por HTTP](#48-json-em-arquivo-e-json-enviado-por-http)
   - [4.9 Sequência boot_count e idempotência](#49-sequência-boot_count-e-idempotência)
   - [4.10 O limite do mecanismo](#410-o-limite-do-mecanismo)
   - [4.11 O arquivo de estado da carga de demonstração](#411-o-arquivo-de-estado-da-carga-de-demonstração)
5. [Como as leituras são geradas](#5-como-as-leituras-são-geradas)
6. [Fluxo de execução passo a passo](#6-fluxo-de-execução-passo-a-passo)
7. [Como os dispositivos simulados nascem (lado Laravel)](#7-como-os-dispositivos-simulados-nascem-lado-laravel)
8. [A carga de demonstração](#8-a-carga-de-demonstração)
9. [Comparação com o simulador manual](#9-comparação-com-o-simulador-manual)
10. [Como apresentar o simulador Python ao professor](#10-como-apresentar-o-simulador-python-ao-professor)
11. [Decisões arquiteturais](#11-decisões-arquiteturais)
12. [Glossário](#12-glossário)
13. [Como estudar esta parte do código](#13-como-estudar-esta-parte-do-código)
14. [Perguntas que o professor pode fazer](#14-perguntas-que-o-professor-pode-fazer)
15. [Observações encontradas durante a documentação](#15-observações-encontradas-durante-a-documentação)

---

## 1. Objetivo e visão geral

### O problema que ele resolve

O RenVia precisa de leituras de lixeiras para desenvolver o dashboard, os gráficos, os alertas e a fila de coleta. Mas existe **um** ESP32 físico (a REN-001, dispositivo `real`), e uma lixeira real leva dias para encher. Sem dados, não há como testar o debounce de alertas (3 leituras seguidas, `CLAUDE.md` §12.1), a ordenação por ocupação, o gráfico de 30 dias nem o comportamento com 20 lixeiras.

O simulador Python resolve isso **fingindo ser um ESP32**: ele gera leituras sintéticas de distância (o dado bruto do HC-SR04) e as envia ao Laravel pela **mesma API HTTP** que o firmware usará, `POST /api/v1/telemetria`, com o mesmo cabeçalho de autenticação e o mesmo formato JSON (`simulador/README.md`, abertura; contrato §13).

### O que o simulador é, em uma frase

Um **cliente HTTP de linha de comando**, escrito só com a biblioteca padrão do Python, que se comporta como um lote de dispositivos ESP32 e entrega as leituras ao backend como qualquer outro dispositivo.

```
                 (a mesma porta de entrada do ESP32)
simulador Python ───HTTP/JSON, Bearer <token>───►  POST /api/v1/telemetria
 (SIM-002..SIM-020)                                    │
                                                       ▼
                                      Laravel: AutenticarDispositivo → TelemetriaService → AlertaService
                                                       │
                                                       ▼
                                                  PostgreSQL
```

### Como ele permite testar várias lixeiras sem vários ESP32

Cada lixeira simulada tem **seu próprio dispositivo simulado** (`SIM-002` na lixeira `REN-002`, e assim por diante) com **seu próprio token**. Um único processo Python cria um `Emissor` por dispositivo e roda um por *thread* (`__main__._rodar`). Para o backend, são N dispositivos independentes: cada um é autenticado pelo próprio token, resolve a própria instalação ativa e tem o próprio limite de 10 requisições por minuto (contrato §4.3).

### Como os dispositivos simulados são identificados

**Decisão documentada (CLAUDE.md §10.1; contrato §13.2):** a identificação é por **dado**, a coluna `dispositivos.tipo`, que só aceita `'real'` ou `'simulado'`. O backend **não** distingue pelo payload nem pelo código (`SIM-...`).

| Onde | Como o `tipo` é usado |
|---|---|
| Backend, plausibilidade temporal (`CLAUDE.md` §11.6) | Dispositivo `simulado` aceita `medido_em` até `2025-01-01`; `real`, só 30 dias para trás. É o que permite gerar histórico retroativo |
| Backend, consultas do dashboard | `GET /lixeiras` devolve `origem` (`real`, `simulado` ou `sem_dispositivo`); a interface mostra o selo SIMULADO |
| `credenciais.py` | **Recusa** qualquer entrada do arquivo de credenciais com `tipo != 'simulado'` (um token real nunca entra no simulador) |
| `Emissor.verificar()` | Confere que `GET /dispositivo` responde `tipo == "simulado"` e o código esperado |
| Simulador manual do dashboard | Só lixeiras cujo dispositivo instalado é `simulado` e ativo são elegíveis (seção 9) |

A descrição da lixeira também recebe a marca `[SIMULADA]` (`ProvisionarSimulados::MARCA_SIMULADA`), mas ela é uma **trava do comando** (impede reaproveitar uma lixeira real), não o critério de identificação.

### Como os dados chegam ao PostgreSQL

**Só pela API.** O simulador não tem driver de banco, não abre conexão com o PostgreSQL e não escreve em `leituras`, `alertas` nem em nenhuma tabela. O caminho é sempre:

1. o Python envia `POST /api/v1/telemetria`;
2. o `TelemetriaService` valida, calcula `ocupacao_pct` e `peso_kg`, grava em `leituras` com `ON CONFLICT DO NOTHING` (idempotência) e atualiza `dispositivos.rssi`/`firmware`;
3. o `AlertaService` avalia os alertas de nível na mesma transação (`CLAUDE.md` §12.1).

Duas coisas que o simulador **nunca** faz (**Implementado**: `emissor.py`, docstring do módulo; **Decisão documentada**: README do simulador): calcular `ocupacao_pct`/`peso_kg` (derivados do backend) e usar rota ou formato diferente dos do ESP32. Ele envia só dado **bruto**: `distancia_mm`, `rssi`, `distancia_desvio_mm`, `leituras_rejeitadas`.

> **Exceção que vale mencionar com honestidade:** o script `demonstracao/carga_demo.py` (seção 8) **não** é o pacote `renvia_sim`: ele lê o banco (somente leitura, via `psql`) como trava de segurança e chama um script PHP que registra coletas pelo serviço oficial. A afirmação "o simulador não acessa o banco" vale para o pacote `renvia_sim`.

### O que ele consegue e o que não consegue representar

| Consegue | Não consegue |
|---|---|
| Gerar séries plausíveis de enchimento e esvaziamento (rondas) para vários perfis de lixeira | Representar medições físicas: **toda leitura simulada é sintética**, os números (taxas, ruído, rondas) são "palpites iniciais" (`perfis.py`, `sensor.py`) |
| Gerar histórico retroativo (até 30 dias, ou mais) e tempo real | Provar que o firmware real se comportará assim: o módulo `sensor.py` diz que é **hipótese** sobre o firmware final (o atual, `firmware/src/main.cpp`, só mede e mostra no OLED, sem enviar à API) |
| Exercitar idempotência, retentativas, 429, 5xx, queda de conexão | Simular perda de Wi-Fi com fila store-and-forward em tempo real (README, "Não implementado") |
| Falhas ocasionais de amostra e de sensor | Enviar eventos (`boot`, `erro_sensor`): o simulador ainda não usa `POST /eventos` (README, desvio D13, "pendência registrada") |
| Mostrar o dashboard e os alertas funcionando com 20 lixeiras | Servir de dado de análise "real": o histórico gravado é sintético e foi marcado como tal (dispositivo `simulado`, selo na tela) |
| | Simular peso (HX711) ou temperatura: o item enviado não tem `peso_raw` nem `temperatura_c` |

---

## 2. Guia dos arquivos

| Arquivo | Responsabilidade | Quando estudar |
|---|---|---|
| `simulador/README.md` | Uso, campanhas, limites, desvios (D4, D13), pendências | Antes de tudo: é a fonte de várias decisões |
| `simulador/config.exemplo.toml` | Modelo versionado da configuração (6 chaves) | Para saber o que se ajusta sem mexer no código |
| `simulador/renvia_sim/__main__.py` | Linha de comando: `verificar`, `historico`, `continuo`, `resetar-estado`; trava; threads; resumo | Para seguir o fluxo de execução |
| `simulador/renvia_sim/config.py` | Lê `config.toml` | Rápido; 56 linhas |
| `simulador/renvia_sim/credenciais.py` | Lê o JSON gerado pelo Laravel; recusa tipo diferente de `simulado` | Para entender a ponte Laravel → Python |
| `simulador/renvia_sim/tempo.py` | Converte época Unix ↔ texto ISO 8601 com `Z` | Rápido; 14 linhas |
| `simulador/renvia_sim/perfis.py` | Tabelas de números de três perfis de uso (`corredor`, `sala_aula`, `refeitorio`) | Para explicar por que lixeiras diferentes enchem diferente |
| `simulador/renvia_sim/mundo.py` | Nível da lixeira a cada instante (função pura, determinística) | Para explicar a simulação de ocupação |
| `simulador/renvia_sim/sensor.py` | Ruído, mediana, falhas e `rssi` (o "HC-SR04 e o Wi-Fi" simulados) | Para explicar por que o dado "parece" medição |
| `simulador/renvia_sim/estado.py` | `boot_count`, campanhas, cobertura, lote em voo, trava de processo | **O mais importante.** Estude junto com a seção 4 |
| `simulador/renvia_sim/cliente_api.py` | HTTP com `urllib`, tempo de cada requisição, `Retry-After` | Para ver como o Bearer é montado |
| `simulador/renvia_sim/emissor.py` | Lotes, ritmo, 429, retentativas, interpretação de `aceita`/`duplicada`/`rejeitada` | **O segundo mais importante**; é o "firmware" do simulador |
| `simulador/tests/*` | 53 métodos de teste (`unittest`) e uma API falsa com idempotência | Para provar que os mecanismos funcionam sem rede nem banco |
| `simulador/demonstracao/carga_demo.py` e `README.md` | Carga controlada de demonstração (11/2026) | Só se perguntarem sobre os dados de demonstração |
| `backend/app/Console/Commands/ProvisionarSimulados.php` | Cria lixeiras/dispositivos simulados e o arquivo de credenciais | Para explicar como um dispositivo simulado nasce |
| `backend/app/Console/Commands/LimparSimulados.php` | Apaga só leituras de dispositivos simulados | Para explicar como refazer o histórico sem tocar no real |

Pastas **fora** do escopo: `simulador/estado/` (gerada; só a estrutura é descrita na seção 4), `simulador/saida/` (prevista no `.gitignore`, não usada hoje) e `__pycache__`.

---

## 3. Os módulos do pacote renvia_sim

O pacote tem 10 módulos Python em `simulador/renvia_sim/`. **Dependências (confirmado por leitura de todos os `import`): somente a biblioteca padrão** (`argparse`, `json`, `logging`, `threading`, `urllib.request`, `random`, `tomllib`, `dataclasses`, `statistics` etc.). Não há `requirements.txt`, nem ambiente virtual. `tomllib` exige Python 3.11 ou mais novo (README: "testado na 3.14").

Mapa de quem usa quem:

```
__main__ ──► config, credenciais, estado, cliente_api, emissor
emissor  ──► sensor, mundo, perfis, estado, cliente_api, credenciais, tempo, __init__ (FIRMWARE)
mundo    ──► perfis
estado   ──► tempo
credenciais ─► tempo, perfis
cliente_api ─► __init__ (__version__)
```

### 3.1 A linha de comando

**Arquivo:** `renvia_sim/__main__.py`. Executado por `python -m renvia_sim <modo> [opções]`.

**Responsabilidade:** ler argumentos, carregar configuração e credenciais, escolher os dispositivos, montar um `Emissor` por dispositivo, rodá-los em paralelo e imprimir o resumo.

**Modos (subcomandos do `argparse`):**

| Modo | O que faz | Grava estado? |
|---|---|---|
| `verificar` | Confere token e vínculo com `GET /health` e `GET /dispositivo` (`--repeticoes N` mede latência) | Não |
| `historico` | Preenche o passado: `--dias N` (padrão 30) | Sim (a menos que `--sem-enviar`) |
| `continuo` | Uma leitura por intervalo, em tempo real; `--intervalo S` e `--ciclos N` | Sim (a menos que `--sem-enviar`) |
| `resetar-estado` | Apaga o JSON de estado dos dispositivos; exige `--confirmar` | Apaga |

**Opções comuns:** `--config`, `--dispositivos SIM-NNN [...]` **ou** `--todos` (exatamente um dos dois, senão erro), `--concorrencia`, `--semente` (padrão `"1"`). Em `historico` e `continuo`: `--sem-enviar` (gera e mostra, sem rede e sem gravar estado) e `--tolerar-rejeicoes`.

**Códigos de saída** (`README`, e constantes `SAIDA_*` em `emissor.py`): `0` ok, `1` configuração ou estado, `2` leitura rejeitada pela API (bug do simulador), `3` falha de envio ou de credencial. Com vários dispositivos, o programa sai com o **maior** código (`max(saidas)`).

**Pontos que merecem atenção:**

- **Threads.** `_rodar` cria uma `ThreadPoolExecutor` com uma *thread* por dispositivo. Um `Semaphore` (`--concorrencia`, padrão do `config.toml`: 3) limita quantas requisições estão em andamento **ao mesmo tempo**, somando todos os dispositivos. Cada dispositivo tem seu próprio arquivo de estado, então as threads não escrevem no mesmo arquivo.
- **Trava de processo.** `TravaDeProcesso` (em `estado.py`) é adquirida para todo modo que grava estado. `verificar` e `--sem-enviar` não a usam (não gravam nada).
- **Parada segura.** Um `threading.Event` (`parada`) é consultado pelos emissores; `Ctrl-C` o aciona (seção 6, passo 12).
- **Resumo final.** Tabela por dispositivo (`lotes`, `aceitas`, `duplicadas`, `rejeitadas`, `falhas sensor`) e latência por requisição (min, média, p50, p95, máx).
- **`config.toml` e credenciais são carregados antes de qualquer modo**, inclusive `--sem-enviar`: sem os dois arquivos, o programa termina com erro (código 1).

**Quando mexer aqui:** para um modo novo, uma opção nova ou outro formato de resumo.

### 3.2 Configuração

**Arquivo:** `renvia_sim/config.py`; modelo em `simulador/config.exemplo.toml`.

`carregar(caminho)` lê um TOML (`tomllib`) e devolve um `Config` imutável. **Não há segredo no `config.toml`** (decisão registrada no comentário do arquivo): os tokens vêm do arquivo de credenciais do Laravel. Mesmo assim ele é ignorado pelo Git (`simulador/.gitignore`), porque é configuração local.

| Chave | Padrão se ausente | Para que serve |
|---|---|---|
| `url_base` | `http://127.0.0.1:8000` | Onde está a API (`php artisan serve`) |
| `arquivo_credenciais` | `../backend/storage/app/private/simulador-credenciais.json` | O JSON que o Laravel gera |
| `diretorio_estado` | `estado` | Pasta dos JSON de estado e da trava |
| `concorrencia` | `3` | Requisições simultâneas no total (servidor de desenvolvimento é de processo único) |
| `passo_minimo_s` | `6.5` | Intervalo mínimo entre requisições do **mesmo** dispositivo (limite da API: 10/min = 6,0 s; 6,5 s dá margem) |
| `timeout_s` | `10` | Timeout por requisição (contrato §4.3) |

Caminhos relativos valem a partir da pasta do `config.toml`. Validação: `concorrencia >= 1`, `passo_minimo_s >= 0`, `timeout_s > 0`; TOML inválido ou ausente vira `ErroDeConfiguracao` com instrução de copiar o exemplo.

### 3.3 Credenciais

**Arquivo:** `renvia_sim/credenciais.py`.

`carregar(caminho)` lê o JSON gerado por `php artisan renvia:provisionar-simulados` (seção 7) e devolve `dict[str, Credencial]`, por código de dispositivo (`SIM-002`...). A `Credencial` tem 9 campos: `lixeira_codigo`, `dispositivo_codigo`, `dispositivo_id`, `token`, `perfil`, `altura_util_mm`, `zona_morta_mm`, `intervalo_envio_s` e `iniciada_em_s` (a instalação, convertida para época).

**Salvaguardas (Implementado):**

1. `tipo != 'simulado'` → `ErroDeCredenciais` ("Entrada recusada"). Um token de dispositivo real nunca é carregado.
2. O token precisa casar com `^[1-9][0-9]{0,17}\.[A-Za-z0-9_-]{43}$`, o formato `<id>.<segredo de 43 caracteres>` do contrato §2.3.
3. O `perfil` precisa existir em `PERFIS`.
4. Campo ausente ou inválido vira erro com o código do dispositivo.

O simulador **só lê** este arquivo. A geometria (`altura_util_mm`, `zona_morta_mm`) e o intervalo vêm do banco **via arquivo**, não do código do simulador: é o Laravel que diz a ele como é a lixeira.

### 3.4 Tempo

**Arquivo:** `renvia_sim/tempo.py`. Duas funções: `iso(epoch_s)` e `epoch(texto)`, usando o formato `%Y-%m-%dT%H:%M:%SZ` (ISO 8601, UTC, sufixo `Z`, **sem frações de segundo**), que é o que o contrato exige (§1; `medido_em` só com `Z`, `CLAUDE.md` §11.6). Todo instante interno do simulador é um **inteiro em segundos desde a época Unix**.

### 3.5 Perfis

**Arquivo:** `renvia_sim/perfis.py`. Um `Perfil` (dataclass imutável) é **só uma tabela de números**; a lógica fica em `mundo.py`. Campos: `enchimento_dia` (fração do volume que enche num dia útil), `pesos_hora` (24 pesos), `fator_semana` (7 fatores), `rondas` (quando a lixeira é esvaziada), `prob_ronda_pulada` (padrão 0,10), `residuo_max` (padrão 0,05), `deposito_mediano` (0,015) e `deposito_sigma` (0,5).

| Perfil | Ideia | `enchimento_dia` | Rondas |
|---|---|---|---|
| `corredor` | Uso uniforme durante o dia | 0,25 | segunda e quinta, 7h00 |
| `sala_aula` | Picos nos intervalos entre aulas (9h, 15h, 20h) | 0,35 | segunda, quarta e sexta, 6h30 |
| `refeitorio` | Pico forte no almoço, menor no jantar | 1,0 | segunda a sábado, 14h30 e 21h00 |

**Limitação conhecida (documentada no próprio arquivo e no README):** todos os valores são **palpites iniciais** para ajustar olhando os dados; não vêm de medição real. Dez por cento das rondas são puladas de propósito, para a lixeira às vezes passar de 90 % e exercitar o alerta crítico.

### 3.6 Mundo

**Arquivo:** `renvia_sim/mundo.py`. Responde "quão cheia está a lixeira no instante *t*?".

- `Mundo(semente, perfil, origem_s, altura_util_mm, zona_morta_mm)`.
- `nivel(t_s)`: fração do volume ocupada (0 a 1).
- `distancia_verdadeira_mm(t_s)`: `altura − nivel × (altura − zona_morta)`. Lixeira vazia lê `altura_util_mm`; cheia lê `zona_morta_mm`. O mundo trabalha em **distância**, como o sensor, e **nunca calcula `ocupacao_pct`**.

**Como funciona (Implementado):** a cada minuto, a partir da origem (o início da instalação), `_passo` (1) esvazia a lixeira se for minuto de ronda do perfil (e a ronda não foi pulada), (2) calcula a taxa de depósitos por minuto a partir de `enchimento_dia`, do dia da semana e da hora, (3) sorteia o número de depósitos (distribuição de Poisson, `_poisson`) e (4) soma o tamanho de cada depósito (log-normal). O nível nunca passa de 1,0.

**Propriedade importante: o nível é uma função pura de `(semente, perfil, geometria, origem, t)`.** O gerador aleatório é consumido sempre na mesma ordem, então o resultado não depende de quando nem de quantas vezes o nível é consultado. Disso decorrem (docstring do módulo): histórico e tempo real são contínuos (não há nível guardado para dar salto), **retomar depois de uma queda regenera exatamente os mesmos valores**, e o modelo é testável sem rede nem banco. Os minutos já calculados ficam numa lista em memória (`_niveis`), só para não recalcular.

Detalhe: o horário local é **UTC−3 fixo** (`FUSO_LOCAL_MIN = -180`). **Justificativa documentada no código:** o Brasil não tem horário de verão desde 2019 e o `zoneinfo` do Windows depende do pacote `tzdata`; evitar a dependência mantém o simulador só com a biblioteca padrão.

### 3.7 Sensor

**Arquivo:** `renvia_sim/sensor.py`. Transforma a distância verdadeira no que um HC-SR04 e um Wi-Fi entregariam.

`medir(semente, instante_s, distancia_verdadeira_mm)` faz um ciclo: `N_AMOSTRAS = 5` amostras com ruído (σ de 3 mm por amostra e 6 mm comum à superfície do lixo), falhas ocasionais de amostra (2 %), um "eco desviado" raro de 40 a 100 mm (0,3 %, `P_OUTLIER`) e falha total do ciclo (0,5 %, devolve `None`: **não há leitura**). Devolve a **mediana** das amostras válidas, o desvio (`distancia_desvio_mm`) e quantas amostras foram descartadas (`leituras_rejeitadas`). A distância é limitada a 20–4000 mm e **pode passar um pouco da altura útil** de propósito: o backend limita só a ocupação, e `distancia_mm` é gravada como veio (`CLAUDE.md` §11.4).

`rssi(semente, instante_s)`: base por dispositivo, deriva lenta (períodos de 6 h e 31 h) e ruído de cerca de 1,5 dB, limitado a −90 a −40 dBm.

Também **determinístico**: a semente do gerador é `f"{semente}|sensor|{instante_s}"`, então o mesmo instante dá a mesma leitura. **Limitação conhecida (cabeçalho do módulo):** é tudo hipótese sobre um firmware que ainda não existe; quando existir, o módulo se ajusta a ele (o contrato só diz "ex.: mediana", §12.2).

### 3.8 Estado

**Arquivo:** `renvia_sim/estado.py`. Tem três peças: `Campanha`, `EstadoDispositivo` e `TravaDeProcesso`. É o coração do mecanismo de idempotência e é explicado por inteiro na [seção 4](#4-os-arquivos-json-de-estado). Em uma linha: **guarda em um JSON por dispositivo o que já foi enviado e com qual `boot_count`, para que uma execução nunca reaproveite uma chave de idempotência para outro instante**.

### 3.9 Cliente HTTP

**Arquivo:** `renvia_sim/cliente_api.py`.

- `ClienteApi(url_base, token, timeout_s, latencias)` com `get(caminho, autenticado=True)` e `post_json(caminho, corpo)`.
- Usa **`urllib.request`** (biblioteca padrão). O corpo é `json.dumps(corpo, separators=(",", ":"))` em UTF-8; cabeçalhos: `Accept: application/json`, `User-Agent: renvia-sim/0.1.0`, `Content-Type: application/json` (com corpo) e, quando autenticado, **`Authorization: Bearer <token>`**. É o mesmo cabeçalho do ESP32 (contrato §2.3).
- **Não interpreta o contrato:** devolve uma `Resposta` (`status`, `json`, `cabecalhos`, `texto`, `duracao_s`, `erro`). Quem decide o que fazer é o `Emissor`.
- **Erro de conexão não vira exceção:** conexão recusada, timeout ou queda no meio da resposta (`URLError`, `OSError`, `http.client.HTTPException`) geram uma `Resposta` com `status = None` e o texto do erro. Respostas 4xx e 5xx (que o `urllib` levanta como `HTTPError`) são convertidas em `Resposta` normal, com o corpo lido.
- `Resposta.retry_after_s()` lê o cabeçalho `Retry-After` do 429.
- `RegistroDeLatencia` guarda o tempo de cada requisição (com uma trava, por causa das threads) para o resumo final.

O token **não** é registrado em log: ele só aparece no cabeçalho montado em `_requisitar`.

### 3.10 Emissor

**Arquivo:** `renvia_sim/emissor.py` (498 linhas, o maior). Faz, para um dispositivo, o papel do **firmware**: gera lotes, respeita o ritmo da API, reenvia e interpreta cada resposta "como o firmware fará" (contrato §5.5, §8 e §12.3).

**Constantes:** `LOTE_MAX = 50` (contrato §5.4), `MARGEM_FIM_S = 90` (o histórico termina um pouco antes de agora, por causa do limite futuro de 5 min mais o jitter), `RECUPERAR_MAX_S = 7 dias` (o modo contínuo só recupera lacunas de até 7 dias), `INTERVALO_MIN_S = 10` (contrato §5.8), `MAX_429_SEGUIDOS = 5`, `MAX_TENTATIVAS_SERVIDOR = 6`, `TETO_BACKOFF_S = 60`, `TETO_RETRY_AFTER_S = 120`.

**Classes e funções principais:**

| Elemento | O que faz |
|---|---|
| `Emissor.__init__` | Monta o `Mundo` do dispositivo. A semente é `renvia-sim|<lixeira>|<semente_global>`, então a série de cada lixeira é diferente e reproduzível |
| `_item(campanha, sequencia)` | Monta **um** item de leitura (só bruto) ou `None` se o sensor falhou |
| `_slots_pendentes(...)` | Instantes da grade de `intervalo` ainda **não confirmados** (consulta a cobertura do estado) |
| `_jitter(...)` | Deslocamento fixo (±min(3, intervalo/4) s) do instante nominal: o timer de um ESP32 não é exato |
| `_requisitar(...)` | Toda requisição autenticada: espera o `passo_minimo_s` e ocupa uma vaga do semáforo |
| `_enviar_lote(...)` | Registra o lote "em voo", posta, interpreta, confirma no estado |
| `_postar(...)` | O laço de retentativas (429, 5xx, falha de rede) |
| `_interpretar(...)` | Lê `resultados[]` e conta `aceita`/`duplicada`/`rejeitada` |
| `_recuperar_em_voo()` | Reenvia, com as mesmas chaves, o lote que estava no ar quando o processo anterior terminou |
| `verificar`, `historico`, `continuo` | Os três modos |

**Exceções de controle de fluxo:** `ParadaDoDispositivo(codigo_saida, motivo)` (este dispositivo para, os outros seguem) e `Interrompido` (Ctrl-C: sai sem erro, com o estado já gravado).

**Regras do módulo (docstring):** `aceita`, `duplicada` e `rejeitada` são **todos finais** (nenhum item é reenviado por causa disso); `rejeitada` é bug do simulador e é **barulhenta** (log de erro, saída diferente de zero e, por padrão, o dispositivo para na primeira); o reenvio de um lote usa **sempre as mesmas chaves**.

**Quando mexer aqui:** para mudar o ritmo, o tratamento de um status HTTP, o formato do item (por exemplo, passar a enviar `temperatura_c`) ou para implementar `boot`/`erro_sensor` (pendência D13).

### 3.11 Testes

**Pasta:** `simulador/tests/` (`unittest`; comando do README: `python -m unittest discover -s tests -t .`, "sem rede externa, sem banco"). Contagem por leitura do código: **53 métodos de teste** (emissor 25, estado 13, mundo 9, sensor 6). **Não foram executados** para este documento.

| Arquivo | O que prova |
|---|---|
| `api_falsa.py` | Não é teste: é um servidor HTTP local que imita o contrato (autenticação por token, idempotência por `(boot_count, sequencia)` com "primeiro vence", 429, 5xx e queda), com um "roteiro" de falhas |
| `test_emissor.py` | Lotes de até 50; payload só bruto; respeita a janela da instalação e o limite futuro; repetir o histórico não envia nada; ampliar o período envia só o que falta; estado perdido não descarta leitura em silêncio; resposta perdida reenvia o mesmo lote e a `duplicada` é esperada; retomada continua a mesma campanha; lote em voo é reenviado com as mesmas chaves; 429 espera `Retry-After`; 5xx faz backoff exponencial; API fora do ar para o dispositivo e preserva o lote em voo; `rejeitada` para e não confirma; 401 dá a instrução de rotacionar; ritmo mínimo; `--sem-enviar` não usa rede nem grava estado; `continuo` |
| `test_estado.py` | `sequencia` é função pura do instante; `boot_count` estritamente crescente, mesmo sem o arquivo; só uma campanha aberta; condições de retomada; cobertura une faixas adjacentes; lote em voo vai e volta; estado ilegível **não** é ignorado; trava impede o segundo simulador |
| `test_mundo.py`, `test_sensor.py` | Determinismo, limites, rondas, perfis |

---

## 4. Os arquivos JSON de estado

Esta é a seção para você conseguir explicar ao professor, sem decorar, por que o simulador grava arquivos e como eles se ligam ao banco. Tudo abaixo foi conferido em `estado.py`, em quem o escreve (`emissor.py`, `__main__.py`) e em `tests/test_estado.py`.

### 4.1 Por que existem

O banco tem uma regra para impedir leitura duplicada: a chave única `(instalacao_id, boot_count, sequencia)` (`uq_leituras_idempotencia`, `CLAUDE.md` §11.2). Quando uma chave já existe, a API **não grava de novo**: responde `200 duplicada` e **descarta a leitura nova sem erro nenhum**, mesmo que ela seja de outro instante (contrato §8, regra 4).

Isso cria um risco real para um simulador: se ele reiniciar e começar de novo com `boot_count = 1` e `sequencia = 0`, as leituras novas colidem com as antigas e **somem em silêncio**. O ESP32 real evita isso guardando o `boot_count` na NVS (memória não volátil). O simulador faz o equivalente com **um arquivo JSON por dispositivo**: `simulador/estado/SIM-002.json`, `SIM-003.json` etc. (`estado.py`, docstring: "POR QUE ISTO EXISTE").

Em resumo, o arquivo de estado é a **memória** do simulador entre execuções. Ele responde a três perguntas: (1) qual `boot_count` posso usar agora sem repetir nenhum? (2) quais instantes a API já confirmou, para eu não reenviá-los? (3) algum lote ficou "no ar" sem eu saber se foi gravado?

### 4.2 Quem cria e quando é atualizado

**Quem cria:** a classe `EstadoDispositivo` (`estado.py`). Ao ser instanciada, ela **lê** o arquivo (se existir) ou parte de um dicionário em memória; o arquivo só passa a existir na **primeira gravação** (`_salvar` cria a pasta `estado/` se faltar). A instanciação acontece em `__main__._rodar`, uma por dispositivo.

**Quando é gravado** (`_salvar`, sempre pelo método abaixo):

| Evento | Método | O que muda |
|---|---|---|
| Começa uma campanha nova | `nova_campanha` | Novo `boot_count`, nova entrada em `campanhas`, `ultimo_boot_count`; a campanha aberta anterior vira `interrompida` |
| **Antes** de cada envio | `registrar_em_voo` | `em_voo` recebe `{boot_count, sequencias}` do lote |
| **Depois** que a API respondeu (e o lote não tinha rejeição) | `confirmar` | Soma o intervalo em `coberto`, atualiza `ultima_sequencia_confirmada`, zera `em_voo` |
| Termina o período ou a execução | `concluir` | A campanha vira `concluida` |

Em `verificar` e em `--sem-enviar`, o `EstadoDispositivo` é criado com `somente_leitura=True`: `_salvar` retorna sem gravar (`test_somente_leitura_nao_grava_nada`).

**Gravação atômica (Implementado):** `_salvar` escreve em `SIM-002.json.tmp` e depois chama `os.replace(temporario, caminho)`. Se o processo cair no meio da escrita, o arquivo bom anterior continua intacto (o que pode sobrar é o `.tmp`).

Existe também o arquivo `estado/simulador.lock`, criado por `TravaDeProcesso` (não é estado de dispositivo; contém só o PID do processo). Detalhes em [4.10](#410-o-limite-do-mecanismo) e na seção 6.

### 4.3 Campos reais

Confirmados em `EstadoDispositivo.__init__` (dicionário inicial) e nos métodos que os alteram; conferidos contra a estrutura de `SIM-002.json` (só nomes e tipos).

**Nível superior:**

| Campo | Tipo | Significado |
|---|---|---|
| `versao` | inteiro (`1`) | Versão do formato do arquivo. Hoje **só é escrita**: nada no código a confere ao ler |
| `codigo` | texto | Código do dispositivo (`SIM-002`). Também só escrita: não é conferida ao ler |
| `ultimo_boot_count` | inteiro | O maior `boot_count` já entregue a uma campanha deste dispositivo. É a base do próximo (`+1`) |
| `campanhas` | objeto | Uma entrada por campanha, **indexada pelo `boot_count` como texto** (`"25777400"`) |
| `coberto` | lista de pares `[inicio, fim]` | Faixas de **instantes nominais** (segundos desde 1970, UTC) que a API já confirmou. Faixas adjacentes são fundidas (`_adicionar_cobertura`) |
| `em_voo` | `null` ou objeto | O lote enviado cuja resposta ainda não foi confirmada: `{"boot_count": ..., "sequencias": [...]}` |

**Dentro de cada campanha** (`campanhas["<boot_count>"]`):

| Campo | Significado |
|---|---|
| `instante_inicial_s` | Instante nominal da `sequencia` 0 (segundos desde 1970) |
| `intervalo_s` | Passo da grade da campanha (por padrão `intervalo_envio_s` da lixeira, 900) |
| `criada_em` | Quando a campanha nasceu (texto ISO). Só informativo |
| `status` | `aberta`, `interrompida` ou `concluida` |
| `ultima_sequencia_confirmada` | Maior `sequencia` confirmada, ou `null`. Só informativo (nada o lê) |

**A fórmula central:** dentro de uma campanha, `instante nominal = instante_inicial_s + sequencia × intervalo_s`. Ou seja, **`sequencia` não é um contador que o simulador incrementa por conta própria: é função pura do instante** (`Campanha.nominal` e `Campanha.sequencia`; `test_sequencia_e_funcao_pura_do_instante`). Isso garante que a mesma chave `(boot_count, sequencia)` sempre aponte para o **mesmo instante**.

### 4.4 Exemplo didático

> **EXEMPLO** com valores fictícios e coerentes entre si (não é cópia de um arquivo real). Todos os campos existem de fato em `estado.py`. Não há credencial nem token neste arquivo; o estado nunca guarda segredos.

`estado/SIM-002.json`:

```json
{
 "versao": 1,
 "codigo": "SIM-002",
 "ultimo_boot_count": 26000000,
 "campanhas": {
  "25777400": {
   "instante_inicial_s": 1792999800,
   "intervalo_s": 900,
   "criada_em": "2026-10-26T08:23:20Z",
   "status": "concluida",
   "ultima_sequencia_confirmada": 119
  },
  "26000000": {
   "instante_inicial_s": 1793225700,
   "intervalo_s": 900,
   "criada_em": "2026-10-28T22:13:20Z",
   "status": "aberta",
   "ultima_sequencia_confirmada": null
  }
 },
 "coberto": [[1792999800, 1793106900]],
 "em_voo": {"boot_count": 26000000, "sequencias": [0, 1, 2]}
}
```

Como ler este exemplo, em ordem:

1. **Campanha `25777400`, concluída.** Nasceu em 26/10/2026 às 08:23:20Z (`1793003000 − 1767225600 = 25777400`: o `boot_count` é os segundos desde 2026-01-01, ver 4.9). A primeira leitura nominal foi 26/10 às 07:30:00Z (`instante_inicial_s`), de 900 em 900 s. Foram confirmadas as sequências 0 a 119, ou seja, de `1792999800` até `1792999800 + 119×900 = 1793106900`. Essa faixa está em `coberto`.
2. **Campanha `26000000`, aberta.** Começou dois dias depois. O instante inicial é um múltiplo de 900 (a grade).
3. **`em_voo`.** O simulador registrou que ia enviar as sequências 0, 1 e 2 desta campanha, e o processo terminou antes de a resposta ser confirmada. **Não se sabe** se a API gravou. Na próxima execução, o simulador reenvia **exatamente** `[0, 1, 2]` com `boot_count 26000000` antes de qualquer outra coisa: se já estavam gravadas, a API responde `duplicada` (esperado); se não estavam, grava (`_recuperar_em_voo`).
4. `ultimo_boot_count` é `26000000`: a próxima campanha receberá no mínimo `26000001`.

### 4.5 Como o estado permite retomar a execução

Quatro mecanismos, todos no código:

1. **Campanha retomável (`campanha_retomavel`).** No `historico`, se existe uma campanha `aberta` com o **mesmo intervalo** e a **mesma grade** (o primeiro instante pendente cai num múltiplo do intervalo a partir do início), o simulador **continua a mesma campanha** (mesmo `boot_count`). Qualquer outra mudança de período abre campanha **nova**, com `boot_count` novo.
2. **Cobertura (`coberto`, `coberto()`, `fim_coberto()`).** O que a API confirmou fica registrado e o simulador só gera os instantes que **faltam**. `historico --dias 30` seguido de `--dias 60` envia só os 30 dias que faltam (README, "Cobertura"); o banco não tem unicidade em `(instalacao_id, medido_em)`, então isto é o que evita duplicar o período sobreposto.
3. **Lote em voo (`em_voo`).** Descrito no exemplo acima. Antes de cada envio o lote é registrado; só depois da resposta ele é confirmado. Se o processo cair no intervalo, o próximo início reenvia o mesmo lote.
4. **Recuperação no modo contínuo.** Sem `--intervalo`, se `fim_coberto` está entre 0 e 7 dias no passado, o `continuo` começa pelo primeiro instante depois dele, como um store-and-forward (`Emissor.continuo`). Lacuna maior que 7 dias gera um aviso mandando usar `historico`.

Há uma regra complementar: **cada execução de `continuo` é um boot novo** (campanha nova, como um reset do ESP32); só o `historico` retoma a mesma campanha.

E um efeito colateral desejável: como `Mundo` e `sensor` são funções puras da semente e do instante, **uma retomada regenera exatamente os mesmos valores** que teria gerado antes da queda (seção 5).

### 4.6 Arquivo ausente e arquivo corrompido

Comportamento **real** de `EstadoDispositivo._ler` e do construtor:

| Situação | O que acontece | Evidência |
|---|---|---|
| **Arquivo ausente** | Parte de um estado vazio em memória (`ultimo_boot_count = 0`, sem campanhas, `coberto = []`, `em_voo = null`). O arquivo é criado na primeira gravação. O `boot_count` novo é `max(último + 1, segundos desde 2026-01-01, 1)`: **continua crescendo pelo relógio**, então não cai em um valor antigo | `test_boot_count_continua_crescendo_mesmo_sem_o_arquivo_de_estado` |
| **Arquivo com JSON inválido** (`{quebrado`, ou bytes ilegíveis) | `json.loads` levanta `ValueError` e o código **não recomeça do zero em silêncio**: levanta `ErroDeEstado("Estado ilegível (<caminho>): ... Corrija ou apague o arquivo.")`. O `__main__` imprime `Erro: ...` e sai com código 1 | `test_estado_ilegivel_nao_e_ignorado_em_silencio`; comentário em `_ler`: "o estado perdido é justamente o risco a evitar" |
| Arquivo corrompido e você quer descartá-lo | `resetar-estado --confirmar` apaga o arquivo **direto** (sem abri-lo), justamente para que um estado corrompido também possa ser apagado | `__main__._resetar`, comentário no código |
| Queda durante a gravação | O arquivo anterior continua válido (escrita em `.tmp` + `os.replace`) | `_salvar` |
| JSON **válido, mas vazio ou com estrutura errada** | **Não é validado** (ver "Observações", item 3): `{}`, `[]`, `null` são falsos em Python e o construtor os trata como "sem arquivo" (`self._ler() or {...}`); um JSON válido com chaves faltando só falha mais tarde, com um erro do Python (`KeyError`/`TypeError`) | Inferido da leitura do código; **sem teste** |

Consequência prática: quem apaga o estado de um dispositivo **sem apagar também as leituras dele no banco** deixa o simulador "sem memória". Ele não colide (o `boot_count` novo vem do relógio) mas **repete o período** com chaves novas, e o banco fica com o período duplicado. É o "limite conhecido" da seção 4.10.

### 4.7 Estado local e histórico no PostgreSQL

São **duas memórias diferentes, de coisas diferentes**, e o banco é a única fonte de verdade sobre leituras:

| | Estado local (`estado/SIM-xxx.json`) | Histórico no PostgreSQL (`leituras`) |
|---|---|---|
| O que guarda | O que o **simulador** acha que já enviou e quais chaves usou | As leituras **efetivamente gravadas**, com todos os campos |
| Quem escreve | O simulador, em arquivo local | O Laravel, via API |
| Se for apagado | O simulador perde a memória e pode repetir períodos | As leituras somem do dashboard |
| Quem manda se divergirem | **O banco.** O estado é uma cópia de trabalho do cliente; a idempotência do backend é a defesa final |

O estado **não é fonte de verdade** das leituras: ele existe para o simulador não cometer erro, não para substituir o banco. Se os dois divergirem (por exemplo, o banco foi limpo e o arquivo não), o simulador acredita que o período está coberto e **não envia nada**; por isso o procedimento de refazer histórico manda limpar o banco **e** resetar o estado (README, "Limpar e refazer"; passo 2 do procedimento de regenerar histórico).

### 4.8 JSON em arquivo e JSON enviado por HTTP

Três "JSON" aparecem no simulador, e é fácil confundi-los. Eles não se misturam:

| JSON | Onde vive | Quem escreve | Quem lê | Tem segredo? |
|---|---|---|---|---|
| **Estado** `estado/SIM-002.json` | Disco do PC do simulador | `estado.py` | `estado.py` (próxima execução) | Não |
| **Credenciais** `backend/storage/app/private/simulador-credenciais.json` | Disco, dentro do backend (ignorado pelo Git) | `ProvisionarSimulados` (PHP) | `credenciais.py` | **Sim: o token em claro** |
| **Corpo da requisição/resposta HTTP** | Só em trânsito (rede local) | `cliente_api.py` / Laravel | Laravel / `emissor.py` | O token vai no **cabeçalho** `Authorization`, não no corpo |

O estado é um **arquivo persistido**: sobrevive ao fim do processo. O corpo HTTP é uma **mensagem**: existe só durante a requisição. O que liga os dois: as chaves `boot_count` e `sequencia` aparecem nos dois (no arquivo, como memória; no corpo, como identidade da leitura).

Exemplo do **corpo enviado** (EXEMPLO, formato real montado por `Emissor._postar` e `_item`; o JSON real é compacto, sem espaços):

```json
{
  "firmware": "simulador-0.1.0",
  "leituras": [
    {"boot_count": 26000000, "sequencia": 0, "medido_em": "2026-10-28T22:15:01Z",
     "distancia_mm": 164, "rssi": -63, "distancia_desvio_mm": 4, "leituras_rejeitadas": 0}
  ]
}
```

e a **resposta** que o `Emissor` espera (contrato §5.5; ele confere se `resultados` tem o mesmo tamanho e a mesma ordem, com o mesmo `boot_count` e `sequencia`):

```json
{"resumo": {"recebidas": 1, "aceitas": 1, "duplicadas": 0, "rejeitadas": 0},
 "resultados": [{"indice": 0, "boot_count": 26000000, "sequencia": 0, "status": "aceita"}],
 "configuracao": {"intervalo_envio_s": 900}, "recebido_em": "2026-10-28T22:23:30Z"}
```

Repare: **não há `ocupacao_pct`** no corpo enviado. O `medido_em` não está exatamente na grade (22:15:01 e não 22:15:00): é o **jitter** (±3 s) que imita o timer do ESP32.

### 4.9 Sequência boot_count e idempotência

Reunindo as peças (todas implementadas):

- **`sequencia`**: posição da leitura **dentro da campanha**, calculada do instante (`(instante − instante_inicial) / intervalo`). Um ciclo em que o sensor falha **consome** a sequência sem enviar leitura, deixando um buraco (como o firmware, contrato §12.2).
- **`boot_count`**: no ESP32 real, a contagem de inicializações guardada na NVS (+1 por boot; um aumento **significa** reinício físico). No simulador, é outra coisa: um **namespace de idempotência**. **Decisão documentada em `CLAUDE.md` §11.2** (tabela "`boot_count` tem dois significados"): para `simulado`, cada campanha recebe `max(último + 1, segundos desde 2026-01-01)` e o valor **nunca é reutilizado**. Por isso hoje está na casa dos 26 milhões e salta milhares entre campanhas. Isso **não** é reinício de hardware: qualquer análise futura de "dispositivo instável" baseada em aumento de `boot_count` precisa excluir dispositivos `simulado`.
- **Gravado antes do envio.** O `boot_count` é salvo no estado **antes** do primeiro envio (`nova_campanha` chama `_salvar`), como exige a regra 1 do contrato §8.
- **Chave de idempotência:** `UNIQUE (instalacao_id, boot_count, sequencia)`. Reenvio da mesma chave → `duplicada` (não é erro; o primeiro registro vence e o `recebido_em` original é preservado, `CLAUDE.md` §11.2).
- **Por que `max(último + 1, relógio)`.** O segundo termo vem do relógio: mesmo se o arquivo for apagado, o `boot_count` novo continua **crescendo** e não cai num valor antigo (desde que o relógio do PC não volte). O código ainda recusa passar de 2.147.483.647 (limite do `INTEGER`) e recusa um `boot_count` que já pertença a outra campanha (`ErroDeEstado`).

**Como o `Emissor` trata cada status devolvido** (`_interpretar`):

| `status` | O que o simulador faz |
|---|---|
| `aceita` | Conta. Lote confirmado |
| `duplicada` | Conta. Se **não** houve retentativa ambígua, registra um **aviso** "duplicada INESPERADA... Estado perdido ou dois simuladores com a mesma chave?"; se houve (timeout, 5xx, retomada de lote em voo), é o esperado e fica silencioso |
| `rejeitada` | Conta, registra **erro** com o item enviado e, por padrão, **para o dispositivo** (código de saída 2) sem confirmar o lote, que continua "em voo" para ser reenviado depois de corrigido o bug |
| outro | Erro: "Status de item desconhecido" (código 3) |

### 4.10 O limite do mecanismo

**Limitação conhecida (README, "Limite conhecido"; `CLAUDE.md` §11.2):** o mecanismo **reduz o risco de colisão de chave a um nível desprezível, mas não é garantia matemática.** Depende de:

1. o estado local persistir (`simulador/estado/`);
2. o relógio do PC não voltar atrás;
3. no fim, da verificação de idempotência do backend.

**Se o estado local for perdido**, o simulador não sabe o que já enviou: **repete o período com chaves novas**. Nada é perdido, mas o período fica **duplicado no banco** (duas linhas para o mesmo `(instalacao_id, medido_em)`, com `boot_count` diferentes; não há unicidade nessas duas colunas). A correção documentada é:

```text
php artisan renvia:limpar-simulados --confirmar
python -m renvia_sim resetar-estado --confirmar
```

(README, "Limite conhecido" e "Limpar e refazer"; veja o aviso na seção 6 sobre rodar isso contra o banco principal.)

**Se uma chave for reaproveitada para outro instante** (por exemplo, dois simuladores a escreverem na mesma pasta de estado, ou o relógio retroceder), a API responde `duplicada` e **descarta a leitura nova** sem erro. O simulador tenta evitar isso com três barreiras: o `boot_count` por campanha, a **trava de processo** (`estado/simulador.lock`, criada com `O_CREAT | O_EXCL`, impede dois simuladores ao mesmo tempo) e o aviso de "duplicada INESPERADA". A trava **não rouba** uma trava velha de propósito (`os.kill(pid, 0)` mata o processo no Windows, comentário em `TravaDeProcesso`): se o simulador caiu sem limpá-la, a mensagem diz qual arquivo apagar.

### 4.11 O arquivo de estado da carga de demonstração

`estado/demo-carga-2026-11.json` **não** é um estado de dispositivo: é do script `demonstracao/carga_demo.py` (seção 8). Campos (conferidos em `Estado.iniciar` e `anotar_coleta`): `ancora_s` (o "agora" fixo da carga, em segundos), `semente`, `criado_em` e `coletas` (por lixeira: `ocorrida_em`, `lixeira`, `coleta_id`, `nova`). Serve para **repetir a carga sem duplicar**: a âncora de tempo e a semente são reaproveitadas, então a mesma curva e os mesmos instantes são regenerados; as coletas já registradas não são registradas de novo. Esse arquivo tem **sua própria classe** `Estado` dentro de `carga_demo.py`, sem a proteção de `ErroDeEstado` (ver "Observações").

---

## 5. Como as leituras são geradas

Esta seção resume o caminho de **um** instante até virar um item de leitura (`Emissor._item`):

```
instante nominal (grade de 900 s)  +  jitter fixo (±3 s)   ──►  t = medido_em
        │
        ▼
Mundo.nivel(t)  ──► fração cheia (0..1), função pura da semente
        │
        ▼
Mundo.distancia_verdadeira_mm(t) = altura − nivel × (altura − zona_morta)
        │
        ▼
sensor.medir(...)  ──► 5 amostras com ruído → mediana, desvio, rejeitadas  (ou None = falha do sensor)
sensor.rssi(...)   ──► sinal Wi-Fi plausível
        │
        ▼
item JSON: boot_count, sequencia, medido_em, distancia_mm, rssi, distancia_desvio_mm, leituras_rejeitadas
```

**Simulação de ocupação.** A "ocupação" do simulador existe só como o **nível interno** do `Mundo` (de 0 a 1). Nunca é enviada: o que sai é **distância**. Quem converte distância em `ocupacao_pct` é o `Lixeira::ocupacaoPara()` no Laravel (`CLAUDE.md` §11.4). Isso é intencional: o simulador exercita a **fórmula do backend**, exatamente como o ESP32 fará.

Exemplo do README: 40 % cheia, geometria 260/20 mm → `260 − 0,4 × 240 = 164 mm`. O backend recebe 164 e calcula `(260 − 164) / (260 − 20) × 100 = 40`.

**Reprodutibilidade.** Mesma `--semente` e mesma lixeira → mesma série. Mudar a semente muda os dados (o padrão é `"1"`). A semente do `Mundo` inclui o código da lixeira, então REN-002 e REN-003 não geram a mesma curva.

**Por que o nível não "guarda estado".** Porque `Mundo.nivel(t)` recalcula (e memoriza na memória do processo) tudo desde a origem, sempre na mesma ordem de sorteios. Isso permite que o histórico e o tempo real sejam contínuos sem arquivo de nível. Custo: a primeira consulta de um instante distante da origem percorre todos os minutos até lá (até 180 dias de instalação por padrão). **Justificativa inferida:** é barato o bastante para o uso atual; não há medição registrada no repositório.

---

## 6. Fluxo de execução passo a passo

> **AVISO.** Os comandos abaixo foram confirmados no README do simulador, mas **enviam leituras ao backend que estiver configurado em `config.toml`**. Não os execute contra o banco principal (`renvia`) sem decisão da equipe: eles criam leituras e podem abrir alertas e mudar `ultimo_contato_em` dos dispositivos. Para ensaio, use um clone do banco (a carga de demonstração documenta o procedimento) ou `--sem-enviar`.

**Comandos confirmados (README do simulador):**

```bash
python -m renvia_sim verificar --dispositivos SIM-002
python -m renvia_sim continuo  --dispositivos SIM-002 --intervalo 20 --ciclos 3   # demonstração curta
python -m renvia_sim historico --dispositivos SIM-002 --dias 7
python -m renvia_sim historico --todos --dias 30
python -m renvia_sim continuo  --todos                                             # tempo real, até Ctrl-C
python -m renvia_sim historico --dispositivos SIM-002 --dias 1 --sem-enviar        # só gera e mostra
python -m renvia_sim resetar-estado --todos --confirmar
```

Observações: `verificar` **também** tem efeito no banco: `GET /dispositivo` é uma requisição autenticada de dispositivo, e `ultimo_contato_em` é atualizado em toda requisição autenticada de dispositivo ativo (`CLAUDE.md` §10.3), além de consumir o balde de 10 requisições/minuto. `--sem-enviar` não usa rede nem grava estado, mas **ainda exige** `config.toml` e o arquivo de credenciais.

### Passo a passo (modo `historico`, o mais completo)

1. **Início do programa.** `python -m renvia_sim historico --todos --dias 30` entra em `__main__.main()`. O `argparse` valida os argumentos e o log é configurado (`stderr`).
2. **Configuração.** `config.carregar()` lê `simulador/config.toml` (6 chaves, seção 3.2). Falta de arquivo → erro 1.
3. **Identificação dos dispositivos.** `credenciais.carregar()` lê o JSON do Laravel e valida cada entrada (tipo `simulado`, formato do token, perfil). `--todos` usa todas as chaves do arquivo; `--dispositivos` exige que cada código exista. Para cada dispositivo escolhido, a **lixeira** e a **geometria** já estão na credencial.
4. **Trava.** `TravaDeProcesso` cria `estado/simulador.lock`. Se existir, erro: "Outro simulador parece estar rodando".
5. **Montagem.** Para cada dispositivo: `EstadoDispositivo` (lê o JSON de estado, seção 4), `ClienteApi` (com o token) e `Emissor` (cria o `Mundo`). Um `Semaphore` limita a concorrência total.
6. **Threads.** Cada `Emissor` roda em uma thread (`_executar` → `emissor.historico(dias)`).
7. **Recuperar lote em voo.** `_recuperar_em_voo()` reenvia, se existir, o lote que ficou no ar da execução anterior, com as mesmas chaves.
8. **O que falta enviar.** `historico` calcula `inicio = max(agora − dias×86400, iniciada_em_s)` (nunca antes do início da instalação) e `fim = agora − 90 s`; `_slots_pendentes` devolve só os instantes da grade **ainda não cobertos**. Sem pendência: "Nada pendente... o período já está coberto".
9. **Campanha.** `campanha_retomavel` (mesma grade) ou `nova_campanha` (novo `boot_count`, gravado no JSON **antes** de enviar).
10. **Lotes de até 50.** Para cada lote: `_enviar_lote` → `_item` para cada sequência (**geração das medições**, seção 5) → itens com falha do sensor são omitidos (a sequência é consumida) → `registrar_em_voo` (grava o JSON) → `_postar`.
11. **Requisição HTTP.** `_requisitar` espera o `passo_minimo_s` desde o início da requisição anterior **do mesmo dispositivo**, pega uma vaga do semáforo e chama `ClienteApi.post_json("/api/v1/telemetria", corpo)`. O **corpo** é `{"firmware": "simulador-0.1.0", "leituras": [...]}`. A **autenticação** é o cabeçalho `Authorization: Bearer <id>.<segredo>`.
12. **Resposta do Laravel.** `_postar` decide pelo status:

| Resposta | O que o simulador faz |
|---|---|
| **200** com `resultados` (lista) | Segue para `_interpretar` (tabela da seção 4.9). `200` sem `resultados` é violação do contrato: o dispositivo para (código 3) |
| **429** | Espera `Retry-After` (mínimo 1 s, teto 120 s, 60 s se ausente) + 1 s e **reenvia o mesmo lote**. Mais de 5 seguidos: para |
| **5xx** ou **sem resposta** (conexão, timeout) | Marca a tentativa como **ambígua** (a API pode ter gravado), espera `min(60, 5 × 2^(n−1))` s (5, 10, 20, 40, 60, 60) e **reenvia o mesmo corpo**. Após 6 falhas, a 7ª para o dispositivo (código 3), **mantendo o lote em voo** |
| **401 / 403** | Para o dispositivo (código 3) com a instrução: 401 → `php artisan renvia:provisionar-simulados --rotacionar=SIM-NNN`; 403 → reativar o dispositivo no backend |
| **409** | Para (sem instalação ativa; rodar `renvia:provisionar-simulados`) |
| Outro (400, 413, 415, 422...) | Para: "erro do simulador, não será reenviado igual" |

13. **Atualização do estado local.** Se o lote foi interpretado sem rejeição (ou com `--tolerar-rejeicoes`), `confirmar` soma a faixa à `coberto`, atualiza `ultima_sequencia_confirmada` e zera `em_voo`; o JSON é regravado.
14. **Fim.** Quando todos os lotes foram, `concluir(campanha)` marca a campanha `concluida`. Sai o **resumo final** e a trava é removida no `__exit__`.

**Erro de conexão (resumo):** vira `Resposta(status=None)`, a tentativa é considerada ambígua, há backoff exponencial e **o mesmo corpo** é reenviado. Se a API cair de vez, o dispositivo para com o lote preservado em `em_voo` (`test_api_fora_do_ar_para_o_dispositivo_e_preserva_o_lote_em_voo`), e na próxima execução ele é reenviado.

### Modo contínuo (diferenças)

- Cada execução cria **uma campanha nova** (um boot novo) no primeiro lote.
- Calcula, por intervalo, o próximo instante cujo `medido_em` (com jitter) já passou; entre leituras, **dorme** (`parada.wait`, interrompível).
- Sem `--intervalo`, recupera a lacuna de até 7 dias desde o último instante confirmado (store-and-forward emulado).
- Se a resposta trouxer `configuracao.intervalo_envio_s` diferente, **adota o novo intervalo com campanha nova** (a grade mudou, então a identidade das chaves também).
- `--intervalo` (para demonstrações) **desliga** essa adaptação.

### Como interromper com segurança

Com **`Ctrl-C`** no terminal. O `__main__` captura o `KeyboardInterrupt`, avisa "Ctrl-C: terminando os lotes em andamento...", aciona o `Event parada` e espera as threads. Elas verificam `parada` entre lotes e nas esperas (`_dormir` usa `parada.wait`), levantam `Interrompido` e terminam com: "Interrompido. O estado foi gravado e a próxima execução continua de onde parou". Uma requisição **já em andamento** termina antes (não é abortada no meio). Se a interrupção cair entre o registro "em voo" e a confirmação, o lote fica em `em_voo` e é reenviado na próxima execução: a idempotência torna isso seguro. **Não** feche a janela do terminal à força nem apague `estado/` sem usar `resetar-estado`: isso é exatamente o que causa a repetição de período da seção 4.10.

---

## 7. Como os dispositivos simulados nascem (lado Laravel)

O simulador Python **não cria** lixeiras nem dispositivos: quem cria é um comando do Laravel, que também produz o arquivo de credenciais que o Python lê.

### `php artisan renvia:provisionar-simulados`

**Arquivo:** `backend/app/Console/Commands/ProvisionarSimulados.php`. **Não foi executado** para este documento.

| Opção | Efeito |
|---|---|
| `--ate=N` (2 a 999, padrão 2) | **Alvo**: garante `REN-002` até `REN-N` (e `SIM-002` até `SIM-N`); não é "quantidade a criar" |
| `--iniciada-ha-dias=D` (padrão 180) | A instalação começa D dias atrás; isso limita o histórico máximo que dá para gerar |
| `--arquivo=` | Caminho do JSON de credenciais (padrão `storage/app/private/simulador-credenciais.json`) |
| `--rotacionar=SIM-NNN` | Gera novo token para um dispositivo **simulado** (pode repetir) |
| `--force` | Permite rodar fora de `local`/`testing` |

**O que cria, para cada número N** (numa transação por par, idempotente):

1. **Lixeira** `REN-00N` na organização de desenvolvimento, com descrição `[SIMULADA] Perfil <rótulo> (<litros> L)`, geometria e coordenadas determinísticas (`catalogo()`).
2. **Dispositivo** `SIM-00N` com `tipo = 'simulado'`, `firmware = 'nao-reportado'` e `token_hash = Hash::make(segredo)` (bcrypt, só o hash no banco).
3. **Instalação ativa** ligando os dois, com a observação "Instalação simulada." (`garantirInstalacao`: aceita o par já instalado, recusa conflito com outro vínculo ativo, nunca altera instalação existente). A regra obrigatória do `CLAUDE.md` §7 (dispositivo e lixeira da mesma organização) é conferida.
4. **Entrada no arquivo de credenciais** com os campos `lixeira_codigo`, `dispositivo_codigo`, `dispositivo_id`, `tipo`, `token`, `perfil`, `altura_util_mm`, `zona_morta_mm`, `intervalo_envio_s`, `iniciada_em`, mais o envelope `versao` e `atualizado_em`. Esses são exatamente os campos que `credenciais.py` exige. A geometria e o intervalo vêm **sempre do banco**.

**O perfil** é atribuído por `(N − 2) mod 3`: REN-002 = `corredor` (260/20 mm, 10 L), REN-003 = `sala_aula` (380/20 mm, 30 L), REN-004 = `refeitorio` (520/20 mm, 50 L), e o ciclo se repete. Os valores são **hipotéticos** (comentário do código); são os mesmos três "modelos de referência" do formulário de lixeiras (`CLAUDE.md`, Etapa 28).

**Segurança embutida (Implementado):**

- Só roda em ambiente `local` ou `testing` (ou com `--force`).
- **Nunca toca em dispositivo real:** um `SIM-NNN` que já exista como `real` é erro, e `--rotacionar` recusa qualquer um que não seja `simulado`.
- Uma lixeira `REN-00N` que já exista sem a marca `[SIMULADA]` na descrição é recusada ("Nada foi alterado nela").
- **Os tokens não são impressos** no terminal: ficam só no arquivo (comentário do código: 19 segredos no terminal acabariam no histórico do shell e em tela compartilhada).
- O arquivo é gravado **antes do commit** da transação, para um token nunca ficar só no banco. Se o arquivo existir mas for ilegível, o comando **não o sobrescreve** (perderia os tokens existentes).
- O token completo é `"<id do dispositivo>.<segredo de 43 caracteres>"` (formato do contrato §2.3, `gerarSegredo()` usa 32 bytes aleatórios em base64url).

**O arquivo de credenciais contém tokens em claro.** Está em `backend/storage/app/private/`, ignorado pelo Git (`.gitignore` da pasta; o comando avisa que "serve apenas para desenvolvimento").

### `php artisan renvia:limpar-simulados`

**Arquivo:** `backend/app/Console/Commands/LimparSimulados.php`. **Não foi executado.**

Apaga as **leituras** de dispositivos simulados para o histórico poder ser refeito. Existe porque não há unicidade em `(instalacao_id, medido_em)`: reenviar um período com outro `boot_count` o duplicaria, e a única outra saída seria recriar o banco, o que destruiria também as leituras reais da REN-001.

Salvaguardas (conferidas no código): só `tipo = 'simulado'` (um código real informado recusa o comando inteiro); exige `--confirmar` (sem ele só mostra o que seria apagado); só roda em `local`/`testing`, **sem `--force`**; consulta o próprio PostgreSQL por quem referencia `leituras` e **aborta** se aparecer uma tabela que não conhece; alertas que referenciam as leituras exigem `--incluir-alertas`; sem `CASCADE`; dentro de uma transação confere que as leituras reais e as de fora do alvo continuam intactas, senão desfaz; zera `dispositivos.rssi` quando não sobra nenhuma leitura. Ao terminar avisa: rode `resetar-estado` antes de gerar de novo.

### Dispositivo simulado criado pelo dashboard

**Decisão documentada (`CLAUDE.md` §13, Etapa 20 e 23):** pelo dashboard o admin também pode cadastrar um dispositivo `simulado`; ele nasce **sem token** (a API guarda o hash de um segredo descartado) e o token do simulador Python só é emitido quando o admin o pede ("Gerar token para o simulador Python"). **Limitação (inferida da leitura do código):** o simulador Python lê a **geometria, o perfil e o início da instalação** do arquivo de credenciais, e o único gerador desse arquivo encontrado é `ProvisionarSimulados` (busca por `simulador-credenciais` no repositório). Portanto um dispositivo criado só pelo dashboard não tem entrada nesse arquivo e **não pode ser usado pelo Python sem edição manual do arquivo**. Ele pode, porém, ser usado pelo simulador manual (seção 9).

---

## 8. A carga de demonstração

**Arquivos:** `simulador/demonstracao/carga_demo.py` e `simulador/demonstracao/README.md`; auxiliar `backend/scripts/demonstracao/registrar_coleta_demo.php`. Estudo opcional.

**O que é:** um procedimento temporário (11/2026) que preenche com dados **simulados** o intervalo que o histórico de 30 dias deixou em aberto (de 2026-11-02 18:45Z até o momento da carga) nas lixeiras REN-002 a REN-015, em **cenários** variados (crítico, atenção, normal, com coleta simulada e queda). Serve para o dashboard, os gráficos, os alertas, as coletas e a fila de prioridades aparecerem com dados.

**Como reaproveita o simulador:** usa o `Emissor` (campanhas, `boot_count`, idempotência, ritmo, retentativas), trocando **apenas** a função de nível: em vez do `Mundo` aleatório, um `MundoDeCenario` que interpola uma curva de ocupação por cenário. Ele continua enviando só **distância** bruta; o Laravel calcula a ocupação e abre/fecha alertas. As **coletas** vão pelo serviço oficial `ColetaService::registrarManual` (via o script PHP), entre os lotes, no instante certo.

**Sem `--executar`, só planeja** (leituras por lixeira e alertas previstos), sem gravar nada.

**Travas de segurança (Implementado):** só dispositivos `simulado` (a credencial já recusa outros, e o PHP confere no banco); confere, **somente leitura**, que cada lixeira ainda termina na fronteira esperada (2026-11-02 18:45Z) ou, numa retomada, que o que existe vem da própria carga, senão **aborta**; verifica token e vínculo de cada dispositivo **antes** de gravar qualquer leitura; recusa REN-001.

**Importante para a defesa:** esta carga **foi um evento pontual** e não é um mecanismo contínuo; o README dela diz "não é uma ferramenta de produção nem um mecanismo novo". **Não há reversão automática** (o ponto de volta é o backup do banco anterior à carga). O README também avisa para **não** usar `renvia:limpar-simulados` nem `resetar-estado` para "refazer" a carga.

---

## 9. Comparação com o simulador manual

**Simulador manual** (Etapa 30, `CLAUDE.md` §13): tela "Simulador" do dashboard (`frontend/src/features/simulacao/`, rota `/simulacao`, só admin), que chama `POST /api/v1/simulacao/lixeiras/{id}/leituras` com corpo `{ "ocupacao_pct": N }`. Implementado em `backend/app/Services/SimulacaoManual.php`. Contrato: `docs/api/contrato-simulacao.md`.

### O que é igual

As duas rotas terminam no **mesmo `TelemetriaService`** e, por ele, no mesmo `AlertaService`. A leitura manual **não** é gravada direto em `leituras` nem `alertas` (`SimulacaoManual` chama `$this->telemetria->processar(...)`; a abertura do contrato e o `CLAUDE.md` §13 dizem isso, e um teste varre o código-fonte para garantir). Os dois só usam dispositivos `tipo = 'simulado'`; os dois alimentam o **mesmo histórico**; o debounce de alertas (N = 3, `AlertaService::N`) e a histerese valem igualmente; o **Laravel calcula** a ocupação nos dois casos.

### O que é diferente

| Aspecto | Simulador Python | Simulador manual (React + Laravel) |
|---|---|---|
| Execução | Processo de **linha de comando** na máquina do desenvolvedor | **Clique** em uma tela do dashboard |
| Quantas leituras | Dezenas a milhares, por dispositivo, em lotes de até 50 | **Uma** por envio (limite de 20 por minuto por usuário) |
| Quem escolhe o valor | O **modelo** (perfis, rondas, Poisson, ruído) gera a distância | A **pessoa** escolhe uma ocupação (0 a 100) e o servidor converte em distância (`Lixeira::distanciaPara`) |
| Autenticação | **Bearer** do dispositivo: `Authorization: Bearer <id>.<segredo>`, middleware `AutenticarDispositivo` | **Sessão de admin** (cookie HttpOnly) com **CSRF**, `auth:sanctum` + `usuario.ativo` + `senha.definida` + `papel.organizacional`; superadmin e operador recebem 403 |
| Token | Um token por dispositivo, lido do arquivo de credenciais | **Nenhum token**: o navegador nunca vê nem usa token de dispositivo |
| `boot_count` | **Namespace do Python:** `max(último + 1, segundos desde 2026-01-01)` por campanha (~26 a 27 milhões em 11/2026) | **`2.000.000.000`** fixo (`SimulacaoManual::BOOT_COUNT`), com `sequencia = MAX + 1` da instalação sob o lock do dispositivo (CONVENÇÃO PROVISÓRIA) |
| Horário (`medido_em`) | Do **simulador**: grade + jitter, retroativo ou tempo real | Do **relógio do servidor** (modo B, `medido_em = recebido_em`), tomado depois do lock; o navegador não escolhe |
| Estado local | JSON de estado por dispositivo, trava de processo | **Nenhum**: tudo no servidor (sequência calculada no banco) |
| Elegibilidade | O dispositivo precisa estar no **arquivo de credenciais** (gerado pelo comando Artisan) e ser `simulado` | Regra de **dado**: organização do admin + instalação ativa + dispositivo `simulado` + dispositivo **ativo** |
| Histórico em escala | Sim (30 dias, 19 lixeiras: cerca de 54 mil leituras na regeneração de 02/11/2026, README e CLAUDE.md §12.1) | Não é o propósito |
| Rastro de origem | `boot_count` na casa dos milhões, `firmware = simulador-0.1.0` | `boot_count >= 2e9` identifica a leitura como "manual" sem mudar o schema |
| Efeito visível na hora | Só se o `continuo` estiver rodando | Imediato, com o **progresso do debounce** na tela ("Faltam 2 leituras seguidas a partir de 90 %...") |

### Onde cada um é mais útil

- **Manual:** demonstração ao vivo para a banca. Em dois ou três cliques, sobe uma lixeira de 40 % para 95 % e a tela mostra o alerta abrindo **depois de 3 leituras**, com o contador visível. Não precisa de terminal, de credencial nem de configuração; funciona em qualquer lixeira simulada ativa.
- **Python:** gerar **volume** e **séries realistas** (30 dias de 19 lixeiras), testar idempotência, retentativas e 429, exercitar o dashboard com dezenas de milhares de pontos, e depurar o contrato sem hardware.

### Riscos de executar os dois ao mesmo tempo

> **Inferência a partir das regras documentadas, não testada em conjunto.**

1. **Leitura "retroativa" sem alerta.** O `AlertaService` só avalia leituras com `medido_em` **posterior** ao maior `medido_em` já gravado da lixeira (`CLAUDE.md` §12.1, "Leituras retroativas"). Se o manual gravar uma leitura (relógio do servidor, agora) e o Python tiver uma leitura com `medido_em` ligeiramente anterior a caminho, esta entra no histórico mas **não abre nem fecha alerta**.
2. **O manual recusa quando o servidor está "atrás".** O manual devolve 409 `leitura_anterior_a_mais_recente` se o relógio do servidor não passar da leitura mais recente da lixeira (por exemplo, depois de um Python que gravou instantes ligeiramente adiantados pelo jitter).
3. **Série misturada.** O debounce usa as **últimas leituras da lixeira**, de qualquer origem. Uma leitura manual de 95 % no meio de uma série simulada de 40 % reinicia as contagens, e o "progresso" mostrado na tela passa a refletir a mistura.
4. **Impacto no histórico:** as leituras manuais ficam no mesmo histórico, em `boot_count >= 2e9`; uma análise que precise excluí-las usa `boot_count < 2000000000` (`CLAUDE.md` §11.2, "Namespace da simulação manual").
5. **O Python não sabe do manual.** O estado local só conhece as chaves do próprio simulador. Não há colisão de chave (namespaces diferentes), mas também não há coordenação: a trava de processo (`simulador.lock`) só impede dois **Pythons**.
6. **Ruído nos dois lados nos dados de demonstração.** As duas rotas afetam `dispositivos.ultimo_contato_em` e `dispositivos.rssi`, e fazem a lixeira parecer "online".

**Recomendação prática (decisão da seção 10):** não rode o Python continuamente durante a apresentação; use o manual.

---

## 10. Como apresentar o simulador Python ao professor

### Decisão atual (da equipe, para a apresentação)

- **Manter** o simulador Python no projeto.
- Usar o **simulador manual** do dashboard como **principal demonstração de simulação na interface**.
- Explicar o Python como **ferramenta de testes e geração de dados em escala**.
- **Não rodar o Python continuamente** durante a apresentação sem necessidade.
- **Priorizar o ESP32 físico** quando estiver funcionando (o firmware fica em `firmware/src/main.cpp`; hoje ele só mede e mostra no OLED, ainda sem enviar à API, então a demonstração com o ESP32 depende de essa integração estar pronta).

### Mensagens-chave

1. O simulador **não é um atalho no banco**: ele passa pela **mesma API pública** do ESP32, com autenticação, validação e alertas.
2. Os dados simulados **são identificados como tal** (`dispositivos.tipo = 'simulado'`, selo SIMULADO no dashboard) e **nunca se misturam** com a REN-001 real.
3. **Tudo é sintético**: serve para validar o sistema, não para medir lixo de verdade.
4. A parte tecnicamente interessante é a **idempotência**: reenviar uma leitura não a duplica, e o simulador guarda um pequeno **arquivo de estado** para nunca reaproveitar uma chave.

### Roteiro oral (cerca de 1 a 2 minutos)

> "Para testar o RenVia sem ter vinte lixeiras físicas, a gente criou um simulador em Python. Ele finge ser um ESP32: gera leituras de distância, como o sensor ultrassônico mediria, e envia para a mesma API do Laravel que o ESP32 vai usar, com o mesmo token e o mesmo formato JSON. Ele nunca fala com o banco: tudo passa pela API, então a validação, o cálculo da ocupação e os alertas são exatamente os do sistema real.
>
> Cada lixeira simulada tem um dispositivo marcado como `simulado` no banco, e é por esse campo, e não pelo nome, que o sistema e o dashboard sabem que não é um dado físico.
>
> Um detalhe importante: a API não aceita leitura repetida, ela identifica cada leitura por três números, a instalação, um contador de boot e uma sequência. Se o simulador reiniciasse do zero, as leituras novas poderiam ser descartadas por parecerem repetidas. Por isso ele guarda um arquivo JSON por dispositivo com o que já enviou e o contador de boot, e nunca reaproveita um número.
>
> Na demonstração ao vivo, a gente usa o simulador manual do próprio dashboard, em que o admin escolhe uma ocupação e envia uma leitura: dá para ver o alerta abrir depois de três leituras seguidas. O Python fica para gerar histórico em escala, por exemplo trinta dias de vinte lixeiras, e para testar falhas de rede. E quando o ESP32 físico estiver funcionando, ele passa a ser a fonte principal."

### O que **não** dizer

- Que o simulador "mede" ou "prova" algo sobre o hardware: os números são palpites.
- Que a idempotência do simulador é "garantida": ela reduz o risco; a garantia final é do backend, e se o estado local for perdido o período se duplica (4.10).
- Que ele "grava no banco".

---

## 11. Decisões arquiteturais

Cada decisão traz o rótulo (documentada, inferida ou limitação), uma alternativa comum e o principal trade-off.

**D1. Python puro, sem dependências (biblioteca padrão).**
*Documentada* (README: "Sem dependências: só biblioteca padrão. Não há venv nem `requirements.txt`"; justificativa no próprio README: na máquina de referência `requests` só existe na 3.13 e `python` é a 3.14, então sem dependência externa o resultado não depende do interpretador chamado). *Alternativa:* `requests`/`httpx` e `pytest`. *Trade-off:* o `urllib` é mais verboso e o tratamento de erros é manual (`cliente_api.py`), mas não há instalação, venv nem conflito de versão.

**D2. Usar a API pública, nunca o banco.**
*Documentada* (CLAUDE.md §10.1: "O simulador usa a MESMA API de telemetria do ESP32. Não criar API nem arquitetura paralela"; README). *Alternativa:* inserir direto em `leituras` com SQL, que seria mais rápido. *Trade-off:* mais lento (limites de 10 requisições/minuto, lotes de 50), mas **exercita o caminho inteiro** (autenticação, validação, derivados, idempotência, alertas) e garante que o dado simulado seja indistinguível, para o backend, de um dispositivo.

**D3. Estado em JSON local, um arquivo por dispositivo.**
*Justificativa inferida* (o README e `estado.py` documentam o **motivo** da existência do estado, mas não comparam alternativas): simples de ler e depurar, sem banco extra, equivalente à NVS do ESP32, e a gravação atômica (`os.replace`) evita arquivo meio escrito. *Alternativas:* SQLite local; guardar o estado no próprio PostgreSQL. *Trade-offs:* o JSON não tem transação nem consulta (por isso há uma trava de processo e uma única thread por arquivo); guardar no PostgreSQL violaria "o simulador não acessa o banco" e criaria uma tabela que não existe no schema.

**D4. `boot_count` como namespace por campanha, derivado do relógio.**
*Documentada* (CLAUDE.md §11.2 e `estado.py`). *Alternativa:* seguir o ESP32 (+1 por execução, começando em 1), que é o que o contrato §13.3 sugere. *Trade-off:* a alternativa é frágil (apagar o estado faz colidir com chaves antigas e **descarta leituras em silêncio**); o namespace derivado do relógio é à prova disso, ao custo de o valor deixar de significar "número de reinícios" (consequência registrada para alertas futuros).

**D5. `sequencia` como função pura do instante.**
*Justificativa inferida* (código e docstring): mesma chave, mesmo instante, sempre. *Alternativa:* um contador que só incrementa. *Trade-off:* a função pura permite retomar e regenerar sem guardar o contador, mas obriga a campanha a ter uma grade fixa (mudar o intervalo abre campanha nova).

**D6. Registrar o lote "em voo" antes de enviar.**
*Implementado* (`registrar_em_voo`; comentário no código). *Alternativa:* só registrar depois da resposta. *Trade-off:* uma gravação a mais por lote, mas cobre exatamente o caso "o processo caiu sem saber se a API gravou": o próximo início reenvia o mesmo lote e a idempotência resolve.

**D7. Mundo como função pura (determinístico).**
*Documentada* (docstring de `mundo.py`). *Alternativa:* guardar o nível atual em arquivo e continuar. *Trade-off:* a pureza dá histórico e tempo real contínuos, retomada exata e testes simples, ao custo de recalcular desde a origem.

**D8. Geometria, intervalo e início da instalação vêm do banco via arquivo de credenciais.**
*Documentada* (comentário em `ProvisionarSimulados::entrada`: "Geometria e instalação vêm SEMPRE do banco"). *Alternativa:* o simulador ter uma tabela própria de lixeiras. *Trade-off:* uma fonte única de verdade, ao custo de depender de um comando do Laravel e de um arquivo com token em claro (ver "Observações").

**D9. Interpretação de `aceita`/`duplicada`/`rejeitada` como "o firmware fará".**
*Documentada* (contrato §5.5, §8 e §12.3; docstring do `emissor`). A diferença consciente: o simulador **para** o dispositivo em 401/403/409/outros 4xx, em vez de reter a fila e tentar de novo mais tarde, como o contrato recomenda ao firmware (§12.3). *Justificativa inferida:* para um simulador de desenvolvimento, falhar alto e depressa ajuda a achar bug; um fila persistente de longo prazo não faz sentido num processo de linha de comando.

**D10. Trava de processo em vez de coordenação.**
*Implementado.* *Alternativa:* bloqueio de arquivo do sistema (`msvcrt.locking` ou similar) ou detecção de PID vivo. *Trade-off:* o arquivo de trava não é "roubado" quando fica velho (no Windows `os.kill(pid, 0)` mata o processo); a pessoa precisa apagar à mão depois de uma queda.

**D11. Simulador manual como caminho separado, sem executar Python pelo Laravel.**
*Documentada* (`contrato-simulacao.md`; CLAUDE.md §14: "NÃO executar o Python pelo Laravel, nem criar processo em background, agendador, fila..."). *Alternativa:* o botão do dashboard disparar o Python. *Trade-off:* a alternativa acoplaria a API a um interpretador e a processos longos; manter os dois caminhos independentes é mais simples, ao custo de duas formas de gerar leitura.

---

## 12. Glossário

| Termo | Significado |
|---|---|
| **Simulador Python** | A pasta `simulador/`: cliente HTTP que gera leituras sintéticas e as envia à API |
| **Simulador manual** | A tela "Simulador" do dashboard, que envia uma leitura por clique pelo Laravel |
| **Dispositivo simulado** | Linha de `dispositivos` com `tipo = 'simulado'` (ex.: `SIM-002`) |
| **Perfil** | Tabela de números que descreve o uso de uma lixeira (`corredor`, `sala_aula`, `refeitorio`) |
| **Mundo** | Módulo que calcula o nível da lixeira em cada instante |
| **Ronda** | Esvaziamento agendado da lixeira no modelo (10 % são puladas) |
| **Campanha** | Trecho contínuo de envio de um dispositivo com um `boot_count` próprio e uma grade fixa de instantes |
| **Grade** | Instantes múltiplos de `intervalo_s` onde uma leitura é esperada |
| **Instante nominal / jitter** | O instante exato da grade e o pequeno deslocamento (±3 s) que dá o `medido_em` |
| **`boot_count`** | No ESP32, contador de inicializações (NVS). No simulador, namespace de idempotência por campanha |
| **`sequencia`** | Posição da leitura dentro da campanha; função pura do instante |
| **Idempotência** | Reenviar a mesma leitura não a duplica: `UNIQUE (instalacao_id, boot_count, sequencia)` |
| **`duplicada`** | Status de item que a API já tinha: **não é erro** |
| **Lote em voo** | Lote enviado cuja resposta não foi confirmada; é reenviado com as mesmas chaves |
| **Cobertura** | Faixas de instantes que a API já confirmou (campo `coberto`) |
| **Estado** | O JSON local `estado/SIM-xxx.json` |
| **Credenciais** | O JSON gerado pelo Laravel com tokens e geometria |
| **Bearer** | Esquema de cabeçalho `Authorization: Bearer <token>` |
| **Backoff** | Espera crescente entre retentativas (5, 10, 20, 40, 60 s) |
| **Store-and-forward** | Guardar leituras durante uma queda e enviá-las depois; o simulador emula isso com cobertura e `em_voo` |
| **Semente** | Texto que fixa a sequência pseudoaleatória: mesma semente, mesma série |
| **Debounce** | Exigir N = 3 leituras seguidas para abrir ou fechar um alerta |
| **Namespace do manual** | `boot_count = 2.000.000.000`, reservado ao simulador manual |
| **Trava** | `estado/simulador.lock`: impede dois simuladores ao mesmo tempo |

---

## 13. Como estudar esta parte do código

1. **Comece pelo README do simulador** (275 linhas). Leia "Campanhas" e "Limite conhecido" duas vezes.
2. **Abra `estado.py`** (225 linhas): leia o docstring, `Campanha`, `nova_campanha` e `_ler`/`_salvar`. Abra `SIM-002.json` (se tiver o arquivo local) lado a lado e reconheça os campos da seção 4.3.
3. **Em seguida, `emissor.py`:** siga `historico` → `_enviar_lote` → `_postar` → `_interpretar`. Observe as constantes do topo.
4. **Depois, `__main__.py`:** só o fluxo `main` → `_rodar` → `_executar`.
5. **`mundo.py` e `sensor.py`** por último, só para poder explicar "de onde vêm os números".
6. **Teste mental:** pegue `test_estado.py` e `test_emissor.py` e leia os **nomes** dos testes: eles são a lista do que o mecanismo garante.
7. **Lado Laravel:** abra `ProvisionarSimulados.php` (`handle`, `provisionarUm`, `entrada`) e compare `entrada()` com o que `credenciais.py` exige.
8. **O que observar na interface:** na lista de lixeiras, o selo REAL × SIMULADO; no detalhe de uma lixeira simulada, o gráfico com a série tracejada; em Dispositivos, o tipo.
9. **O que observar na API:** `GET /api/v1/lixeiras` (campo `origem`); nunca teste o `POST /telemetria` com `curl` do mesmo dispositivo enquanto o simulador roda (compartilha o balde de 10/min).
10. **O que você precisa saber explicar ao professor:** (a) por que existe o arquivo de estado; (b) a diferença entre `boot_count` real e simulado; (c) que tudo passa pela API; (d) o que acontece se o estado for apagado; (e) a diferença entre o Python e o manual.

---

## 14. Perguntas que o professor pode fazer

**1. Por que o simulador Python usa arquivos JSON locais?**
Porque a API descarta leituras repetidas, identificadas por `(instalacao_id, boot_count, sequencia)`. Se o simulador reiniciasse sem memória e reutilizasse um `boot_count`, leituras novas seriam descartadas em silêncio (`duplicada`). O arquivo guarda o último `boot_count`, as campanhas, o que a API já confirmou e o lote que ficou no ar. É o equivalente à NVS do ESP32. Ver 4.1.

**2. Como sabemos se uma lixeira é simulada?**
Pela coluna `dispositivos.tipo` do dispositivo instalado nela (`'simulado'` ou `'real'`), nunca pelo código (`SIM-...`) nem pelo payload. A API de consulta expõe `origem` e o dashboard mostra o selo. O Python ainda recusa credenciais de tipo diferente de `simulado` e `verificar` confere o tipo na resposta de `GET /dispositivo`. A marca `[SIMULADA]` na descrição é só uma trava do comando de provisão.

**3. Qual a diferença entre o simulador Python e o web (manual)?**
O Python é um processo de linha de comando, autenticado com **Bearer do dispositivo**, que gera séries inteiras (histórico ou tempo real) a partir de um modelo, com `boot_count` por campanha e estado em JSON. O manual é um **clique no dashboard**, autenticado por **sessão de admin com CSRF**, que envia **uma** leitura com a ocupação escolhida, usa `boot_count = 2.000.000.000` e o horário do servidor. Os dois passam pelo mesmo `TelemetriaService` e `AlertaService`. Ver seção 9.

**4. O simulador acessa o banco de dados?**
Não. O pacote `renvia_sim` só fala HTTP. Quem grava é o Laravel. A única exceção é o script de carga de demonstração, que consulta o banco **somente leitura** como trava e chama um script PHP (seção 8).

**5. Como o simulador se autentica?**
Com o token do dispositivo, no cabeçalho `Authorization: Bearer <id>.<segredo>`, exatamente como o ESP32. O banco guarda só o hash (bcrypt). O token vem do arquivo de credenciais gerado pelo Laravel.

**6. O que acontece se o arquivo de estado for apagado?**
O simulador não sabe o que já enviou. O novo `boot_count` vem do relógio, então **não colide**, mas o período é **reenviado** e fica **duplicado** no banco (mesmo `medido_em` com `boot_count` diferente; não há unicidade nessas colunas). Para corrigir: limpar as leituras simuladas e resetar o estado. Ver 4.10.

**7. E se o arquivo de estado estiver corrompido?**
Se o JSON for inválido, o simulador **para** com `ErroDeEstado` e uma mensagem pedindo para corrigir ou apagar, e sai com código 1; ele não recomeça do zero em silêncio. Para descartar, `resetar-estado --confirmar` apaga o arquivo direto. (JSON válido porém vazio ou com chaves faltando não é validado; ver "Observações".)

**8. O que é `boot_count` no simulador? É igual ao do ESP32?**
Não. No ESP32 é a contagem de inicializações (+1 por boot, NVS), e aumento significa reinício físico. No simulador é um **namespace de idempotência**: cada campanha recebe `max(último + 1, segundos desde 2026-01-01)`, hoje na casa dos 26 milhões. Não representa reinício. `CLAUDE.md` §11.2.

**9. Como a API trata uma leitura repetida?**
`INSERT ... ON CONFLICT (instalacao_id, boot_count, sequencia) DO NOTHING`; a resposta é `200` com `status: "duplicada"` para o item (não é erro). O primeiro registro vence, inclusive o `recebido_em`. O simulador conta a duplicada e só avisa se ela não era esperada (nenhuma retentativa ambígua).

**10. O que o simulador faz quando a conexão cai?**
Trata como falha ambígua (a API pode ter gravado), espera com backoff (5, 10, 20, 40, 60 s), reenvia **o mesmo lote com as mesmas chaves** e, após 6 falhas, para o dispositivo preservando o lote "em voo" no estado. Na próxima execução o lote é reenviado e a idempotência resolve.

**11. Por que Python e não PHP ou JavaScript?**
**Justificativa inferida:** é uma ferramenta de desenvolvimento independente do backend, e o README o descreve como cliente HTTP externo da API. O repositório não registra uma decisão sobre a linguagem; a decisão documentada é "só biblioteca padrão". Se perguntarem, diga que o importante é que o simulador seja **um cliente da API**, e a linguagem é secundária.

**12. Por que não inserir direto no banco, que seria mais rápido?**
Porque o objetivo é testar o **sistema inteiro**: autenticação, validação, cálculo de derivados, idempotência e alertas. Inserir direto contornaria justamente o que se quer provar, e geraria dados que o backend nunca aceitaria. CLAUDE.md §10.1 proíbe arquitetura paralela.

**13. Os dados simulados podem ser confundidos com dados reais?**
Não, se o sistema for usado como projetado: o `tipo = 'simulado'` marca o dispositivo, o dashboard mostra o selo, e a REN-001 nunca é tocada. Mas o **histórico no banco é sintético**: qualquer análise de coleta precisa tratar isso (por exemplo, as leituras do simulador manual são `boot_count >= 2e9`).

**14. As leituras simuladas provam que o sistema funciona com lixeiras reais?**
Não. Provam que o **software** (API, banco, alertas, dashboard) funciona com um volume plausível. Taxas de enchimento, ruído e rondas são palpites (`perfis.py`, `sensor.py`); só o ESP32 físico mostrará o comportamento real do sensor e do Wi-Fi.

**15. O que impede dois simuladores de rodarem ao mesmo tempo?**
A trava `estado/simulador.lock`, criada de forma atômica (`O_CREAT | O_EXCL`). Dois processos poderiam escolher o mesmo `boot_count`. Ela só vale entre simuladores Python; não impede o simulador manual do dashboard (que usa outro namespace).

**16. Por que o simulador espera 6,5 segundos entre requisições?**
O limite da API é 10 requisições por minuto por dispositivo (6,0 s), compartilhado entre todas as rotas do dispositivo. 6,5 s dá margem (`config.exemplo.toml`). Se mesmo assim vier 429, o simulador espera o `Retry-After` e reenvia.

**17. Como o simulador gera o "histórico de 30 dias"?**
`historico --dias 30`: calcula os instantes da grade (de 900 em 900 s) dentro da janela, pula os já cobertos, e envia em lotes de 50 com `medido_em` retroativo (permitido para dispositivos `simulado` desde 2025-01-01). As rondas e os depósitos vêm de `mundo.py`. O Laravel calcula a ocupação e os alertas na ordem cronológica.

**18. Rodar o simulador pode abrir alertas?**
Sim, e é o objetivo: 3 leituras seguidas a partir de 70 % abrem o alerta de atenção, e a partir de 90 %, o crítico (debounce N = 3, `CLAUDE.md` §12.1). Por isso a execução contra o banco principal exige decisão.

---

## 15. Observações encontradas durante a documentação

Registro factual de divergências e fragilidades. **Nada foi corrigido** (a tarefa é só documentação).

1. **README do simulador omite `tempo.py` na árvore "Estrutura".** O módulo `renvia_sim/tempo.py` existe e é usado por `estado.py`, `credenciais.py` e `emissor.py`, mas não aparece na listagem do README.
2. **Contrato §13.3 (corrigido em 19/11/2026).** O contrato dizia que o simulador deveria manter `boot_count` "+1 a cada execução". O código (`estado.py`) usa `max(último + 1, segundos desde 2026-01-01)` por campanha, documentado no README e em `CLAUDE.md` §11.2; o texto do contrato foi alinhado ao código, sem mudar o algoritmo.
3. **Estado: JSON válido mas vazio ou com estrutura errada não é validado.** `EstadoDispositivo.__init__` faz `self._ler() or {...}`: `{}`, `[]`, `null` e `0` são tratados como "sem arquivo", sem erro; um JSON válido com chaves faltando só falha adiante com `KeyError`/`TypeError`. Só o JSON **inválido** gera `ErroDeEstado` (testado). `versao` e `codigo` são escritos mas nunca conferidos ao ler (um arquivo copiado de outro dispositivo não seria detectado). Inferido da leitura; **sem teste**.
4. **Campos do estado somente informativos:** `criada_em` e `ultima_sequencia_confirmada` (e `versao`, `codigo`) são gravados e não lidos por nenhuma lógica.
5. **A carga de demonstração acopla-se a internos do `Emissor`.** `carga_demo.py` chama `_item`, `_enviar_lote` e `_checar_parada` (métodos "privados" por convenção de nome) e substitui `emissor.mundo`. Uma mudança nessas assinaturas quebra a carga.
6. **`carga_demo.py` lê `backend/.env`** (para as credenciais do `psql`) e executa `psql` e `php`. Isso é coerente com seu README (travas somente leitura), mas contraria a frase genérica "o simulador não acessa o banco" se ela for lida como vale para a pasta `simulador/` inteira. A classe `Estado` da carga também não trata JSON corrompido com mensagem própria (levanta o erro do `json`).
7. **Tokens de dispositivo simulado em claro no arquivo de credenciais.** `ProvisionarSimulados` grava o token em `backend/storage/app/private/simulador-credenciais.json` (ignorado pelo Git; o comando avisa). `CLAUDE.md` §14 diz "NÃO devolver, gravar ou logar o token de dispositivo em claro fora da resposta de criação (só dispositivo `real`) e de rotação"; o arquivo é o canal documentado do contrato §13.1 e anterior à Etapa 20, mas a tensão com essa regra merece decisão explícita (por exemplo, restringir ao ambiente local).
8. **Dispositivo simulado criado pelo dashboard não entra no simulador Python.** O único gerador do arquivo de credenciais encontrado é `ProvisionarSimulados`; o Python exige `perfil`, geometria e `iniciada_em` desse arquivo. Inferência, não testada.
9. **O simulador para em 401/403/409 em vez de manter fila e tentar mais tarde,** diferentemente do que o contrato §12.3 prescreve ao firmware. É coerente com um simulador de desenvolvimento, mas é um comportamento distinto do que o firmware terá de fazer.
10. **Eventos `boot` e `erro_sensor` ainda não são enviados** (desvio D13 do README; o endpoint existe desde a Etapa 20). O simulador só omite a leitura e deixa o buraco na `sequencia`.
11. **A contagem de 53 testes é por leitura do código** (métodos `test_*`); os testes não foram executados para este documento.
12. **Risco de execução simultânea Python + manual** (seção 9) é inferência das regras documentadas (fronteira de alertas, `leitura_anterior_a_mais_recente`), não observação em teste. Vale um teste manual em banco clonado antes de afirmar em público.
13. **Dados de coordenadas.** O README descreve a grade de 0,0005° ao redor de (0, 0) (decisão D4); `CLAUDE.md` registra que as 19 simuladas foram reposicionadas no campus em 12/11/2026. O README do simulador não menciona esse reposicionamento.
14. **Comentário desatualizado em `sensor.py`.** O cabeçalho dizia que `firmware/src` estava vazio; o comentário foi corrigido (19/11/2026) para descrever `firmware/src/main.cpp` (156 linhas: Wi-Fi, HC-SR04 e OLED, sem envio à API). O texto de `sensor.py` continua correto no essencial: o contrato do firmware real ainda não foi confrontado com as hipóteses do simulador.
