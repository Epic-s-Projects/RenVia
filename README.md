# RenVia

> Plataforma IoT para telemetria e gestão inteligente de pontos de descarte.

O **RenVia** é um projeto acadêmico desenvolvido no curso de **Sistemas de Informação da FHO**, relacionado à **ODS 9 — Indústria, Inovação e Infraestrutura**.

O projeto busca demonstrar como **IoT, sensores e sistemas de informação** podem transformar recipientes de descarte em ativos conectados, capazes de gerar dados para monitoramento e apoio à tomada de decisão.

> **Status:** 🚧 Projeto em desenvolvimento.

---

## 📌 Sobre o projeto

Em muitos ambientes, a coleta de resíduos ocorre seguindo horários ou rotas predefinidas, sem considerar diretamente o nível real de ocupação dos recipientes.

O RenVia propõe utilizar sensores e dispositivos IoT para coletar informações das lixeiras e disponibilizá-las em uma plataforma web.

O fluxo principal do sistema é:

```text
Sensores
   ↓
ESP32
   ↓
Wi-Fi
   ↓
HTTP / JSON
   ↓
Laravel REST API
   ↓
PostgreSQL
   ↓
React
   ↓
Dashboard
```

Uma lixeira física será utilizada como protótipo para validar o funcionamento da plataforma.

---

## 🎯 Objetivo

O objetivo principal do RenVia é desenvolver uma plataforma capaz de monitorar pontos de descarte utilizando **IoT + software + análise de dados**.

A plataforma deverá permitir:

* monitorar a ocupação das lixeiras;
* armazenar o histórico das medições;
* gerenciar lixeiras e dispositivos IoT;
* identificar dispositivos online e offline;
* gerar alertas;
* visualizar informações através de dashboard;
* identificar pontos que precisam de coleta;
* diferenciar dispositivos reais e simulados;
* registrar coletas;
* futuramente monitorar peso e temperatura;
* futuramente analisar o comportamento de enchimento.

---

## 🧪 MVP

O primeiro objetivo técnico do projeto é completar o seguinte fluxo:

```text
HC-SR04
   ↓
ESP32
   ↓
Wi-Fi
   ↓
Laravel
   ↓
PostgreSQL
   ↓
React
   ↓
Dashboard
```

O sensor ultrassônico **HC-SR04** será instalado na parte superior da lixeira e apontado para baixo.

A distância medida será utilizada, após calibração, para estimar o percentual de ocupação.

### Marco principal do MVP

O primeiro grande marco será:

> **Alterar fisicamente o conteúdo da lixeira e visualizar a mudança correspondente no dashboard.**

Somente depois desse fluxo funcionar serão adicionados outros sensores e funcionalidades.

---

## 🏗️ Arquitetura

A arquitetura prevista atualmente é:

```text
┌──────────────────┐
│     Sensores     │
└────────┬─────────┘
         ↓
┌──────────────────┐
│      ESP32       │
│    Firmware C++  │
└────────┬─────────┘
         │ Wi-Fi
         ↓
┌──────────────────┐
│   HTTP / JSON    │
└────────┬─────────┘
         ↓
┌──────────────────┐
│   Laravel API    │
└────────┬─────────┘
         ↓
┌──────────────────┐
│    PostgreSQL    │
└────────┬─────────┘
         ↓
┌──────────────────┐
│      React       │
│    Dashboard     │
└──────────────────┘
```

---

## 💻 Tecnologias

### IoT / Firmware

* ESP32;
* C++;
* Arduino Framework;
* PlatformIO;
* Visual Studio Code;
* Wi-Fi;
* HTTP;
* JSON.

O **Arduino IDE** poderá ser utilizado durante estudos e testes iniciais, mas o ambiente oficial do firmware será **PlatformIO + VS Code**.

### Backend

* PHP;
* Laravel;
* REST API.

### Banco de dados

* PostgreSQL.

### Frontend

* React.

---

## 🔧 Hardware

O projeto possui atualmente:

* 2x ESP32 de 30 pinos;
* sensor ultrassônico HC-SR04;
* célula de carga de 5 kg;
* módulo HX711;
* sensor de temperatura DS18B20;
* sensor PIR HC-SR501;
* display OLED I2C;
* leitor RFID MFRC522;
* servo motor SG90;
* LEDs;
* buzzer;
* botões;
* conversor de nível lógico 3,3 V / 5 V;
* protoboard;
* jumpers;
* resistores;
* capacitor de 470 µF;
* transistor BC547;
* fonte 5 V / 2 A;
* lixeira Arqplast CF10 de 10 L.

Nem todos esses componentes fazem parte do MVP.

---

## 🗑️ Lixeira e dispositivo são entidades diferentes

No RenVia, a **lixeira física** e o **dispositivo IoT** são tratados separadamente.

Exemplo:

```text
REN-001
Lixeira física
     ↓
ESP32-001
Dispositivo instalado
```

Caso o ESP32 apresente defeito:

```text
REN-001
     ↓
ESP32-001
     ↓
substituição
     ↓
ESP32-002
```

