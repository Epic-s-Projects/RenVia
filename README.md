<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/src/assets/marca/logo_fundo_escuro.svg">
  <img src="frontend/src/assets/marca/logo_fundo_claro.svg" alt="Logo do RenVia" width="180">
</picture>

# RenVia

**Lixeiras que avisam quando precisam de coleta.**

Plataforma IoT para telemetria e gestão inteligente de pontos de descarte de resíduos.<br>
Projeto acadêmico de **Sistemas de Informação da FHO** · **ODS 9 — Indústria, Inovação e Infraestrutura**

<br>

![Laravel](https://img.shields.io/badge/Laravel-13-A529ED?style=flat-square&logo=laravel&logoColor=white&labelColor=0D402C)
![PHP](https://img.shields.io/badge/PHP-8.3+-A529ED?style=flat-square&logo=php&logoColor=white&labelColor=0D402C)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-A529ED?style=flat-square&logo=postgresql&logoColor=white&labelColor=0D402C)
![React](https://img.shields.io/badge/React-19-A529ED?style=flat-square&logo=react&logoColor=white&labelColor=0D402C)
![TypeScript](https://img.shields.io/badge/TypeScript-A529ED?style=flat-square&logo=typescript&logoColor=white&labelColor=0D402C)
![Vite](https://img.shields.io/badge/Vite-8-A529ED?style=flat-square&logo=vite&logoColor=white&labelColor=0D402C)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-A529ED?style=flat-square&logo=tailwindcss&logoColor=white&labelColor=0D402C)
![ESP32](https://img.shields.io/badge/ESP32-HC--SR04-A529ED?style=flat-square&logo=espressif&logoColor=white&labelColor=0D402C)

[Sobre](#sobre-o-renvia) · [Funcionalidades](#funcionalidades) · [Arquitetura](#arquitetura) · [Tecnologias](#tecnologias) · [Como executar](#como-executar) · [Estado atual](#estado-atual-do-projeto) · [Documentação](#documentação)

</div>

---

## Sobre o RenVia

Em muitos lugares a coleta de lixo segue horários fixos, sem saber o quanto cada lixeira está cheia. O RenVia propõe medir a ocupação de cada ponto de descarte e mostrar essa informação em um painel web, para que a coleta aconteça **onde e quando é preciso**.

No desenho do projeto, um sensor ultrassônico **HC-SR04**, fixado na tampa e apontado para baixo, mede a distância até o conteúdo, e um **ESP32** envia a medição por Wi-Fi à API. O backend calcula a porcentagem de ocupação, guarda o histórico, abre alertas de *atenção* e *crítico* e informa se cada dispositivo está online. O dashboard junta tudo: situação, gráficos, mapa e prioridades de coleta.

O projeto explora **IoT, sensores e sistemas de informação** para tornar uma infraestrutura comum **conectada e orientada por dados**, tema da **ODS 9**.

---

## Funcionalidades

| | Grupo | O que o sistema oferece |
|---|---|---|
| 📈 | **Monitoramento** | Ocupação por lixeira, histórico de leituras com gráfico por período e conectividade dos dispositivos (online, offline, nunca comunicou) |
| 🚨 | **Alertas** | Atenção e crítico, com limiares e histerese configuráveis por lixeira; reconhecimento de alertas |
| 🚛 | **Coletas** | Registro de coletas e ocupação operacional após a coleta |
| 🗺️ | **Mapa e prioridades** | Lixeiras no mapa, lista de prioridades por ocupação e ligação em linha reta até o ponto escolhido (não é rota por ruas) |
| 🗑️ | **Visualização da lixeira** | Esquema em SVG que representa a ocupação, a zona morta e a distância medida pelo sensor |
| 🧪 | **Simulador manual** | O administrador escolhe uma lixeira simulada e uma porcentagem; a leitura passa pelas mesmas regras do dispositivo real |
| 🏢 | **Administração** | Organizações, usuários (admin e operador), lixeiras, dispositivos e instalações, com isolamento entre organizações |
| 🔐 | **Acesso** | Login por sessão, primeiro acesso com senha temporária, permissões por papel e tema claro/escuro |

Dados **reais** e **simulados** são sempre identificados na interface (selos REAL e SIMULADO).

---

## Arquitetura

```mermaid
flowchart LR
    subgraph HW["Hardware — em integração"]
        S["HC-SR04"] --> E["ESP32"]
    end
    subgraph SW["Plataforma — funcional"]
        UI["React · Dashboard<br/>(inclui o simulador manual)"] -- "sessão + JSON" --> API["Laravel API"]
        API --> DB[("PostgreSQL")]
    end
    E -. "Wi-Fi · HTTP/JSON (previsto)" .-> API
```

- **Linha tracejada:** o caminho físico ESP32 → Laravel ainda não está integrado (veja o [estado atual](#estado-atual-do-projeto)).
- **Simulador manual:** é um recurso do dashboard. Ele envia a leitura ao backend Laravel, que a processa pelo mesmo serviço de telemetria do dispositivo, com as mesmas regras de ocupação e alertas.
- **Regras no Laravel:** cálculo de ocupação, alertas, permissões e isolamento ficam no backend; o React só apresenta.

---

## Tecnologias

| Camada | Tecnologias |
|---|---|
| **Hardware e firmware** | ESP32 (placa `esp32dev`), sensor HC-SR04, display OLED, C++ com Arduino/PlatformIO |
| **Backend** | PHP, Laravel 13, Laravel Sanctum (sessão por cookie para usuários; token próprio para dispositivos), PHPUnit |
| **Banco de dados** | PostgreSQL 18, scripts SQL como fonte de verdade, migrations e Views |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui, TanStack Query, React Router, Recharts, Leaflet, Vitest |

---

## Como executar

**Pré-requisitos:** PostgreSQL 18, PHP 8.3 ou superior (extensões `pgsql` e `pdo_pgsql`), Composer e Node.js 24.

**1. Banco de dados.** Crie o banco de desenvolvimento, se ele ainda não existir. Para usar uma cópia pronta, veja [`docs/restauracao-banco.md`](docs/restauracao-banco.md).

```bash
createdb -U postgres renvia
```

**2. Backend.** Em `backend/`:

```bash
composer install
cp .env.example .env          # no Windows (cmd): copy .env.example .env
php artisan key:generate
```

Edite o `.env`: informe `DB_PASSWORD` e escolha as senhas `SEED_SUPERADMIN_PASSWORD`, `SEED_ADMIN_PASSWORD` e `SEED_OPERADOR_PASSWORD`. Mantenha `APP_URL`, `FRONTEND_URL` e `SANCTUM_STATEFUL_DOMAINS` com `localhost`. Depois:

```bash
php artisan migrate           # cria as tabelas (use sempre "migrate", nunca "migrate:fresh" no banco renvia)
php artisan db:seed           # só em banco novo de desenvolvimento: organização, usuários, a lixeira REN-001 e o dispositivo ESP32-001
php artisan serve             # API em http://127.0.0.1:8000 (com o ESP32 use --host=0.0.0.0, passo 5)
```

**3. Frontend.** Em outro terminal, em `frontend/`:

```bash
npm install
npm run dev                   # dashboard em http://localhost:5173
```

**4. Entrar.** Abra **http://localhost:5173** (sempre `localhost`, não `127.0.0.1`: o cookie de sessão depende disso). Use `admin@renvia.invalid`, `operador@renvia.invalid` ou `superadmin@renvia.invalid` com as senhas que você definiu no `.env`.

**5. Demonstrar com o ESP32 em outra rede** (hotspot, rede da faculdade). Faça e teste **antes** da apresentação; detalhes em [`firmware/README.md`](firmware/README.md).

1. **Rede.** Computador e ESP32 na **mesma** rede Wi-Fi de **2,4 GHz**, WPA2 com senha (o ESP32 não conecta em 5 GHz nem em rede com página de login ou usuário/senha corporativos). Um hotspot de celular resolve.
2. **IP da API.** Com o computador já nessa rede, rode `ipconfig` e anote o **Endereço IPv4** do adaptador Wi-Fi. Ele muda de rede para rede.
3. **Firmware.** Em `firmware/src/secrets.h` (fora do Git), ajuste `WIFI_SSID`, `WIFI_SENHA` e `API_URL_BASE = "http://<IPv4>:8000"`, sem barra no final. Grave com upload normal (`pio run -t upload`). **Nunca** apague a flash: a NVS guarda o `boot_count`.
4. **Firewall do Windows.** A API precisa aceitar conexões na porta 8000. Marque a rede como **Privada** (Configurações › Rede › propriedades da rede) e libere o `php.exe` quando o Windows perguntar. Se a rede ficar como **Pública**, a regra só de rede privada não vale e o ESP32 recebe tempo esgotado.
5. **Ordem de inicialização.** (1) PostgreSQL; (2) API escutando na rede: `php artisan serve --host=0.0.0.0 --port=8000`, em `backend/`; (3) `npm run dev` e o dashboard em `http://localhost:5173`; (4) **por último**, ligar o ESP32 (no carregador **ou** na USB do computador, nunca os dois). Se o ESP32 foi ligado antes da API, ele espera cada vez mais entre as tentativas (até 15 min): aperte **EN/reset** depois que a API estiver no ar.
6. **Conferir a comunicação.**
   - Do celular na mesma rede, `http://<IPv4>:8000/api/v1/health` responde `{"status":"ok"}` (prova rede e firewall).
   - No monitor serial (`pio device monitor`): `[WIFI] conectado`, depois `[ENVIO] 1 leituras (... bytes) -> HTTP 200`. O comando `h` testa a API sem enviar dados.
   - No dashboard, a REN-001 fica **Online**, com selo **REAL** e leitura recente; a OLED mostra `Envio: OK` e a ocupação devolvida pelo Laravel.

> A API grava no banco do `backend/.env` (o `renvia`). Com ela no ar, cada leitura do ESP32 e cada cartão RFID cadastrado viram dados reais.

<details>
<summary><b>Testes e verificações</b></summary>

<br>

- Backend: crie o banco `renvia_test` e rode `php artisan test` em `backend/`. O `phpunit.xml` força o `renvia_test`, então o banco `renvia` não é tocado.
- Frontend: `npm test` (Vitest, sem rede e sem banco), `npm run lint` e `npm run build`, em `frontend/`.
- Mais detalhes do frontend (proxy, sessão, temas): [`frontend/README.md`](frontend/README.md).

</details>

---

## Estrutura do repositório

```text
RenVia/
├── backend/     API Laravel (rotas, serviços, modelos, testes)
├── frontend/    Dashboard React + TypeScript (Vite)
├── firmware/    Código do ESP32 (PlatformIO)
├── database/    Scripts SQL oficiais do banco, incluindo as Views
├── docs/        Arquiteturas, contratos da API e guia de restauração do banco
└── CLAUDE.md    Contexto e decisões do projeto
```

---

## Estado atual do projeto

| Situação | O que existe |
|---|---|
| ✅ **Implementado** | API Laravel, banco PostgreSQL, dashboard React, alertas, coletas, mapa e prioridades, simulador manual, administração de organizações, usuários, lixeiras e dispositivos, permissões e isolamento por organização |
| 🔌 **Em integração** | Comunicação real do ESP32 com a API. O firmware atual conecta ao Wi-Fi, lê o HC-SR04 e mostra a medição no display OLED, mas **ainda não envia HTTP/JSON** ao Laravel. O formato do envio já está definido no contrato de telemetria. |
| 🔭 **Evoluções futuras** | Sensores adicionais (peso, temperatura), previsão de enchimento, análise de dados e otimização de coletas. Nada disso existe ainda. |

> **Atenção:** a REN-001 está cadastrada com um dispositivo do tipo *real* (ESP32-001), mas isso **não comprova** que ela já envie medições físicas ao Laravel. A maior parte dos dados exibidos no dashboard vem de dispositivos **simulados**, identificados como tal.

---

## Documentação

| Guia | Conteúdo |
|---|---|
| [Arquitetura do backend](docs/arquitetura-backend.md) | Como o Laravel implementa cada funcionalidade |
| [Arquitetura do frontend](docs/arquitetura-frontend.md) | Telas, componentes e o SVG dinâmico da lixeira |
| [Arquitetura do banco de dados](docs/arquitetura-banco-de-dados.md) | Tabelas, constraints, índices e Views |

<details>
<summary><b>Contratos da API</b></summary>

<br>

- [Telemetria](docs/api/contrato-telemetria.md): o que o ESP32 deve enviar
- [Consultas](docs/api/contrato-consultas.md): lixeiras, histórico e alertas
- [Administração](docs/api/contrato-administracao.md): cadastros, coletas e organizações
- [Usuários](docs/api/contrato-usuarios.md): login, sessão e senhas
- [Simulação](docs/api/contrato-simulacao.md): simulador manual

</details>

---

## Equipe e contexto acadêmico

O RenVia é desenvolvido por estudantes do **4º semestre de Sistemas de Informação da FHO**. A licença do projeto ainda não foi definida.

<div align="center">

<br>

<img src="frontend/src/assets/marca/ods9.svg" alt="ODS 9 — Indústria, Inovação e Infraestrutura" width="72">

<sub>Projeto acadêmico · Sistemas de Informação · FHO</sub>

</div>