A lixeira continua sendo `REN-001`.

O histórico desse relacionamento é armazenado através das **instalações**.

---

## 🏢 Multi-tenancy

O RenVia está sendo projetado como uma plataforma **multi-tenant**.

Isso significa que diferentes organizações poderão utilizar a mesma aplicação mantendo seus dados logicamente isolados.

```text
RenVia
│
├── Organização A
│   ├── usuários
│   ├── lixeiras
│   └── dispositivos
│
└── Organização B
    ├── usuários
    ├── lixeiras
    └── dispositivos
```

### Papéis de usuário

Inicialmente existem três papéis:

| Papel        | Função                              |
| ------------ | ----------------------------------- |
| `superadmin` | Administração global da plataforma  |
| `admin`      | Administração de uma organização    |
| `operador`   | Operações dentro de uma organização |

Regras principais:

```text
superadmin → não pertence a uma organização
admin      → pertence a uma organização
operador   → pertence a uma organização
```

O primeiro `superadmin` deverá ser criado de forma controlada durante a implantação.

Não haverá inicialmente cadastro público de organizações ou usuários.

---

## 🗃️ Banco de dados

A modelagem atual possui as seguintes entidades:

```text
organizacoes
usuarios
lixeiras
dispositivos
instalacoes
leituras
alertas
eventos
coletas
```

### Relacionamentos principais

```text
ORGANIZACOES
 ├── USUARIOS
 ├── LIXEIRAS
 └── DISPOSITIVOS

LIXEIRAS ─────┐
              ├── INSTALACOES ── LEITURAS
DISPOSITIVOS ─┘               └─ EVENTOS

LIXEIRAS ── ALERTAS
LIXEIRAS ── COLETAS
USUARIOS ── COLETAS
EVENTOS ─── COLETAS
```

Os scripts PostgreSQL são mantidos separadamente por tabela para facilitar documentação, estudo e manutenção.

---

## 📡 Telemetria

O ESP32 enviará dados ao backend através de requisições HTTP utilizando JSON.

Exemplo conceitual:

```json
{
  "firmware": "1.0.0",
  "boot_count": 14,
  "sequencia": 123,
  "medido_em": "2026-08-26T18:30:00Z",
  "distancia_mm": 184,
  "rssi": -61
}
```

Sempre que possível, o RenVia preservará os **dados brutos enviados pelos sensores**.

O backend será responsável por calcular informações derivadas, como:

* percentual de ocupação;
* peso calibrado;
* status da lixeira;
* alertas.

---

## 🔁 Idempotência da telemetria

Cada leitura é identificada logicamente pela combinação:

```text
instalacao_id
+
boot_count
+
sequencia
```

No banco:

```sql
UNIQUE (instalacao_id, boot_count, sequencia)
```

O `boot_count` identifica a inicialização atual do ESP32 e a `sequencia` identifica cada leitura realizada durante essa inicialização.

Isso ajuda a impedir que o reenvio da mesma telemetria gere registros duplicados.

---

## 🚦 Estados e alertas

Os limites iniciais são:

|        Ocupação | Estado  |
| --------------: | ------- |
|   abaixo de 70% | NORMAL  |
| a partir de 70% | ATENÇÃO |
| a partir de 90% | CRÍTICO |

Para evitar mudanças constantes próximas aos limites, será utilizada inicialmente uma **histerese de 5 pontos percentuais**.

```text
NORMAL → ATENÇÃO
ocupação >= 70%

ATENÇÃO → NORMAL
ocupação < 65%

ATENÇÃO → CRÍTICO
ocupação >= 90%

CRÍTICO → ATENÇÃO
ocupação < 85%
```

Esses valores deverão ser avaliados e calibrados utilizando medições reais.

---

## 🖥️ Dashboard

O dashboard poderá apresentar:

* lixeiras monitoradas;
* percentual de ocupação;
* status;
* última comunicação;
* dispositivos online/offline;
* histórico de leituras;
* gráficos;
* alertas;
* localização;
* registros de coleta;
* identificação entre dados reais e simulados.

Peso e temperatura serão adicionados após a evolução do hardware.

---

## 🧪 Dispositivos simulados

Além do protótipo físico, o RenVia deverá possuir dispositivos simulados.

Exemplo:

```text
REN-001 → REAL

REN-002 → SIMULADA
REN-003 → SIMULADA
REN-004 → SIMULADA
...
```

Isso permitirá testar o backend, banco de dados e dashboard em uma escala maior sem depender de várias lixeiras físicas.

O sistema deverá identificar claramente dados **REAIS** e **SIMULADOS**.

---

## 🔌 API REST

Alguns endpoints previstos são:

```http
POST /api/v1/telemetria
POST /api/v1/eventos

GET /api/v1/lixeiras
GET /api/v1/lixeiras/{id}
GET /api/v1/lixeiras/{id}/leituras
GET /api/v1/alertas
```

> Os endpoints ainda poderão evoluir durante a implementação.

---

## 📁 Estrutura do projeto

A estrutura definitiva será atualizada conforme os módulos forem implementados.

Exemplo previsto:

```text
renvia/
│
├── backend/
│   └── Laravel REST API
│
├── frontend/
│   └── React
│
├── firmware/
│   └── ESP32 / PlatformIO
│
├── database/
│   └── Scripts PostgreSQL
│
├── docs/
│   └── Documentação do projeto
│
└── README.md
```

> 🚧 Esta estrutura poderá mudar conforme o desenvolvimento avançar.

---

## 🚧 Status do desenvolvimento

### Definido / documentado

* [x] Definição do problema;
* [x] definição do escopo inicial;
* [x] arquitetura geral;
* [x] escolha das principais tecnologias;
* [x] definição do MVP;
* [x] levantamento do hardware;
* [x] modelagem inicial do banco;
* [x] separação entre lixeira e dispositivo;
* [x] estratégia multi-tenant;
* [x] papéis `superadmin`, `admin` e `operador`;
* [x] scripts PostgreSQL iniciais;
* [x] regras iniciais de alertas e histerese;
* [x] estratégia de dispositivos reais e simulados.

### Em desenvolvimento

* [ ] Prototipação da interface;
* [ ] preparação do ambiente Laravel;
* [ ] preparação do ambiente React;
* [ ] preparação do projeto PlatformIO;
* [ ] testes iniciais do ESP32;
* [ ] teste individual do HC-SR04;
* [ ] calibração do sensor na lixeira;
* [ ] definição do `PINOUT.md`;
* [ ] implementação das migrations/models;
* [ ] autenticação e autorização;
* [ ] implementação da API REST;
* [ ] integração ESP32 → API;
* [ ] persistência da telemetria;
* [ ] dashboard do MVP;
* [ ] simulador de dispositivos;
* [ ] testes de integração.

---

## 🗺️ Roadmap

### Fase 1 — MVP

```text
ESP32
→ HC-SR04
→ Wi-Fi
→ Laravel
→ PostgreSQL
→ React
→ Dashboard
```

Objetivo: obter uma demonstração ponta a ponta utilizando uma lixeira física.

### Fase 2 — Sensores adicionais

Após o MVP:

* célula de carga + HX711;
* DS18B20;
* OLED;
* RFID;
* PIR;
* servo;
* demais recursos físicos.

Cada componente deverá ser **testado individualmente antes da integração**.

### Fase 3 — Recursos operacionais

Possíveis evoluções:

* registro de coleta;
* identificação por RFID;
* monitoramento de peso;
* temperatura;
* histórico operacional;
* alertas mais avançados;
* taxa de enchimento.

### Fase 4 — Análise de dados

Depois de existir histórico real suficiente:

* análise do comportamento de enchimento;
* estimativa de tempo até lotação;
* recomendação de coleta;
* comparação entre coleta fixa e coleta orientada por dados;
* densidade aparente utilizando peso e volume;
* análise de eficiência operacional.

### Fase 5 — Evoluções futuras

Possibilidades de longo prazo:

* mapas;
* otimização de rotas;
* previsão de lotação;
* Machine Learning, caso exista volume de dados e benefício justificável.

> O RenVia não utilizará Machine Learning apenas por complexidade técnica. Primeiro serão coletados dados reais e avaliado se a técnica realmente agrega valor ao projeto.

---

## 🧭 ODS 9

O RenVia está relacionado à **ODS 9 — Indústria, Inovação e Infraestrutura**.

O projeto explora a aplicação de:

* Internet das Coisas;
* sensores;
* conectividade;
* sistemas de informação;
* armazenamento de dados;
* monitoramento;
* análise de dados.

A proposta é demonstrar como uma infraestrutura tradicional pode se tornar **conectada e orientada por dados**, apoiando decisões operacionais com informações obtidas do ambiente físico.

---

## 📚 Documentação

A documentação técnica será ampliada durante o desenvolvimento.

Arquivos previstos:

```text
README.md
PINOUT.md

docs/
├── arquitetura/
├── banco-de-dados/
├── api/
├── hardware/
├── firmware/
├── testes/
└── apresentacao/
```

Novas seções e documentos serão adicionados conforme as funcionalidades forem implementadas e validadas.

---

## ⚠️ Observação

O RenVia encontra-se em desenvolvimento acadêmico.

A arquitetura, endpoints, estrutura de diretórios, regras de negócio e funcionalidades apresentadas neste README representam o **estado atual do projeto** e poderão ser refinados conforme os testes, implementação e orientação dos professores.

A prioridade do desenvolvimento é:

```text
FUNCIONAMENTO REAL > COMPLEXIDADE DESNECESSÁRIA

DADOS REAIS > DADOS INVENTADOS

ARQUITETURA ORGANIZADA > CÓDIGO IMPROVISADO

ESCOPO EXECUTÁVEL > EXCESSO DE FUNCIONALIDADES
```

---

## 👥 Equipe

Projeto desenvolvido por estudantes do **4º semestre de Sistemas de Informação da FHO**.

> Os integrantes, responsabilidades e demais informações da equipe poderão ser adicionados posteriormente.

---

## 📄 Licença

> A licença do projeto ainda será definida.
