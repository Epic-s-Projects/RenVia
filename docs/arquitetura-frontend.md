# RenVia — Arquitetura do frontend

Guia para quem vai estudar, manter ou **defender** o frontend (`RenVia/frontend/`) e não acompanhou a construção. Pressupõe que você já ouviu falar de HTML e JavaScript, mas não conhece React.

**Como ler:** a seção 13 (fluxos passo a passo) é a mais importante: se você ler só uma, leia essa. A seção 12 explica os conceitos de React com exemplos que existem de verdade no código. A seção 19 traz perguntas que um professor pode fazer, com respostas ancoradas em arquivos.

**Este documento não repete o que já está escrito em outro lugar.** Ele remete a:

- `docs/api/contrato-usuarios.md`, `contrato-consultas.md`, `contrato-administracao.md`, `contrato-simulacao.md`: o formato exato de cada endpoint que o frontend chama.
- `CLAUDE.md`: as decisões do projeto (principalmente a seção 16, que registra o frontend etapa por etapa).
- `frontend/README.md`: como rodar o projeto, resumo da estrutura e das decisões de tema, mapa e ligação.
- `docs/arquitetura-backend.md`: o outro lado da conversa (Laravel).

**Rótulos usados no texto.** Para você saber o quanto pode afirmar diante de uma banca, cada afirmação importante vem marcada:

| Rótulo | Significa |
|---|---|
| **Implementado** | Comportamento visto no código. Há um arquivo para apontar. |
| **Decisão documentada** | Está registrada em `CLAUDE.md`, nos contratos ou no README (o texto diz onde). |
| **Justificativa inferida** | Explicação técnica de por que o uso atual faz sentido. Não é registro de uma reunião: não diga "a equipe decidiu" sobre isto. |
| **Futuro** | Não existe ainda. |
| **Limitação conhecida** | Existe, está registrada e não foi resolvida. |

**Estado do documento.** Descreve o código do repositório em 19/11/2026 (branch `main`, depois da Etapa 31: prioridades por ocupação e ligação indicativa no mapa). Quando `CLAUDE.md` e o código divergem, vale o código, e a divergência está na seção 20.

**Números conferidos nesta documentação** (por `git ls-files`, sem rodar o Vitest):

| O que | Valor |
|---|---|
| Arquivos versionados em `frontend/` | 221 |
| Arquivos versionados em `frontend/src/` | 209 |
| Arquivos `.ts`/`.tsx` que não são teste, em `src/` | 144 (inclui 4 de apoio a testes em `src/test/`) |
| Arquivos de teste (`*.test.ts` / `*.test.tsx`) | 59 |
| Demais arquivos em `src/` | 6 (`index.css`, `mapa.css` e 4 SVGs da marca) |
| Casos de teste (Vitest) | **1311**, valor registrado em `CLAUDE.md` §16 (Etapa 31); esta documentação não rodou os testes |

**Estado do hardware e do firmware (leia antes dos fluxos).**

| Situação | O que existe hoje |
|---|---|
| **Implementado** | A API de telemetria, os alertas, o dashboard e o simulador manual do dashboard. O simulador externo em Python foi removido (Etapa 32). |
| **Firmware real** | `firmware/src/main.cpp` (156 linhas): conecta ao Wi-Fi, mede a distância com o HC-SR04 a cada segundo e mostra o valor no display OLED. **Ainda não envia nada à API:** não monta JSON, não usa HTTP, não guarda `boot_count` na NVS e não mantém fila de reenvio. |
| **Simulado** | Tudo o que hoje chega à API vem dos simuladores. Leituras simuladas são sintéticas, não medições físicas. |
| **Futuro** | A integração ESP32 → HTTP/JSON descrita no contrato de telemetria (comportamento esperado do firmware: NVS, fila, reenvio) é **especificação**, ainda sem implementação em firmware. |
| **Limitação conhecida** | A fórmula de ocupação, o `FATOR_OFFLINE` e a estratégia de relógio do ESP32 (`CLAUDE.md` §11.3) só poderão ser validados quando o hardware real enviar dados. |

Onde este documento diz "o ESP32 envia", leia como o **contrato** que o firmware deverá cumprir, exercitado hoje pelos simuladores.

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Estrutura de pastas](#2-estrutura-de-pastas)
3. [Ferramentas e configuração](#3-ferramentas-e-configuração)
4. [Inicialização do aplicativo](#4-inicialização-do-aplicativo)
5. [Rotas, guardas e navegação](#5-rotas-guardas-e-navegação)
6. [Autenticação e sessão](#6-autenticação-e-sessão)
7. [Camada de API](#7-camada-de-api)
8. [Dados do servidor com TanStack Query](#8-dados-do-servidor-com-tanstack-query)
9. [Componentes compartilhados](#9-componentes-compartilhados)
10. [Estilos, tokens de design e temas](#10-estilos-tokens-de-design-e-temas)
11. [Funcionalidades, uma por uma](#11-funcionalidades-uma-por-uma)
12. [Conceitos de React com exemplos do RenVia](#12-conceitos-de-react-com-exemplos-do-renvia)
13. [Fluxos passo a passo](#13-fluxos-passo-a-passo)
    - [13.1 Login](#131-login)
    - [13.2 Listagem de lixeiras (dashboard)](#132-listagem-de-lixeiras-dashboard)
    - [13.3 Detalhe da lixeira e gráfico de histórico](#133-detalhe-da-lixeira-e-gráfico-de-histórico)
    - [13.4 Cadastro de lixeira](#134-cadastro-de-lixeira)
    - [13.5 Instalação de dispositivo](#135-instalação-de-dispositivo)
    - [13.6 Simulador manual](#136-simulador-manual)
    - [13.7 Mapa, prioridades e ligação indicativa](#137-mapa-prioridades-e-ligação-indicativa)
14. [Decisões arquiteturais](#14-decisões-arquiteturais)
15. [Estratégia de testes](#15-estratégia-de-testes)
16. [Guia dos principais arquivos](#16-guia-dos-principais-arquivos)
17. [Glossário](#17-glossário)
18. [Como estudar cada parte do código](#18-como-estudar-cada-parte-do-código)
19. [Perguntas que o professor pode fazer](#19-perguntas-que-o-professor-pode-fazer)
20. [Observações encontradas durante a documentação](#20-observações-encontradas-durante-a-documentação)

---

## 1. Visão geral

### O que o frontend é

O frontend do RenVia é uma **SPA** (*single-page application*, aplicação de uma página só): o navegador baixa uma única página HTML (`frontend/index.html`) e um conjunto de arquivos JavaScript; depois disso, trocar de "tela" não pede uma página nova ao servidor, apenas muda o que o JavaScript desenha. Os **dados** vêm do Laravel por requisições HTTP que devolvem JSON.

Posição na arquitetura do projeto (`CLAUDE.md` §2):

```
Sensor HC-SR04 → ESP32 → Wi-Fi → HTTP/JSON → Laravel (REST) → PostgreSQL → [ React → Dashboard ]
                                                                              ^^^^^^^^^^^^^^^^^
                                                                              esta documentação
```

O frontend **não calcula ocupação, não decide alertas e não decide permissões**: ele mostra o que o Laravel calculou e pede ao Laravel que execute as ações. Esta frase é a chave de quase toda defesa do frontend (veja as seções 14 e 19). **Decisão documentada** (`CLAUDE.md` §11.4 e §16, "O Laravel calcula a ocupação; o desenho só a representa").

### O que um usuário consegue fazer (por papel)

| Papel | Telas | Fonte |
|---|---|---|
| `superadmin` | Organizações (cadastro institucional e administrador inicial); troca da própria senha | `components/layout/navegacao.ts`, `features/auth/permissoes.ts` |
| `admin` | Lixeiras (lista, detalhe, criar/editar), Alertas, Mapa, Dispositivos, Usuários, Simulador | idem |
| `operador` | Lixeiras (só leitura), Alertas (reconhecer), Mapa, Dispositivos (só leitura), coletas manuais | idem |
| sem sessão | Login | `app/rotas.tsx` |
| conta com senha temporária | só a tela "Crie sua senha pessoal" | `features/auth/guardas.tsx` |

O que cada papel **pode** fazer de verdade é decidido pelo Laravel (§8 do `CLAUDE.md`). O frontend só decide o que **oferecer** (botões e itens de menu), e isso é explicitamente "esconder, não autorizar" (`features/auth/permissoes.ts`, comentário do arquivo).

### Princípios que aparecem em todo o código

1. **O servidor é a fonte da verdade.** Depois de qualquer ação que muda dados, o frontend **invalida** o cache e **busca de novo** (`api/mutacoes.ts`); ele não edita a tela "por conta própria" para parecer que deu certo.
2. **Estado, conectividade e origem são dimensões independentes.** Uma lixeira pode estar "Crítica" e "Offline" ao mesmo tempo; pode ser "Real" ou "Simulada". Cada dimensão tem a sua linguagem visual (`components/dominio/indicadores.tsx`). **Decisão documentada** (`CLAUDE.md` §16).
3. **Nunca inventar dado.** Sem leitura aparece "Sem leitura", não "0 %"; lacunas do gráfico quebram a linha, não são preenchidas; coordenadas ausentes não viram (0, 0).
4. **Erros decididos por status HTTP + `erro.codigo`, nunca pelo texto da mensagem** (`api/cliente.ts`, `api/erros.ts`).
5. **Português no domínio, inglês nas pastas técnicas** (`components`, `lib`), porque o shadcn/ui espera essas pastas (`frontend/README.md`, "Convenção").

> **Como estudar esta parte.** Leia `frontend/README.md` (5 minutos) e depois `src/main.tsx` (24 linhas). Observe, abrindo o app, que a barra lateral muda conforme o papel com que você entra. Para explicar ao professor: "o frontend é uma SPA em React que só apresenta e envia; as regras ficam no Laravel".

---

## 2. Estrutura de pastas

Árvore real de `frontend/` (conferida com `git ls-files`; `node_modules/` e `dist/` não são versionados):

```
frontend/
├── index.html                 página única; já aplica o tema antes do React
├── package.json               dependências e scripts (dev, build, lint, test, preview)
├── vite.config.ts             Vite: plugins, alias "@", proxy /api e /sanctum, Vitest
├── tsconfig.json              raiz do TypeScript (referências)
├── tsconfig.app.json          TypeScript do código em src/
├── tsconfig.node.json         TypeScript só do vite.config.ts
├── .oxlintrc.json             regras do oxlint (linter)
├── components.json            configuração do CLI do shadcn/ui
├── README.md                  guia de execução e decisões de tema/mapa
├── public/favicon.svg         ícone da aba
└── src/
    ├── main.tsx               ponto de entrada: monta o React com os providers
    ├── index.css              Tailwind, tokens de design e temas Claro/Escuro
    ├── app/                   rotas (rotas.tsx) e tratamento global de erro (query-client.ts)
    ├── api/                   cliente HTTP, tipos dos contratos, erros, paginação, mutações
    ├── lib/                   utilidades puras ou quase: tema, tempo, texto, título, animação, telefone
    ├── components/
    │   ├── ui/                componentes do shadcn/ui (10), copiados para o projeto
    │   ├── layout/            AppShell (sidebar + cabeçalho), navegação por papel, error boundary
    │   ├── dominio/           indicadores do RenVia: selos, barra de ocupação, estados de lista
    │   ├── formulario/        Campo, SelectNativo, ConfirmarDialogo, Recolhivel, InputTelefone...
    │   ├── credencial/        modais de segredo de uso único (token, senha temporária)
    │   ├── marca/             logotipo e selos (SVG)
    │   └── tema/              seletor Claro/Escuro
    ├── features/              uma pasta por assunto do negócio
    │   ├── auth/              login, sessão, guardas, primeiro acesso, troca de senha
    │   ├── lixeiras/          listagem, detalhe, histórico (gráfico), cadastro (admin/)
    │   ├── alertas/           central de alertas e reconhecimento
    │   ├── coletas/           coletas manuais (formulário e histórico)
    │   ├── dispositivos/      lista, cadastro, token
    │   ├── instalacoes/       instalar e encerrar
    │   ├── usuarios/          administração de usuários
    │   ├── organizacoes/      administração institucional (só superadmin)
    │   ├── mapa/              mapa Leaflet, prioridades, ligação indicativa, seletor de localização
    │   └── simulacao/         simulador manual (só admin)
    ├── assets/marca/          4 SVGs (logos, assinatura, selo da ODS 9)
    └── test/                  apoio aos testes (setup, rede simulada, fábricas) e 2 testes de arquitetura
```

### Distribuição dos 144 arquivos de código (não teste)

| Pasta | Arquivos | Observação |
|---|---|---|
| `src/features/` | 95 | onde mora o produto |
| `src/components/` | 29 | reutilizáveis entre features |
| `src/api/` | 6 | `cliente`, `erros`, `mutacoes`, `paginacao`, `emissaoDeSegredo`, `tipos` |
| `src/lib/` | 7 | `tema`, `tempo`, `texto`, `titulo`, `animacao`, `telefone`, `utils` |
| `src/app/` | 2 | `rotas.tsx`, `query-client.ts` |
| `src/test/` | 4 | `setup.ts`, `ambiente.tsx`, `fabricas.ts`, `contraste.ts` |
| `src/main.tsx` | 1 | entrada |

### O padrão dentro de cada feature

A maioria das features repete o mesmo desenho (**Implementado**; veja `features/alertas/`, `features/dispositivos/`, `features/usuarios/`):

| Arquivo típico | Papel |
|---|---|
| `NomePage.tsx` | A **página**: junta as consultas, o estado de tela (filtros, diálogos abertos) e os componentes |
| `consulta.ts` | **Hooks de dados**: `useQuery` para ler e `useAcaoAdm`/`useMutation` para escrever, com a `queryKey` e as chaves invalidadas |
| `apresentacao.ts` / `regras.ts` | **Funções puras**: rótulos, ordenação, filtros, regras "o que oferecer" (testáveis sem tela) |
| `validacao.ts` | **Validação de cortesia** do formulário (o servidor continua sendo a garantia) |
| `Formulario*.tsx` | O formulário em diálogo |
| `componentes/` | Peças usadas só por essa feature |

**Justificativa inferida:** separar "o que a tela mostra" (`Page`), "de onde vêm os dados" (`consulta.ts`) e "regras sem tela" (`apresentacao.ts`) permite testar as regras com testes pequenos e rápidos (sem renderizar nada) e trocar a forma de buscar dados sem mexer nos componentes.

> **Como estudar esta parte.** Abra `features/alertas/` e veja os quatro arquivos principais (`AlertasPage.tsx`, `consulta.ts`, `apresentacao.ts`, `mensagens.ts`) como exemplo mínimo do padrão. Depois abra `features/lixeiras/`, que é a mesma ideia em escala maior (com subpastas `admin/`, `detalhe/`, `historico/`, `componentes/`).

---

## 3. Ferramentas e configuração

### 3.1 Dependências (confirmadas em `package.json`)

Todas as bibliotecas abaixo constam em `frontend/package.json` **e** são importadas no código (conferido por busca). Versões são as faixas declaradas (`^`), não as instaladas.

| Biblioteca | Para que serve no RenVia | Onde aparece |
|---|---|---|
| `react`, `react-dom` (^19.3.1) | Biblioteca de interface: componentes, estado, renderização | todo `src/` |
| `react-router` (^8.5.1) | Rotas do lado do navegador (`createBrowserRouter`, `Outlet`, `NavLink`, `useSearchParams`) | `app/rotas.tsx`, páginas |
| `@tanstack/react-query` (^5.107.1) | Busca e cache de dados do servidor (`useQuery`, `useMutation`, `invalidateQueries`) | `api/`, `features/*/consulta.ts` |
| `tailwindcss` + `@tailwindcss/vite` (^4.3.5) | Estilização por classes utilitárias (`bg-cromo`, `text-forte`...) | `index.css`, todo JSX |
| `radix-ui` (^1.8.1) | Primitivos acessíveis (diálogo, menu, tooltip, popover) usados pelo shadcn/ui | `components/ui/*` |
| `class-variance-authority` | Variantes de componente (`variant="cta"` do botão) | `components/ui/button.tsx` |
| `cn` (^0.5.2) | Junta classes CSS e resolve conflitos do Tailwind (`cn(...)`) | `lib/utils.ts` |
| `lucide-react` | Ícones SVG | todo JSX |
| `sonner` | Avisos temporários ("toasts") | `components/ui/sonner.tsx`, `toast.*` |
| `leaflet` (^1.9.4) + `react-leaflet` (^5) | Mapa | `features/mapa/*` |
| `recharts` (^3.10.1) | Gráfico de linha/área da ocupação | `features/lixeiras/historico/GraficoOcupacao.tsx` |
| `tw-animate-css` | Animações utilitárias do Tailwind | `index.css` |
| `@fontsource-variable/inter` e `.../bricolage-grotesque` | Fontes hospedadas junto com o app (sem pedir ao Google) | `index.css` |

Dependências de desenvolvimento: `typescript` (~7.0.2), `vite` (^8.3.6), `@vitejs/plugin-react`, `vitest` (^5.1.0), `jsdom`, `@testing-library/react`, `oxlint`, `shadcn` (CLI), e tipos (`@types/*`).

**Não usados (confirmado por busca nos imports):** axios, Redux/Zustand, react-hook-form, zod, clsx, date-fns/dayjs, `@testing-library/user-event`. O RenVia usa `fetch` nativo, estado local do React, validação escrita à mão e `Intl.DateTimeFormat`; os testes usam `fireEvent` (24 arquivos de teste). Não cite nenhuma dessas bibliotecas como parte do projeto.

### 3.2 Scripts (`package.json`)

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe o Vite em `http://localhost:5173` |
| `npm run build` | `tsc -b && vite build`: confere os tipos e gera `dist/` |
| `npm run lint` | `oxlint` |
| `npm test` | `vitest run` (sem rede e sem banco) |
| `npm run preview` | Serve o `dist/` gerado |

### 3.3 Vite (`vite.config.ts`)

O Vite é a ferramenta que serve o app em desenvolvimento (recarrega a página quando você salva) e o empacota para produção. Pontos do arquivo (**Implementado**):

- **Plugins:** `@vitejs/plugin-react` (JSX) e `@tailwindcss/vite`.
- **Alias `@`:** `@/api/cliente` significa `src/api/cliente`. Evita importações do tipo `../../../api/cliente`. O mesmo alias está em `tsconfig.app.json` (`paths`) e em `components.json` (`aliases`).
- **Servidor de desenvolvimento:** `host: 'localhost'`, `port: 5173`, **`strictPort: true`**.
- **Proxy:** `/api` e `/sanctum` são repassados para `http://127.0.0.1:8000` (ou para `RENVIA_API_URL`, se definida no ambiente).
- **Vitest:** ambiente `jsdom`, arquivo de preparação `src/test/setup.ts`, `include: ['src/**/*.test.{ts,tsx}']`, `css: false`.

**Por que o proxy** (**Decisão documentada**: comentário de `vite.config.ts`, `frontend/README.md` e `CLAUDE.md` §9.1 e §16):

1. O navegador só conversa com `localhost:5173`. Para ele, página e API têm a **mesma origem**: não há CORS e o cookie de sessão é gravado e enviado sem problemas.
2. Isso evita a "armadilha localhost × 127.0.0.1": para o cookie `SameSite=Lax`, `localhost` e `127.0.0.1` são sites diferentes. Se a página estivesse em `localhost:5173` chamando a API em `127.0.0.1:8000`, o cookie `XSRF-TOKEN` não seria gravado e o login falharia (419 ou 401) parecendo bug de código.
3. O alvo do proxy é `127.0.0.1` e não `localhost` porque o Node resolve `localhost` para `::1` primeiro, e o `php artisan serve` não escuta aí. Esse salto é servidor para servidor; o cookie não passa por ele.
4. O cabeçalho `Origin` do navegador chega intacto ao Laravel, e o Sanctum o compara com `SANCTUM_STATEFUL_DOMAINS`.

**Por que `strictPort`** (**Decisão documentada**): se a 5173 estiver ocupada, o Vite **falha** em vez de subir na 5174. Na 5174 a origem ficaria fora de `SANCTUM_STATEFUL_DOMAINS` e o login responderia 403, o que pareceria um bug de código. A `LoginPage` ainda avisa quando detecta `127.0.0.1` na barra de endereços (`hostErrado`).

*Alternativa comum:* chamar a API direto de `http://127.0.0.1:8000` e habilitar CORS com credenciais no backend. *Trade-off:* exige configurar CORS corretamente e conviver com a armadilha de hosts; o proxy elimina as duas coisas em desenvolvimento, mas só existe em desenvolvimento (**Limitação conhecida:** em produção, alguém precisa fazer o mesmo papel, por exemplo um servidor web que sirva a SPA e a API sob a mesma origem; isso não está implementado nem decidido no repositório).

### 3.4 TypeScript (`tsconfig*.json`)

TypeScript é JavaScript com **tipos**: o compilador recusa, antes de rodar, um código que usa um campo que não existe ou ignora um valor que pode ser `null`. Configuração relevante (`tsconfig.app.json`): `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `moduleResolution: bundler`, `jsx: react-jsx`. Os tipos das respostas da API estão em `src/api/tipos.ts` (seção 7). O build (`npm run build`) roda `tsc -b` **antes** do Vite: um erro de tipo impede o build.

### 3.5 Lint (`.oxlintrc.json`)

O linter é o **oxlint**, não o ESLint. Plugins `react`, `typescript` e `oxc`; duas regras explícitas: `react/rules-of-hooks` como erro e `react/only-export-components` como aviso. **Limitação conhecida:** o `README` e alguns comentários falam em "lint" de forma genérica, mas só essas regras estão configuradas, e a regra de dependências de hooks (`exhaustive-deps`) **não** está ligada (veja a seção 20, sobre três comentários `eslint-disable-next-line`).

### 3.6 shadcn/ui (`components.json`)

shadcn/ui **não é uma biblioteca instalada**: é um catálogo de componentes cujo código é **copiado para o seu projeto** (`src/components/ui/`) e passa a ser seu, editável. O `components.json` guarda o estilo (`radix-nova`), o arquivo de CSS (`src/index.css`) e os aliases. Os 10 componentes copiados: `button`, `dialog`, `dropdown-menu`, `input`, `label`, `popover`, `sheet`, `skeleton`, `sonner`, `tooltip`. Para adicionar outro: `npx shadcn@4.23.0 add <nome>` (`frontend/README.md`).

O RenVia **alterou** esses componentes (por exemplo, a variante `cta` do botão e a remoção de classes `dark:` que seguiam o sistema operacional; `CLAUDE.md` §16, Etapa 26).

> **Como estudar esta parte.** Abra `vite.config.ts` (tem um comentário didático no topo) e `package.json`. Rode `npm run dev` e abra o app em `localhost:5173`; depois, por curiosidade, abra em `127.0.0.1:5173` e leia o aviso do login. Para explicar ao professor: "o proxy faz a SPA e a API parecerem o mesmo site, por isso o cookie de sessão funciona sem CORS".

---

## 4. Inicialização do aplicativo

### 4.1 `index.html`

Contém `<div id="root"></div>` (onde o React desenha tudo), o `<script type="module" src="/src/main.tsx">` e, **antes** dele, um pequeno `<script>` síncrono que aplica o tema escuro se `localStorage['renvia:tema'] === 'escuro'` (adiciona a classe `dark` ao `<html>` e troca a cor da barra do navegador). Isso evita o "pisca" do claro para quem escolheu o escuro. É a mesma regra de `src/lib/tema.ts` escrita à mão, porque um script clássico não importa módulos; o teste `src/lib/tema.inicial.test.ts` **executa** esse script e confere que concorda com o módulo (**Decisão documentada**, `frontend/README.md`, "Sem piscar o claro").

### 4.2 `src/main.tsx`

```tsx
sincronizarTema()
const queryClient = criarQueryClient()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={250}>
        <RouterProvider router={rotas} />
        <Toaster position="bottom-right" closeButton />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
```

Leitura de dentro para fora:

| Camada | O que fornece |
|---|---|
| `StrictMode` | Em desenvolvimento, o React renderiza duas vezes e roda efeitos duas vezes para expor erros. Não existe em produção. |
| `QueryClientProvider` | O **cache de dados** do TanStack Query, disponível para qualquer componente (`useQuery`, `useMutation`) |
| `TooltipProvider` | Configuração dos *tooltips* (balões de ajuda) do Radix |
| `RouterProvider` | As **rotas** (`app/rotas.tsx`) |
| `Toaster` | O contêiner dos avisos temporários (`toast.success(...)`) |

`sincronizarTema()` garante que a classe `dark` do `<html>` concorda com a preferência salva (idempotente). **Não há Provider de tema nem de sessão**: o tema é o próprio documento (`useSyncExternalStore`, seção 10) e a sessão é uma consulta do TanStack Query (seção 6).

### 4.3 `src/app/query-client.ts`

Cria o `QueryClient` com **tratamento global de erro** e política de repetição (**Implementado**):

| Situação | O que acontece |
|---|---|
| 401 `nao_autenticado` em qualquer consulta/ação | Se havia sessão em cache, ela vira `null` e aparece o aviso "Sua sessão terminou"; a `RotaProtegida` leva ao login |
| 403 `senha_pendente` | Marca `precisa_trocar_senha: true` na sessão em cache; as guardas levam a `/primeiro-acesso`. Sem aviso de "acesso negado" |
| 403 (outros) | `toast.error` ("Seu papel não permite esta ação"), sem repetir |
| 404 / 422 | Não é tratado aqui: a tela que recebeu decide |
| 419 | Resolvido dentro do cliente HTTP (renova o CSRF e repete uma vez) |
| 429 | Repete uma vez esperando `Retry-After` |
| Falha de conexão | Até 2 novas tentativas, espera crescente (1 s, 2 s, ... até 8 s) |
| 5xx | Até 2 novas tentativas |

Padrões da consulta: `refetchOnWindowFocus: true` (voltar para a aba atualiza), `staleTime: 15_000` (15 s), mutações **sem** repetição automática (repetir um POST poderia duplicar uma ação).

> **Como estudar esta parte.** Leia `main.tsx`, depois `query-client.ts` (tem um comentário que lista cada código de erro). No navegador, abra as ferramentas do desenvolvedor (aba Rede) e veja o `GET /api/v1/auth/me` logo ao carregar. Para explicar ao professor: "um único lugar decide o que fazer com 401 e 403; as telas só cuidam dos erros que são delas".

---

## 5. Rotas, guardas e navegação

### 5.1 O que é uma rota numa SPA

Numa SPA, a barra de endereço muda (`/lixeiras`, `/lixeiras/7`), mas o navegador **não** pede uma página nova: o **React Router** troca o componente que aparece. O RenVia usa `createBrowserRouter` (rotas "de dados", com `lazy`) em `src/app/rotas.tsx`.

### 5.2 A árvore `ROTAS`

`src/app/rotas.tsx` exporta a árvore `ROTAS` (e `rotas = createBrowserRouter(ROTAS)`). Exportar a árvore permite que os testes montem **o mesmo roteador, em memória** (`app/rotas.test.tsx`, `app/trocaDeConta.test.tsx`). Estrutura (**Implementado**):

```
/login                                         LoginPage                       (pública)
<RotaProtegida>                                exige sessão (senão → /login)
 ├─ <SomenteComSenhaPendente>
 │    └─ /primeiro-acesso                      PrimeiroAcessoPage              (sem shell)
 └─ <ExigeSenhaDefinida>                       pendente → /primeiro-acesso
      └─ <AppShell>                            sidebar + cabeçalho + conteúdo
           ├─ (index)  /                       InicioDoPapel → redireciona
           ├─ /minha-senha                     MinhaSenhaPage                  (qualquer papel)
           ├─ /organizacoes                    OrganizacoesPage                (ExigePapel: superadmin)
           ├─ <SomenteOrganizacional>          superadmin vê explicação, não a tela
           │    ├─ /lixeiras                   LixeirasPage
           │    ├─ /lixeiras/:id               DetalheLixeiraPage
           │    ├─ /dispositivos               DispositivosPage
           │    ├─ /usuarios                   UsuariosPage                    (ExigePapel: admin)
           │    ├─ /simulacao                  SimulacaoPage                   (ExigePapel: admin)
           │    ├─ /alertas                    AlertasPage
           │    └─ /mapa                       MapaPage
           └─ *                                PaginaNaoEncontrada
```

### 5.3 Telas carregadas por pedaços (*lazy* / *chunks*)

Cada tela é importada com `import(...)` dentro de `lazy`: o Vite gera **um arquivo JavaScript separado (chunk)** para cada uma, que só é baixado quando a rota é visitada. Consequências (**Implementado**, comentário de `rotas.tsx`):

- a tela de login não baixa o código das listagens;
- o **Recharts** só chega junto com o detalhe da lixeira (um segundo `React.lazy` em `features/lixeiras/historico/PainelHistorico.tsx`);
- o **Leaflet** só chega com `/mapa` ou quando o admin abre o seletor de localização (outros `lazy` em `DetalheLixeiraPage.tsx` e `FormularioLixeira.tsx`).

Enquanto o chunk baixa, o `AppShell` mostra uma barra fina de progresso (`useNavigation().state === 'loading'`).

*Alternativa comum:* um único pacote com tudo. *Trade-off:* mais simples, mas o primeiro carregamento (inclusive do login) baixa bibliotecas pesadas que a pessoa pode nunca usar. **Justificativa inferida** (o README registra o comportamento; o porquê é o tamanho do Recharts e do Leaflet).

### 5.4 As guardas

Todas vivem dentro da `RotaProtegida` (já existe sessão). Elas decidem **o que montar**: uma tela barrada **nunca é montada**, então **nenhuma consulta dela é disparada**.

| Guarda | Arquivo | Regra |
|---|---|---|
| `RotaProtegida` | `features/auth/RotaProtegida.tsx` | Sem sessão → `/login` (guardando a página pretendida, veja 5.5). Enquanto `/auth/me` carrega: tela de abertura. Se `/auth/me` falha por erro que não é 401: "Servidor indisponível" com botão de nova tentativa |
| `ExigeSenhaDefinida` | `features/auth/guardas.tsx` | `usuario.precisa_trocar_senha` → `/primeiro-acesso` |
| `SomenteComSenhaPendente` | idem | O inverso: `/primeiro-acesso` só existe enquanto há pendência |
| `InicioDoPapel` | idem | `/` leva a `/organizacoes` (superadmin) ou `/lixeiras` (admin, operador) |
| `SomenteOrganizacional` | idem | Papel não operacional (superadmin) vê `AcessoInstitucionalNegado`; a tela pedida não monta |
| `ExigePapel` | `features/auth/ExigePapel.tsx` | Recebe `permite: (papel) => boolean`; sem permissão, mostra "Você não tem acesso a esta tela". Usada **dentro** de `OrganizacoesPage`, `UsuariosPage` e `SimulacaoPage` |

As funções `podeVerOperacao`, `podeAdministrar`, `podeAdministrarOrganizacoes`, `podeAdministrarUsuarios` e `inicioDoPapel` vivem em `features/auth/permissoes.ts`. A decisão é **sempre pelo papel**, nunca por `organizacao` ser `null` (**Decisão documentada**, `CLAUDE.md` §7 e §16 Etapa 24).

> **Esconder não é autorizar.** Estas guardas existem para **não oferecer** o que daria erro e para **não disparar consultas inúteis**. Quem realmente impede um operador de criar um usuário é o Laravel (middleware, Policy, `403`). Mesmo com a guarda no frontend, toda ação trata o `403` (`api/erros.ts`, classe `permissao`). **Decisão documentada** (`features/auth/permissoes.ts`, comentário do arquivo; `CLAUDE.md` §16, "`permissoes.ts` decide o que OFERECER (esconder não é autorização)").

### 5.5 Para onde ir depois do login (`features/auth/retorno.ts`)

Funções puras. `destinoAposLogin(usuario, estado)` volta à página que a pessoa tentou abrir **somente se** todas as condições valerem: a conta não está com senha pendente; o destino é uma tela conhecida do menu (nunca `/login`, `//outro-site` ou rota inventada); o papel pode abrir aquela tela; e, se a página veio de uma sessão que **expirou**, quem entrou é a **mesma conta**. Qualquer falha leva a `inicioDoPapel`. A lista de telas por papel é derivada do próprio menu (`navegacao.ts`), sem segundo cadastro.

**Justificativa inferida:** o `location.state` vem do histórico do navegador (dado externo); validá-lo evita redirecionamento para onde não se deve (a regressão "operador abre `/usuarios` ao entrar depois de um admin" está coberta em `app/trocaDeConta.test.tsx`).

### 5.6 Menu por papel (`components/layout/navegacao.ts`)

Dois menus, escolhidos **pelo papel** (função `navegacaoPara`):

| Menu | Itens |
|---|---|
| Institucional (superadmin) | Organizações |
| Organizacional (admin, operador) | Monitoramento: Lixeiras, Alertas (com contador), Mapa. Administração: Dispositivos, Usuários (só admin), Simulador (só admin) |

O campo `disponivel: false` permite mostrar um item desabilitado com selo "em breve"; hoje todos estão `true`.

### 5.7 O `AppShell` (`components/layout/AppShell.tsx`)

É a "moldura" de todas as telas autenticadas: barra lateral (`BarraLateral`, com `NavLink` e o contador de alertas abertos), cabeçalho (contexto da organização, `SeletorDeTema`, menu do usuário com "Alterar minha senha" e "Sair"), a área de conteúdo (`<Outlet />` dentro de um `LimiteDeErro`) e o rodapé. Em telas estreitas a barra lateral vira um painel deslizante (`Sheet`). O link "Pular para o conteúdo" é para quem navega por teclado.

`LimiteDeErro` (`components/layout/LimiteDeErro.tsx`) é um **error boundary**: se uma tela lançar um erro durante a renderização, aparece "Esta tela encontrou um problema" com botão "Tentar de novo", em vez de uma tela branca. É o único componente de **classe** do projeto (error boundaries ainda exigem classe no React).

> **Como estudar esta parte.** Comece por `app/rotas.tsx`; abra em seguida `features/auth/guardas.tsx` e `features/auth/permissoes.ts`. No app, entre como superadmin e digite `/lixeiras` na barra de endereço: você verá a explicação "Área das organizações" e, na aba Rede, **nenhuma** consulta de lixeiras. Para explicar ao professor: "a guarda decide o que montar, o Laravel decide o que é permitido; as duas camadas existem de propósito".

---

## 6. Autenticação e sessão

### 6.1 O modelo: sessão por cookie (Sanctum em modo SPA)

**Decisão documentada** (`CLAUDE.md` §9.1; `frontend/README.md`): a SPA usa o **Sanctum em modo SPA**, isto é, uma sessão por **cookie** (`renvia-session`, `HttpOnly`, `SameSite=Lax`), e não um token de API guardado no navegador. O ESP32 usa outro mecanismo (token próprio), que o frontend não toca.

Peças (**Implementado**):

| Peça | Onde | Observação |
|---|---|---|
| Cookie de sessão `HttpOnly` | Laravel | O JavaScript **não consegue ler** (por isso um ataque de script injetado não o rouba por `document.cookie`) |
| Cookie `XSRF-TOKEN` | Laravel, via `GET /sanctum/csrf-cookie` | Legível pelo JS de propósito: o cliente o copia para o cabeçalho `X-XSRF-TOKEN` |
| Proteção CSRF | `api/cliente.ts` | Em POST/PUT/PATCH, envia `X-XSRF-TOKEN`; um 419 renova o cookie e repete **uma** vez |
| Quem está logado | `GET /api/v1/auth/me` | Chamado ao abrir o app; 200 = sessão, 401 = login |

**CSRF** (*cross-site request forgery*) é o ataque em que outro site faz o seu navegador, que já tem o cookie de sessão, enviar uma requisição sem você saber. O Laravel exige que toda requisição que altera dados traga um segredo que só um script da **sua** origem consegue ler (o `XSRF-TOKEN`) e devolver no cabeçalho.

### 6.2 Por que a sessão não fica em `localStorage`

**Decisão documentada** (`CLAUDE.md` §16, Etapa 21: "Sessão: só o cookie HttpOnly; NADA em localStorage/sessionStorage"). **Justificativa:** tudo que está no `localStorage` pode ser lido por qualquer script que rode na página; o cookie `HttpOnly` não. Além disso, o servidor continua sendo a fonte de verdade: ao recarregar, o app pergunta `/auth/me` em vez de acreditar num valor guardado no navegador.

*Alternativa comum:* guardar um JWT/token no `localStorage` e enviá-lo em `Authorization: Bearer`. *Trade-off:* simplifica chamadas entre origens diferentes, mas expõe o token a scripts e exige cuidado com expiração e revogação; a documentação do Laravel desaconselha tokens de API para a SPA de primeira parte (`CLAUDE.md` §9.1).

**Exceção que NÃO é sessão:** a preferência de tema fica em `localStorage` (`renvia:tema`), porque é uma preferência do **navegador**, não uma credencial (`CLAUDE.md` §16, Etapa 26). Veja a seção 10.

### 6.3 `features/auth/sessao.ts`

| Símbolo | Papel |
|---|---|
| `CHAVE_SESSAO = ['sessao']` | A `queryKey` da sessão no cache |
| `useSessao()` | `useQuery` de `/auth/me`; `staleTime` de 60 s. 401 vira `null` (sem sessão); outro erro é erro |
| `useUsuario()` | Atalho que devolve o `Usuario` da sessão (lança se chamado fora de uma rota protegida) |
| `useEntrar()` | `useMutation`: renova o CSRF, `POST /auth/login`, e **grava o usuário devolvido** no cache da sessão; antes, remove do cache tudo que não for a sessão (nada de outra conta sobrevive) |
| `useSair()` | `useMutation`: `POST /auth/logout` (um 401 é ignorado: já estava deslogado); limpa o cache; marca `CHAVE_SAIDA_EXPLICITA` **antes** de zerar a sessão |
| `ROTULO_PAPEL` | Texto de cada papel ("Administrador", "Operador", "Superadmin") |

`CHAVE_SAIDA_EXPLICITA` existe para que a `RotaProtegida` **não guarde** a página da conta que saiu de propósito como destino do próximo login (o bug que a motivou está descrito nos comentários de `RotaProtegida.tsx`).

### 6.4 Primeiro acesso e troca de senha

**Decisão documentada** (`CLAUDE.md` §8, Etapas 24 e 27): quem cadastra um usuário **não escolhe** a senha. O Laravel gera uma **senha temporária**, devolvida uma vez a quem cadastrou. Ao entrar com ela, a conta fica com `precisa_trocar_senha: true` e o frontend só monta `/primeiro-acesso` ("Crie sua senha pessoal"), que pede apenas a nova senha e a confirmação.

Arquivos: `features/auth/PrimeiroAcessoPage.tsx` (layout), `FormularioSenhaPropria.tsx` (campos), `senhaPropria.ts` (`useTrocaDaPropriaSenha` e a validação local), `MinhaSenhaPage.tsx` (troca voluntária, que pede a senha atual).

`useTrocaDaPropriaSenha(modo)` tem dois modos:

| Modo | Endpoint | Corpo |
|---|---|---|
| `primeiro_acesso` | `PUT /api/v1/auth/primeiro-acesso` | só `password` e `password_confirmation`, montado campo a campo |
| `voluntaria` | `PUT /api/v1/auth/senha` | inclui `senha_atual` |

**Detalhe de segurança (Implementado):** esse hook **não usa `useMutation`**, porque o cache de mutações do TanStack guardaria as variáveis (as senhas). Elas passam só pela chamada; o formulário as mantém em estado local e as descarta. O mesmo raciocínio vale para token de dispositivo e senha temporária (seção 9, "segredo de uso único"). Depois do sucesso (204), o hook relê `/auth/me`: o servidor é quem diz que `precisa_trocar_senha` virou `false`, e as guardas liberam a navegação.

> **Como estudar esta parte.** Leia `sessao.ts` e `RotaProtegida.tsx` (comentários longos e bons). Depois `api/cliente.ts` (seção 7). No navegador, entre, abra a aba Rede e Application > Cookies: você verá `renvia-session` marcado como `HttpOnly` e `XSRF-TOKEN` sem essa marca. Para explicar ao professor: "a sessão é um cookie que o JavaScript não lê; o React só guarda em memória o `Usuario` que o servidor devolveu".

---

## 7. Camada de API

Tudo que fala com o Laravel passa por `src/api/`. As telas não chamam `fetch` diretamente (**Implementado**: as únicas chamadas a `fetch` do código de produção estão em `api/cliente.ts`).

### 7.1 `api/cliente.ts`: o cliente HTTP único

| Função / classe | O que faz |
|---|---|
| `api.get(caminho, parametros?, signal?)` | GET; `parametros` viram a query string (`?pagina=1&por_pagina=100`); `signal` permite cancelar |
| `api.post / put / patch` | Enviam JSON; incluem `X-XSRF-TOKEN` |
| `api.postCompleto` | POST que devolve `{ dados, status }` (importa quando o contrato distingue **200 de 201**, como na coleta duplicada) |
| `renovarCsrf()` | `GET /sanctum/csrf-cookie` |
| `lerCookie(nome)` | Lê um cookie legível (o `XSRF-TOKEN`) |
| `ErroApi` | Erro com `status`, `codigo`, `detalhes`, `retryAfter` e o método `errosDoCampo(campo)` (mensagens de um 422) |
| `ErroConexao` | Servidor fora do ar, proxy sem backend (502/504) ou resposta que não é JSON |
| `ehErroApi(erro, status?, codigo?)` | Teste com *type guard* (`erro is ErroApi`) |

Regras do cliente (**Implementado**, comentário do arquivo): mesma origem (`credentials: 'same-origin'`); 204 devolve `undefined`; toda falha vira `ErroApi` (resposta no formato único `{ "erro": { codigo, mensagem, detalhes } }`) ou `ErroConexao`; 419 renova e repete uma vez; cancelamento (`AbortError`) é repassado sem virar erro de conexão.

> **Por que "decidir por código e não por texto"?** O texto da mensagem é para humanos e pode mudar; o `codigo` (`credenciais_invalidas`, `geometria_com_leituras`...) é parte do contrato (`docs/api/contrato-*.md`). Decisão documentada (`api/cliente.ts`, `CLAUDE.md` §16).

### 7.2 `api/tipos.ts`: o contrato em TypeScript

437 linhas de `interface` e `type` escritas **a partir dos contratos**. Todo campo que o contrato declara como anulável está como `| null`. Exemplo real:

```ts
export interface LixeiraResumo {
  id: number
  codigo: string
  ...
  origem: Origem                        // 'real' | 'simulado' | 'sem_dispositivo' (sempre texto)
  dispositivo: DispositivoInstalado | null
  ultima_leitura: UltimaLeituraResumo | null   // null = sem nenhuma leitura
  estado: EstadoLixeira                 // 'normal' | 'atencao' | 'critico'
  alertas_abertos: number
}
```

**Por que isso importa:** com `ultima_leitura: ... | null`, o compilador **obriga** a tratar a ausência. Escrever `lixeira.ultima_leitura.ocupacao_pct` sem verificar é erro de tipo, e é exatamente isso que evita a "tela branca" de `undefined.alguma_coisa` (comentário de abertura do arquivo). **Limitação conhecida:** os tipos são escritos à mão; se um contrato mudar e o tipo não, o TypeScript não percebe (`CLAUDE.md` §16: "Ao mudar um contrato, mudar o tipo").

### 7.3 `api/erros.ts`: tradução de erros para a tela

`descreverErro(erro)` transforma qualquer erro em `{ classe, mensagem, campos, codigo }`, com `classe` em `sessao | senha_pendente | permissao | nao_encontrado | validacao | conflito | limite | conexao | outro`. A ordem das classes espelha a ordem em que o backend decide (`contrato-administracao.md` §1): **papel (403) → validação (422) → organização (404) → Policy (403) → regra (409)**. Consequências garantidas ali:

- 403 **nunca** traz erro de campo (o corpo nem foi validado);
- 404 tem **uma** mensagem, igual para "não existe" e "é de outra organização" (o backend também não distingue, por segurança);
- 409 vira orientação: o dicionário `CONFLITOS` traduz códigos conhecidos (`geometria_com_leituras`, `lixeira_com_instalacao_ativa`, `ultimo_admin`, `lixeira_nao_simulada`...); código desconhecido cai na mensagem do servidor;
- falha de conexão avisa que "a operação pode ter sido concluída mesmo sem resposta: confira a lista antes de tentar de novo".

Funções auxiliares: `erroDoCampo(erro, campo)` e `camposSemLugar(erro, conhecidos)` (mostra erros do servidor para campos que o formulário não tem, para **não engolir erro em silêncio**).

### 7.4 `api/paginacao.ts`

`buscarTodasPaginas(caminho, chave, parametros, signal)` lê **todas** as páginas de uma lista administrativa (100 por página, no máximo 20 páginas). Usada por dispositivos, usuários, organizações e pela fila de alertas abertos do mapa. **Justificativa inferida:** as listas de cadastro têm dezenas de registros e as telas filtram e contam no navegador. **Limitação conhecida e gatilho documentado:** acima de ~2.000 registros a tela deve passar a filtrar no servidor (comentário do arquivo; para lixeiras, `CLAUDE.md` §16: "acima de algumas centenas de lixeiras").

### 7.5 `api/mutacoes.ts` e `api/emissaoDeSegredo.ts`

| Hook | Quando usar | Como funciona |
|---|---|---|
| `useAcaoAdm(executar, invalidar, opcoes?)` | Ação administrativa comum (criar, editar, ativar, desativar) | Envolve `useMutation`; no sucesso, **invalida** as consultas listadas e (por padrão) espera elas serem buscadas de novo antes de terminar; devolve `erro` já traduzido por `descreverErro`. Sem repetição automática |
| `useEmissaoDeSegredo(executar, invalidar)` | Ação cuja resposta traz um **segredo em claro uma única vez** (token de dispositivo, senha temporária) | **Não** usa `useMutation`: o segredo existe só no retorno de `emitir` e num `useState` local de quem abriu o modal |

> **Como estudar esta parte.** Leia `api/cliente.ts` inteiro (170 linhas) e `api/erros.ts`. Depois escolha um `consulta.ts` (por exemplo `features/dispositivos/consulta.ts`) para ver como os hooks usam o cliente. Para explicar ao professor: "o cliente é o único lugar que sabe de CSRF, cookies e formato de erro; o resto do app só chama `api.get` e trata um `ErroApi`".

---

## 8. Dados do servidor com TanStack Query

### 8.1 A ideia

Os dados que vêm do Laravel (lixeiras, alertas...) são **estado do servidor**: o frontend não é o dono deles, só guarda uma cópia que pode ficar velha. O **TanStack Query** cuida de buscar, guardar em cache, repetir, atualizar e invalidar essa cópia. Cada consulta tem uma **`queryKey`** (uma "etiqueta" em forma de lista) que a identifica no cache.

Exemplo real, `features/lixeiras/consulta.ts`:

```ts
export const CHAVE_LIXEIRAS = ['lixeiras'] as const
export const INTERVALO_ATUALIZACAO_MS = 30_000

export function useLixeiras() {
  return useQuery({
    queryKey: CHAVE_LIXEIRAS,
    queryFn: ({ signal }) => buscarTodasLixeiras(signal),
    refetchInterval: INTERVALO_ATUALIZACAO_MS,
    refetchIntervalInBackground: false,
  })
}
```

`useQuery` devolve, entre outros, `data`, `isPending` (ainda não há dado), `isError`, `isFetching` (há uma busca em andamento, mesmo com dado antigo na tela) e `refetch()`. As telas usam esses estados para os três "modos" de qualquer lista: **carregando** (esqueleto), **erro** (mensagem com "Tentar novamente") e **vazio** (mensagem própria).

### 8.2 Mapa das consultas

| `queryKey` | Endpoint | Atualização automática | Onde nasce |
|---|---|---|---|
| `['sessao']` | `GET /auth/me` | `staleTime` 60 s; ao voltar à aba, revalida se já passou desse tempo | `auth/sessao.ts` |
| `['lixeiras']` | `GET /lixeiras` (todas as páginas) | a cada 30 s (só com a aba visível) | `lixeiras/consulta.ts` |
| `['lixeiras','detalhe',id]` | `GET /lixeiras/{id}` | a cada 30 s | `lixeiras/detalhe/consulta.ts` |
| `['lixeiras','detalhe',id,'coletas',pagina]` | `GET /lixeiras/{id}/coletas` | não | `coletas/consulta.ts` |
| `['leituras',lixeiraId,periodo]` | `GET /lixeiras/{id}/leituras` (páginas de 500) | **24 h: a cada 60 s**; 7 d e 31 d: só sob demanda | `lixeiras/historico/leituras.ts` |
| `['alertas','lista',filtros]` | `GET /alertas` (paginada, filtros) | a cada 30 s | `alertas/consulta.ts` |
| `['alertas','abertos',lixeiraId ou 'todas']` | `GET /alertas?situacao=aberto` (até 100) | a cada 30 s | idem (contador do menu, detalhe da lixeira) |
| `['alertas','abertos-todos']` | idem, **todas** as páginas | a cada 30 s | `mapa/consulta.ts` (fila de prioridades) |
| `['dispositivos']` | `GET /dispositivos` | não | `dispositivos/consulta.ts` |
| `['usuarios']` | `GET /usuarios` | não | `usuarios/consulta.ts` |
| `['organizacoes']` | `GET /organizacoes` | não | `organizacoes/consulta.ts` |
| `['simulacao','lixeiras']` e `['simulacao','lixeira',id]` | `GET /simulacao/lixeiras...` | não (`retry: false`) | `simulacao/consulta.ts` |

**Hierarquia de chaves:** uma chave que **começa** com outra é "filha" dela. Invalidar `['lixeiras']` invalida a listagem **e** o detalhe (`['lixeiras','detalhe',id]`) **e** as coletas, porque todas começam com `'lixeiras'`. Os comentários de `detalhe/consulta.ts` e `alertas/consulta.ts` dizem isso explicitamente ("Sob ['lixeiras', ...]: invalidar a listagem também atualiza o detalhe").

### 8.3 Invalidação depois de uma ação

Depois de salvar algo, o frontend **não** edita o cache "à mão": ele marca as consultas afetadas como velhas (**invalidar**) e o TanStack as busca de novo. Quais consultas cada ação invalida (**Implementado**):

| Ação | Invalida |
|---|---|
| Criar, editar, ativar/desativar lixeira (`useCriarLixeira`, `useAtualizarLixeira`, `useAlternarLixeira`) | `['lixeiras']` |
| Criar/encerrar instalação | `['lixeiras']`, `['dispositivos']` |
| Registrar coleta | `['lixeiras']`, `['alertas']` |
| Reconhecer alerta (`useReconhecerAlerta`) | `['alertas']` (em `onSettled`: com sucesso **ou** erro) |
| Enviar leitura simulada | `['simulacao']`, `['lixeiras']`, `['alertas']` |
| Dispositivos, usuários, organizações | a própria lista (`['dispositivos']` etc.) e, quando afeta lixeiras, `['lixeiras']` |

**Justificativa inferida:** o servidor pode ter feito mais do que o formulário pediu (ao registrar uma coleta, o Laravel **resolve** alertas abertos; ao reconhecer, `reconhecido_em` é preenchido com regras próprias). Buscar de novo mostra o estado real, sem o frontend presumir. O comentário de `useReconhecerAlerta` diz isso: "Reconhecer = eu vi. NÃO resolve ... Por isso NÃO se altera o cache à mão".

### 8.4 Casos especiais

- **`keepPreviousData`** (`useAlertas`, `useColetas`): ao trocar de página ou de filtro, a lista anterior continua na tela até a nova chegar, sem "piscar" para o esqueleto.
- **`streamedQuery` (histórico de leituras):** `useHistoricoLeituras` usa `experimental_streamedQuery` do TanStack. A consulta fica `success` já na **primeira página** (500 leituras) e `isFetching` até a última; o gráfico aparece logo e **cresce** enquanto as outras páginas chegam, com barra de progresso real (páginas lidas ÷ páginas informadas pela API). Trocar o período **cancela** a requisição em andamento (via `signal`). A primeira página fixa o período efetivo devolvido pela API; as seguintes o reutilizam, para a lista não "andar" enquanto chegam leituras novas. **Limitação conhecida:** o nome `experimental_` indica que a API do TanStack pode mudar.
- **Atualização automática só com a aba visível:** `refetchIntervalInBackground: false` em todas as consultas periódicas.
- **Falha numa atualização automática com dado já na tela:** a página mantém os dados e mostra um aviso único (`toast.error` com `id` fixo), em vez de apagar a tela. Exemplo em `LixeirasPage.tsx` (`falhaAoAtualizar`) e `DetalheLixeiraPage.tsx`.

### 8.5 Atualização "ao vivo" sem WebSocket

**Implementado:** o dashboard **não** recebe dados por push; ele **pergunta** a cada 30 s (`refetchInterval`) e quando você volta à aba. O botão "Atualizar agora" (`components/dominio/IndicadorAtualizacao.tsx`) força uma busca. **Justificativa inferida:** os dispositivos reais enviam a cada ~15 minutos (`CLAUDE.md` §10.2); 30 s de *polling* é suficiente e muito mais simples que WebSocket. **Futuro:** não há WebSocket nem SSE no projeto.

> **Como estudar esta parte.** Leia `features/lixeiras/consulta.ts` (40 linhas), `features/alertas/consulta.ts` e `api/mutacoes.ts`. No navegador, abra a aba Rede na página Lixeiras e espere 30 s: você verá o `GET /api/v1/lixeiras` repetir. Para explicar ao professor: "o frontend é um espelho do servidor; ele guarda cópias, marca como velhas depois de uma ação e busca de novo".

---

## 9. Componentes compartilhados

Um **componente** é uma função que recebe dados (as *props*) e devolve um pedaço de interface (JSX). Os componentes compartilhados ficam em `src/components/` e são usados por mais de uma feature.

### 9.1 `components/ui/` (shadcn/ui + Radix)

Dez componentes copiados do shadcn/ui e **adaptados**. Por baixo, usam o **Radix** (primitivos sem estilo, mas com **acessibilidade pronta**: foco preso dentro do diálogo, `Esc` fecha, setas navegam no menu, `aria-*` corretos).

| Arquivo | Uso no RenVia |
|---|---|
| `button.tsx` | Botão com variantes: `default`, `outline`, `ghost`, `destructive`, `secondary`, `link` e **`cta`** (roxo, só para a ação principal da tela) |
| `dialog.tsx` | Diálogos modais: formulários de criar/editar, confirmações, segredos. Exporta `DialogBody`, `DialogHeader`, `DialogFooter` etc. |
| `dropdown-menu.tsx` | Menu do usuário, ordenação da lista, "mais ações" |
| `input.tsx`, `label.tsx` | Campo de texto e rótulo |
| `popover.tsx`, `tooltip.tsx` | Balões de ajuda e dicas (`SeloOrigem`, `IndicadorConectividade`, `TempoRelativo`) |
| `sheet.tsx` | Painel lateral deslizante (menu no celular) |
| `skeleton.tsx` | Esqueleto de carregamento |
| `sonner.tsx` | Estilo dos avisos temporários |

`lib/utils.ts` reexporta `cn` do pacote `cn` (fusão de classes). É o que permite escrever `cn('h-10', condicao && 'bg-card', className)` e ter a última classe vencendo conflitos do Tailwind.

### 9.2 `components/layout/`

`AppShell.tsx`, `navegacao.ts`, `LimiteDeErro.tsx` (seção 5) e `PaginaNaoEncontrada.tsx` (rota `*`).

### 9.3 `components/dominio/`: o vocabulário visual do RenVia

| Arquivo | Componentes | O que representa |
|---|---|---|
| `indicadores.tsx` | `SeloEstado`, `SeloOrigem`, `IndicadorConectividade`, `BarraOcupacao`, `TempoRelativo` | As três dimensões e a ocupação (veja abaixo) |
| `Moldura.tsx` | `Moldura` | Estado vazio ou de erro: caixa tracejada com ícone, título, texto e ação |
| `Segmentado.tsx` | `Segmentado<T>` | Grupo de opções excludentes (`role="radiogroup"`): período do gráfico, filtros Todos/Reais/Simulados |
| `admin.tsx` | `CabecalhoPagina`, `SeloAtivo`, `MenuAcoes`, `Dica` | Peças das telas administrativas |
| `estadosLista.tsx` | `EsqueletoListaAdm`, `ErroListaAdm`, `SemResultadoAdm` | Carregando/erro/sem resultado das listas administrativas |
| `IndicadorAtualizacao.tsx` | `IndicadorAtualizacao` | "Atualizado há 12 s" + botão "Atualizar agora" |

**A linguagem visual das três dimensões** (**Decisão documentada**, `CLAUDE.md` §16; comentário de abertura de `indicadores.tsx`):

| Dimensão | Como aparece | Por quê |
|---|---|---|
| **Estado** (Normal/Atenção/Crítico, vem dos alertas abertos) | Selo com **preenchimento** de cor + ícone + texto (`CircleCheck`, `TriangleAlert`, `OctagonAlert`) | A cor nunca é a única pista; o texto é sempre escuro sobre o preenchimento (contraste) |
| **Conectividade** (Online/Offline/Nunca comunicou) | Ponto verde, ícone de "wifi cortado" ou círculo tracejado, em cores neutras | Para não ser lida como estado |
| **Origem** (Real/Simulado/Sem dispositivo) | Pela **forma**: Real = selo sólido; Simulado = selo **tracejado e hachurado**; Sem dispositivo = selo de contorno | Funciona sem cor |

`SeloEstado` mostra o estado como **a API devolveu** (`lixeira.estado`): o frontend não recalcula nada a partir da ocupação. `BarraOcupacao` colore pelo **estado**, não por um limiar fixo, porque os limiares são configuráveis por lixeira (comentário do componente).

### 9.4 `components/formulario/`

| Arquivo | O que faz |
|---|---|
| `Campo.tsx` | `Campo` liga rótulo, controle, dica e mensagem de erro por `aria-describedby`; recebe o controle por **função** (`{(p) => <Input {...p} />}`) para entregar o `id` e os atributos de acessibilidade corretos. Também exporta `SelectNativo` e `AvisoDeErro` (aviso no topo do formulário pela **classe** do erro: conflito/permissão em âmbar, validação/conexão em vermelho) |
| `ConfirmarDialogo.tsx` | Confirmação de ação com consequência; modo `perigo` (botão vermelho) e modo `digitar` (exige digitar o nome do recurso, usado para desativar organização). O diálogo **fica aberto** enquanto a requisição roda e mostra a falha nele |
| `Recolhivel.tsx` | Seção "Configurações avançadas" (botão + painel `hidden` com `aria-expanded`/`aria-controls`) |
| `InputTelefone.tsx` | Campo com máscara `(XX) XXXXX-XXXX`; a lógica de digitar/apagar/colar está em `lib/telefone.ts` |
| `AjudaDoCampo.tsx` | Ícone "i" que abre um popover. **Sem uso em telas hoje** (mantido com teste próprio para uma futura tela técnica; `CLAUDE.md` §16, "Formulário Instalar dispositivo sem peso") |

### 9.5 `components/credencial/`: segredo de uso único

`ModalSegredoUnico.tsx` é o diálogo que mostra **um segredo uma única vez** (token de dispositivo ou senha temporária). `ModalToken` (em `features/dispositivos/`) e `ModalSenhaTemporaria.tsx` só fornecem os textos. Comportamento seguro (**Implementado e testado**, comentário do arquivo):

- o segredo chega por *props* de um `useState` local de quem abre o modal; **nunca** vai ao cache de consultas, ao cache de mutações, a `localStorage`, `sessionStorage` ou URL;
- o conteúdo só é montado enquanto há segredo: ao concluir, o pai zera o estado e o texto some do DOM;
- `Esc` e clique fora **não fecham** (um clique errado não pode queimar o único exemplo do segredo); só o botão fecha, liberado depois de copiar ou de confirmar que guardou.

### 9.6 `components/marca/` e `components/tema/`

`Marca.tsx`: `Assinatura`, `Simbolo`, `SeloOds9` (SVGs de `assets/marca/`). `SeletorDeTema.tsx`: o seletor Claro/Escuro (seção 10).

> **Como estudar esta parte.** Abra `components/dominio/indicadores.tsx` e depois `components/formulario/Campo.tsx`. Em `features/lixeiras/componentes/CartaoLixeira.tsx`, veja os selos sendo usados. Para explicar ao professor: "um componente reutilizável é uma função que recebe props; o `SeloEstado` é usado na lista, no detalhe, no mapa e nos alertas, então a aparência do estado muda em um só lugar".

---

## 10. Estilos, tokens de design e temas

### 10.1 Tailwind

O estilo é feito com **classes utilitárias** direto no JSX: `className="h-10 bg-card px-3"`. Não há arquivos CSS por componente; há dois CSS no projeto: `src/index.css` (Tailwind, tokens, temas) e `src/features/mapa/mapa.css` (marcadores do Leaflet, que são HTML criado fora do React).

### 10.2 Tokens de design

Um **token de design** é um nome com significado ("cor do cromo", "texto de destaque") em vez de um valor literal ("#0B3D2C"). Em `index.css` (**Implementado**):

1. `:root { --cromo: #0b3d2c; --background: #f4f7f4; ... }` define os valores do tema **claro**;
2. `.dark { --cromo: ...; ... }` redefine os **mesmos nomes** para o escuro;
3. `@theme inline { --color-cromo: var(--cromo); ... }` expõe cada variável ao Tailwind, que gera utilitários como `bg-cromo`, `text-forte`, `bg-status-atencao`.

Resultado: o componente escreve `bg-cromo` e **não sabe** qual tema está ativo; trocar o tema é trocar a classe do `<html>` e o CSS faz o resto, sem recompilar nem re-renderizar.

Tokens principais (**Decisão documentada**, `CLAUDE.md` §16 "Identidade" e Etapa 26):

| Token | Papel |
|---|---|
| `cromo` | Sidebar, cabeçalho, rodapé (verde profundo) |
| `background`, `card`, `muted` | Fundo do conteúdo, cartões, superfícies discretas |
| `solido` | Preenchimento sólido (seleção, selo REAL), com texto branco |
| `forte`, `marca-media`, `marca-suave` | Texto de marca: destaque, secundário, ícones |
| `tinta`, `tinta-fraca`, `campo` | Realce suave, cabeçalho de tabela, fundo de campo |
| `status-normal/atencao/critico` (+ `-texto`) | **Preenchimento** de selo com texto escuro por cima |
| `atencao-fg`, `critico-fg` | Texto sobre fundo **tingido** de status |
| `barra-*`, `trilho` | Barra de ocupação |
| `roxo`, `roxo-texto`, `roxo-borda` | O roxo da marca, **só** no botão `cta` e na navegação ativa |
| `--grafico-*`, `--esquema-*` | Cores do gráfico (Recharts) e do esquema 2D, passadas como `var(...)` aos atributos SVG |

**Regra:** cor nova = token em `:root` **e** em `.dark`; `bg-white`, hexadecimais em TS/TSX e `prefers-color-scheme` são barrados por `src/test/tema.arquitetura.test.ts`.

### 10.3 Temas Claro e Escuro (Etapa 26)

**Decisão documentada** (`CLAUDE.md` §16, "Regra definitiva (decisão da equipe)"):

- Só existem **Claro** e **Escuro**; **não existe "Sistema"**. Sem escolha salva (ou com valor inválido), vale o claro. O RenVia **não acompanha o tema do Windows**.
- A preferência fica em `localStorage`, chave `renvia:tema`, valores `claro` | `escuro`. É do **navegador**, não do usuário no banco: sobrevive ao logout e a login de outra conta.

Como funciona (**Implementado**):

| Peça | Onde | O que faz |
|---|---|---|
| Fonte de verdade | classe `dark` no `<html>` | O CSS troca as variáveis por ela |
| `@custom-variant dark (&:is(.dark, .dark *))` | `index.css` | Faz o prefixo `dark:` do Tailwind valer **só** sob a classe (sem isso, valeria sob `prefers-color-scheme` do sistema) |
| `lib/tema.ts` | `definirTema`, `sincronizarTema`, `temaAtual`, `useTema` | Lê/grava `localStorage`, aplica a classe e a cor da barra do navegador (`<meta name="theme-color">`), avisa quem está acompanhando |
| `useTema()` | `useSyncExternalStore` | O componente "assina" o documento: não há Provider nem estado duplicado |
| Evento `storage` | `lib/tema.ts` | Trocar o tema em outra aba atualiza esta |
| Script no `index.html` | antes do React | Evita o "pisca" do claro |
| `SeletorDeTema` | cabeçalho do `AppShell` e telas de login/primeiro acesso | `radiogroup` com setas, `aria-checked` |

**Por que existe** (**Decisão documentada**): na Etapa 21, com o Windows em modo escuro, componentes do shadcn (`dark:bg-input/30`) ficavam escuros por conta própria sobre as cores claras do resto, e os campos do login ficavam cinza. A causa era o `dark:` do Tailwind 4 valer sob `prefers-color-scheme` por padrão.

**O que NÃO muda com o tema:** o mapa base do OpenStreetMap continua claro nos dois temas, e os marcadores **dentro** do mapa também; as cores de preenchimento dos selos de estado são as mesmas (texto escuro sobre preenchimento). **Limitação conhecida** (README): os tiles do OSM não escurecem.

**Contraste (Etapa 26.1):** `src/test/contraste.test.ts` lê o próprio `index.css` e mede razões WCAG 2.2 AA em 81 pares, nos dois temas (**Decisão documentada**: `CLAUDE.md` §16; o número de pares é o registrado lá, não recontado aqui). **Limitação conhecida:** é auditoria de **contraste**, não de conformidade WCAG completa.

*Alternativa comum:* `next-themes` ou acompanhar `prefers-color-scheme`. *Trade-off:* acompanhar o sistema é o padrão esperado por muitos usuários, mas a equipe quis comportamento previsível (claro por padrão, escolha manual) e uma só fonte de verdade.

> **Como estudar esta parte.** Leia o comentário do topo de `src/index.css` e `src/lib/tema.ts`; depois o `<script>` de `index.html`. No app, troque o tema, abra o Application > Local Storage e veja `renvia:tema`; recarregue e observe que não há "pisca". Para explicar ao professor: "o tema é uma classe no `<html>`; todo o resto são variáveis CSS que mudam com ela".

---

## 11. Funcionalidades, uma por uma

Para cada feature: onde está, o que faz, de onde vêm os dados, com quem se relaciona. Detalhes dos endpoints estão nos contratos.

### 11.1 `features/auth/`

Login (`LoginPage.tsx`), sessão (`sessao.ts`), guardas (`RotaProtegida.tsx`, `guardas.tsx`, `ExigePapel.tsx`), permissões (`permissoes.ts`), retorno pós-login (`retorno.ts`), primeiro acesso e troca de senha (`PrimeiroAcessoPage.tsx`, `MinhaSenhaPage.tsx`, `FormularioSenhaPropria.tsx`, `senhaPropria.ts`). Veja as seções 5, 6 e 13.1.

### 11.2 `features/lixeiras/`: o núcleo do produto

| Parte | Arquivos | O que faz |
|---|---|---|
| Listagem | `LixeirasPage.tsx`, `consulta.ts`, `apresentacao.ts`, `componentes/` | Todas as lixeiras da organização, em **cartões** ou **tabela**; busca, filtros (estado, comunicação, origem), ordenação (prioridade, código, maior ocupação, leitura mais recente), resumo da frota (`ResumoFrota`, `PainelSituacao`) |
| Detalhe | `detalhe/DetalheLixeiraPage.tsx` e `detalhe/componentes/` | Situação atual (ocupação, estado, conectividade, última medição), alertas abertos, esquema 2D, histórico, coletas, instalação, geometria, localização |
| Histórico | `historico/` | Gráfico de ocupação por período (24 h, 7 d, 31 d) |
| Cadastro | `admin/` | Formulário "Nova lixeira"/"Editar" (admin) |

Como a listagem é montada (arquivo `LixeirasPage.tsx`, **Implementado**):

- carrega **todas** as lixeiras (até 20 páginas de 100) e **filtra, busca e ordena no navegador** (`apresentacao.ts`: `filtrar`, `ordenar`, `resumir`). **Justificativa documentada** (`consulta.ts`, `CLAUDE.md` §16): a API não tem busca textual, e os contadores do resumo precisam do conjunto inteiro; com ~20 lixeiras é uma requisição. **Gatilho:** acima de algumas centenas de lixeiras, passar a usar os filtros do servidor.
- **os filtros ficam na URL** (`useSearchParams`: `?estado=critico&comunicacao=offline&busca=...&ordem=ocupacao&visao=lista`): recarregar ou compartilhar o link mantém o recorte;
- **ordem "Prioridade"** (padrão): crítico sem comunicação, crítico, atenção sem comunicação, atenção, normal; dentro de cada grupo, maior ocupação primeiro (sem leitura por último), empate pelo código. É uma ordem de leitura da tela, não uma rota de coleta (`apresentacao.ts`, `porPrioridade`).
- **"em alerta e sem comunicação"** (`emAlertaSemComunicacao`) é destacado como o caso mais grave: ninguém sabe se a lixeira piorou.

Detalhe da lixeira (`DetalheLixeiraPage.tsx`):

- o `:id` da URL só é aceito se for inteiro positivo sem zero à esquerda (`/^[1-9]\d*$/`); senão, "Lixeira não encontrada" **sem nem consultar**;
- 404 do servidor mostra a **mesma** mensagem ("não existe, ou não pertence à sua organização; por segurança, o sistema responde igual nos dois casos");
- **esquema 2D** (`VisualizacaoLixeira.tsx` + `geometria2d.ts`): um corte lateral em SVG que mostra o sensor HC-SR04 medindo a distância até a superfície. **O Laravel calcula a ocupação; o desenho só a representa**: a altura do preenchimento vem de `ocupacao_pct`; a distância bruta é exibida como veio e **não move** o desenho; fora da faixa útil o esquema avisa em vez de ajustar. É esquemático (a ocupação é estimada pela altura, não necessariamente pelo volume). **Decisão documentada** (`CLAUDE.md` §16, Etapa 25);
- **gráfico de ocupação** (`historico/`): veja a seção 13.3;
- ações do admin: Editar, Desativar/Reativar, Instalar/Encerrar instalação, Alterar localização. O operador não vê esses botões (e o Laravel recusaria com 403 mesmo assim).

Cadastro de lixeiras (`admin/`): veja a seção 13.4.

### 11.3 `features/alertas/`

`AlertasPage.tsx` (central de alertas, filtros na URL: situação, severidade, período, lixeira, datas, página; resumo dos abertos), `componentes/LinhaAlerta.tsx`, `componentes/BotaoReconhecer.tsx`, `apresentacao.ts` (rótulos e resumo), `mensagens.ts` (avisos de falha do reconhecimento), `consulta.ts`.

- **Reconhecer ≠ resolver** (**Decisão documentada**, `CLAUDE.md` §12.1 e §16): o botão só indica "eu vi". O alerta continua aberto até a histerese ou uma coleta o fechar. A tela mostra "Aberto" e "Reconhecido" como dimensões separadas, e o `toast` de sucesso repete isso.
- O contador de alertas abertos da barra lateral (`ContadorAlertas` em `AppShell.tsx`) usa `useAlertasAbertos()`.

### 11.4 `features/coletas/`

`PainelColetas.tsx` (dentro do detalhe da lixeira): formulário de **coleta manual** (agora, ou data/hora informada) e histórico paginado (8 por página). O servidor resolve os alertas abertos até `ocorrida_em` com motivo `coleta`; a tela **avisa antes** (nomeando quantos e quais) e **só afirma depois** o que o servidor confirmou (compara os alertas abertos antes e depois). Resposta `200` = deduplicação (mesma lixeira em até 60 s), não erro; `422 sem_leitura` é explicado. **Decisão documentada** (`CLAUDE.md` §16, Etapa 22; §11.5 para a janela de 60 s).

### 11.5 `features/dispositivos/`

`DispositivosPage.tsx` (lista com filtro Todos/Reais/Simulados; menu de ações: renomear, instalar, encerrar instalação, rotacionar/gerar token, ativar/desativar), `FormularioDispositivo.tsx`, `ModalToken.tsx`, `DispositivoSimuladoCriado.tsx`, `consulta.ts`.

- Criar dispositivo **real** devolve o token em claro uma vez → `ModalToken` (modal de segredo único).
- Criar dispositivo **simulado** **não** mostra token (o simulador manual do dashboard usa a sessão do admin); abre `DispositivoSimuladoCriado` com os próximos passos. No menu do simulado não há ação de token (a antiga "Gerar token para o simulador Python…" foi removida na Etapa 32); "Rotacionar token…" só aparece para dispositivo **real**. **Decisão documentada** (`CLAUDE.md` §13 e §16, 16/11/2026 e Etapa 32).
- `tipo` (real/simulado) **não muda** depois da criação (comentário de `consulta.ts`).

### 11.6 `features/instalacoes/`

`FormularioInstalacao.tsx`, `EncerrarInstalacaoDialogo.tsx`, `elegibilidade.ts`, `validacao.ts`, `consulta.ts`. Veja a seção 13.5.

### 11.7 `features/usuarios/`

`UsuariosPage.tsx`, `FormularioUsuario.tsx`, `SenhaDialogo.tsx`, `regras.ts`, `validacao.ts`, `consulta.ts`. Só o **admin**. O cadastro **não pede senha nem organização** (o servidor gera a senha temporária e usa a organização do admin). `regras.ts` decide o que **oferecer** (por exemplo, `PAPEIS_ATRIBUIVEIS = ['admin','operador']`: superadmin nunca é atribuível; `ehUltimoAdminAtivo` explica antes de o servidor recusar com 409 `ultimo_admin`). A senha temporária aparece no `ModalSenhaTemporaria` (segredo de uso único).

### 11.8 `features/organizacoes/`

`OrganizacoesPage.tsx`, `FormularioOrganizacao.tsx`, `AdministradorInicial.tsx`, `cnpj.ts`, `validacao.ts`, `apresentacao.ts`, `consulta.ts`. Só o **superadmin**. Mostra a situação administrativa de cada organização (`sem_administrador`, `aguardando_primeiro_acesso`, `ativa`) e oferece as ações do **administrador inicial** conforme a situação (designar, reemitir a senha temporária, corrigir o e-mail). **CNPJ:** a máscara é aplicada ao digitar e **só o formato** é validado, como no backend; **decisão de escopo acadêmica** (`CLAUDE.md` §6.4): CNPJs fictícios como `11.111.111/1111-11` são aceitos, e isso **não** é erro do validador. **Telefone:** máscara de celular só no frontend (`lib/telefone.ts`); o backend trata como texto livre.

### 11.9 `features/mapa/`

O maior diretório (37 arquivos versionados: 21 de código, incluindo `mapa.css`, e 16 de teste). Veja a seção 13.7. Arquivos de código e papéis:

| Arquivo | Papel |
|---|---|
| `MapaPage.tsx` | Página: consultas, filtros na URL, estado da seleção, da origem e do destino |
| `MapaLeaflet.tsx` | O mapa Leaflet (tiles, marcadores, linha indicativa). **Só este arquivo e `SeletorLocalizacao.tsx` importam o Leaflet** |
| `marcador.ts`, `mapa.css` | HTML e estilos dos marcadores (forma = estado, anel = origem, selinho = conectividade) |
| `pontos.ts` | Junta a listagem com as coordenadas; três situações de localização (`localizada`, `sem_localizacao`, `desconhecida`) |
| `consulta.ts` | `useTodosAlertasAbertos` (todas as páginas) e `useLocalizacoes` (derivado da listagem, sem consulta própria) |
| `localizacao.ts`, `coordenadas.ts` | Regras de coordenada: faixas, 6 casas, sentinela (0, 0), enquadramento |
| `prioridades.ts`, `PrioridadesColeta.tsx` | Fila de prioridades em dois grupos |
| `ligacao.ts`, `distancia.ts`, `PainelLigacao.tsx` | Ligação indicativa e distância (Haversine) |
| `SeletorLocalizacao.tsx` | Escolher coordenada (clique, arraste, digitação), em dois modos: `edicao` e `selecao` |
| `useSaudeDosTiles.ts`, `saudeTiles.tsx` | Aviso quando os tiles do OpenStreetMap falham |
| `Legenda.tsx`, `ListaSemLocalizacao.tsx`, `ResumoSelecionada.tsx`, `CartaoLocalizacao.tsx` | Peças de apoio |

### 11.10 `features/simulacao/`

`SimulacaoPage.tsx`, `ControleDeOcupacao.tsx`, `SituacaoDosAlertas.tsx`, `consulta.ts`, `ocupacao.ts`. Só o **admin**. Veja a seção 13.6. (`ProgressoDoDebounce.tsx` e `progresso.ts` foram removidos na Etapa 34, com o debounce.)

---

## 12. Conceitos de React com exemplos do RenVia

Cada conceito vem com um exemplo que existe no código (arquivo indicado). Os trechos foram simplificados só quando está escrito.

### 12.1 Componente e props

Um componente é uma **função que devolve JSX** (HTML dentro do JavaScript). Os parâmetros são as **props**: dados que o componente **recebe** de quem o usa e não pode alterar.

```tsx
// components/dominio/indicadores.tsx
export function SeloEstado({ estado, className }: { estado: EstadoLixeira; className?: string }) {
  const { classe, Icone } = ESTILO_ESTADO[estado]
  return (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full ...', classe, className)}>
      <Icone className="size-3.5" strokeWidth={2.4} aria-hidden />
      {ROTULO_ESTADO[estado]}
    </span>
  )
}
```

Uso: `<SeloEstado estado={lixeira.estado} />`. O mesmo componente aparece na listagem, no detalhe, no mapa e na central de alertas. É um **componente reutilizável**: aparência em um lugar só.

### 12.2 Estado (`useState`)

**Estado** é um dado que o componente **lembra** entre renderizações e que, ao mudar, faz o React **redesenhar** o componente. Exemplo real em `features/simulacao/SimulacaoPage.tsx`:

```tsx
const [texto, setTexto] = useState('50')
const ocupacao = ocupacaoDe(texto)   // calculado a cada render a partir do estado
```

`texto` é o valor atual; `setTexto` o troca. Neste exemplo o **texto digitado** é o estado e a ocupação válida é **derivada** dele a cada render (não há um segundo estado, o que evitaria os dois ficarem fora de sincronia). `LoginPage.tsx` tem vários estados (`email`, `senha`, `mostrarSenha`, `errosCampo`, `aguardar`).

**Estado na URL:** filtros e ordem da listagem não estão em `useState` mas na URL (`useSearchParams`), em `LixeirasPage.tsx`. Assim recarregar a página ou compartilhar o link mantém o filtro.

### 12.3 Hook e hook personalizado

Um **hook** é uma função especial do React cujo nome começa com `use` e que só pode ser chamada no corpo de um componente (ou de outro hook), sempre na mesma ordem (a regra `react/rules-of-hooks` está como erro no oxlint). `useState`, `useEffect`, `useMemo` são hooks do React; `useQuery` é do TanStack; `useLixeiras`, `useTema`, `useSessao` são **hooks personalizados** do RenVia.

**Diferença entre componente e hook** (pergunta comum): um **componente** devolve **interface** (JSX) e é usado como `<Algo />`. Um **hook** devolve **dados ou funções** e é chamado como `const x = useAlgo()`; **reaproveita lógica** (estado, efeitos, consultas) sem desenhar nada. Exemplo, `lib/titulo.ts` inteiro:

```ts
export function useTituloPagina(titulo: string): void {
  useEffect(() => {
    document.title = `${titulo} · RenVia`
  }, [titulo])
}
```

### 12.4 `useEffect`: sincronizar com o mundo de fora

`useEffect` executa código **depois** da renderização, para coisas que não são desenhar: mexer no título da aba, abrir um temporizador, ouvir o teclado, falar com uma biblioteca de fora. O segundo argumento (a lista de dependências) diz **quando** repetir; a função devolvida é a **limpeza**.

Exemplos reais:

| Arquivo | Para que serve o efeito |
|---|---|
| `lib/titulo.ts` | Muda `document.title` quando o título muda |
| `features/auth/LoginPage.tsx` | Contagem regressiva do `Retry-After` (429): `setTimeout` de 1 s que decrementa `aguardar`; a limpeza (`clearTimeout`) evita vazamento se o componente sair da tela |
| `features/lixeiras/LixeirasPage.tsx` | Quando uma atualização automática falha com dado já na tela, dispara **um** `toast.error` (com `id` fixo, para não empilhar) |
| `features/mapa/MapaPage.tsx` | Enquanto a pessoa escolhe o ponto de partida, ouve `keydown` no `document` para `Esc` cancelar; a limpeza remove o ouvinte |
| `components/dominio/indicadores.tsx` (`BarraOcupacao`) | `requestAnimationFrame` para a barra "crescer" até o valor novo; a limpeza cancela o quadro |
| `features/mapa/useSaudeDosTiles.ts` | Ouve o evento `online` do navegador para recarregar os tiles quando a rede volta |

O exemplo da contagem regressiva (simplificado de `LoginPage.tsx`):

```tsx
useEffect(() => {
  if (aguardar <= 0) return
  const t = window.setTimeout(() => setAguardar((s) => s - 1), 1000)
  return () => window.clearTimeout(t)      // limpeza
}, [aguardar])                              // repete quando `aguardar` muda
```

**Regra prática:** se o que você quer é **calcular um valor** a partir de outros, não use `useEffect`; calcule direto no corpo (como `ocupacaoDe(texto)`) ou com `useMemo`.

### 12.5 `useMemo`: não refazer conta à toa

`useMemo(() => calculo, [dependências])` guarda o resultado de uma conta e só a refaz quando uma dependência muda. Exemplo real, `features/lixeiras/LixeirasPage.tsx`:

```tsx
const resumo = useMemo(() => (lixeiras ? resumir(lixeiras) : null), [lixeiras])
const visiveis = useMemo(
  () => (lixeiras ? ordenar(filtrar(lixeiras, filtros), ordem) : []),
  [lixeiras, filtros.estado, filtros.conectividade, filtros.origem, filtros.busca, ordem],
)
```

Filtrar e ordenar a lista inteira a cada renderização seria desperdício; com `useMemo` só se refaz quando chegam dados novos ou o filtro muda. (`filtros` é um objeto recriado a cada render, por isso a lista de dependências usa os valores primitivos; o comentário do arquivo explica.) Outros exemplos: `PainelHistorico.tsx` (`prepararSerie`), `MapaPage.tsx` (fila, pinos, ligação), `api/mutacoes.ts` (erro traduzido). `useMemo` é **otimização**, não obrigação: o resultado seria o mesmo sem ele.

Primo do `useMemo`: **`memo`** envolve um **componente** para que ele só redesenhe se as props mudarem. `CartaoLixeira` é `memo`: numa atualização automática, só os cartões cujos dados mudaram são redesenhados (o TanStack mantém a mesma referência dos objetos que não mudaram: "compartilhamento estrutural").

### 12.6 Renderização (como o React decide o que desenhar)

1. O React **renderiza**: chama as funções dos componentes e obtém uma descrição da interface.
2. Compara com a anterior e **atualiza só o que mudou** no navegador.
3. Renderiza de novo quando: um estado muda, as props mudam, ou uma consulta muda de estado.

Dois padrões em `LixeirasPage.tsx`:

- **Renderização condicional** em cascata: `consulta.isPending ? <EsqueletoLixeiras/> : consulta.isError && !lixeiras ? <ErroLixeiras/> : lixeiras.length === 0 ? <SemLixeiras/> : (...a lista...)`. É o modelo "**carregando, erro, vazio, dados**" que toda lista do RenVia segue.
- **Listas com `key`**: `visiveis.map((l) => <CartaoLixeira key={l.id} lixeira={l} ... />)`. A `key` (o `id`, que é único) é como o React reconhece qual item é qual entre uma renderização e outra.

Um detalhe sutil em `components/layout/AppShell.tsx`: `<div key={location.pathname} className="... animate-entrada">`. Trocar a `key` faz o React tratar como **outro** elemento, o que reinicia a animação de entrada a cada troca de página. E em `features/auth/RotaProtegida.tsx`, o estado `ultimoUsuarioId` é ajustado **durante** a renderização (`if (sessao.data && sessao.data.id !== ultimoUsuarioId) setUltimoUsuarioId(...)`), que é o padrão do React para "derivar do que mudou" (o comentário do arquivo explica por que não é um `ref`).

### 12.7 Roteamento

| Recurso do React Router | Exemplo no RenVia |
|---|---|
| `Outlet` | `AppShell` desenha `<Outlet />`: é onde a tela da rota filha aparece |
| `NavLink` | Itens do menu, com `isActive` para destacar a rota atual |
| `Navigate` | Guardas e `InicioDoPapel` redirecionam |
| `useParams` | `DetalheLixeiraPage` lê `:id` |
| `useSearchParams` | Filtros da listagem, do mapa e dos alertas na URL |
| `useNavigate` | Navegar depois de login, logout |
| `lazy` | Telas por chunk (seção 5.3) |

### 12.8 Consulta à API com TanStack Query

Já vista na seção 8: `queryKey`, `queryFn`, `refetchInterval`, invalidação, `isPending`/`isError`/`isFetching`.

### 12.9 Loading e erro

Padrão de todo o app (**Implementado**): enquanto carrega, um **esqueleto** com a forma do conteúdo (`Skeleton`, `EsqueletoLixeiras`, `EsqueletoListaAdm`), nunca um *spinner* solto; em erro, uma `Moldura` com explicação e **"Tentar novamente"** (`ErroLixeiras`, `ErroListaAdm`); sem dados, uma mensagem própria (`SemLixeiras`, `SemResultado`); e, se a falha é numa **atualização** com dado já na tela, mantém-se o dado e avisa-se com um `toast`.

### 12.10 TypeScript

Exemplos reais de recursos que você pode citar:

| Recurso | Exemplo |
|---|---|
| **União de textos** | `type EstadoLixeira = 'normal' \| 'atencao' \| 'critico'` (`api/tipos.ts`): um valor fora disso não compila |
| **`Record`** | `ROTULO_ESTADO: Record<EstadoLixeira, string>`: o compilador exige uma entrada para **cada** estado |
| **Anulável explícito** | `ultima_leitura: UltimaLeituraResumo \| null` obriga a tratar "sem leitura" |
| **Genéricos** | `Segmentado<T extends string>` (o `onChange` recebe exatamente os valores declarados); `buscarTodasPaginas<T>` |
| **Type guard** | `valido<T extends string>(valor, permitidos): T \| null` (`LixeirasPage.tsx`) valida o que vem da URL antes de tratar como tipo; `ehErroApi(erro, ...)` devolve `erro is ErroApi` |
| **`satisfies`** | `PAPEIS_ATRIBUIVEIS = ['admin','operador'] as const satisfies readonly Papel[]` |
| **Props de interface discriminada** | `SeletorLocalizacao` tem `modo: 'edicao' \| 'selecao'` com props diferentes; misturar os dois é erro de **tipo** (`SeletorLocalizacao.tipos.test.tsx`, verificado por `tsc -b`) |

Importante: o TypeScript só vigia o código **em tempo de compilação**. Os dados que chegam da rede não são verificados por ele; por isso os tipos de `api/tipos.ts` são "o que o contrato promete" e os dados externos (`location.state`, parâmetros de URL) são validados à mão (`retorno.ts`, `valido`).

### 12.11 Componente reutilizável com função como filho (`Campo`)

`components/formulario/Campo.tsx` recebe o controle como **função**:

```tsx
<Campo rotulo="Lixeira" obrigatorio erro={erro('lixeira_id')}>
  {(p) => (
    <SelectNativo {...p} value={lixeiraId} onChange={(e) => setLixeiraId(e.target.value)}>
      ...
    </SelectNativo>
  )}
</Campo>
```

O `Campo` gera um `id` (`useId`) e entrega ao controle, via `p`, o `id` e os atributos `aria-invalid` e `aria-describedby`. Assim o rótulo, a dica e a mensagem de erro ficam ligados ao campo para leitores de tela, **sem repetir isso em cada formulário**.

### 12.12 Formulários: validação local × validação do servidor

**Implementado** em todos os formulários (exemplo: `features/lixeiras/admin/FormularioLixeira.tsx` + `validacao.ts`):

- Os campos são **controlados**: o valor vive no estado (`const [v, setV] = useState<ValoresLixeira>(...)`) e cada `Input` recebe `value` e `onChange`. Os valores são **texto** (é o que o input entrega); só na hora de enviar são convertidos em número (`corpoDaLixeira`), porque a API recusa texto onde espera número.
- **Validação local** (`validarLixeira`): é **cortesia**, para dar resposta imediata ("Informe o código"). Espelha as regras do contrato e dos CHECKs do banco, mas **não substitui** o servidor (comentário de `validacao.ts`: "o servidor decide").
- **Validação do servidor**: um 422 volta com `detalhes: { campo: [mensagens] }`; `descreverErro` os organiza em `campos` e o formulário os mostra no campo certo. Combinação usada: `const erro = (campo) => locais[campo] ?? erroDoCampo(acao.erro, campo)` (erro local primeiro, senão o do servidor).
- Erros do servidor em campo que a tela não mostra (`camposSemLugar`) aparecem no banner do topo, **nunca são engolidos**.
- Sem biblioteca de formulário (react-hook-form) e sem biblioteca de esquemas (zod): **Justificativa inferida:** os formulários são poucos e cada validação é uma função pura pequena, testável sem tela. *Trade-off:* mais código repetido; menos dependências.

### 12.13 Testes de interface

Um teste de interface **monta o componente** num ambiente que imita o navegador (jsdom), **age** como um usuário (clica, digita) e **confere o que aparece**, com a rede simulada. Exemplo da ideia (`features/simulacao/Simulacao.test.tsx`): renderiza `SimulacaoPage`, simula as respostas da API, escolhe uma lixeira, clica em "Enviar leitura" e confere que o corpo enviado foi **só** `{ ocupacao_pct }`. Detalhes na seção 15.

### 12.14 Outros hooks que aparecem

| Hook | Onde | Para quê |
|---|---|---|
| `useRef` | `SeletorDeTema.tsx`, `FormularioLixeira.tsx` | Guardar um elemento (para devolver o foco) ou um valor que **não** deve redesenhar |
| `useId` | `Campo.tsx`, `LoginPage.tsx` | Gerar `id` único para ligar rótulo e campo |
| `useCallback` | `api/emissaoDeSegredo.ts`, `useSaudeDosTiles.ts` | Manter a mesma função entre renders |
| `useSyncExternalStore` | `lib/tema.ts`, `lib/tempo.ts` | "Assinar" algo **de fora** do React (o documento, um relógio) |
| `useLayoutEffect` | `InputTelefone.tsx` | Devolver o cursor ao lugar certo antes de pintar |

**Relógio compartilhado** (`lib/tempo.ts`): `useAgora(intervaloMs)` usa `useSyncExternalStore` sobre **um único `setInterval` por cadência**, compartilhado por todos os componentes que mostram "há 12 s". Só esses componentes (as "folhas") redesenham a cada tick; nem a lista nem o gráfico. (Comentário de `PainelHistorico.tsx`: "o relógio vive numa folha: só este texto re-renderiza a cada segundo, nunca o gráfico").

---

## 13. Fluxos passo a passo

### 13.1 Login

Arquivos: `app/rotas.tsx`, `features/auth/RotaProtegida.tsx`, `LoginPage.tsx`, `sessao.ts`, `retorno.ts`, `guardas.tsx`, `api/cliente.ts`, `components/layout/AppShell.tsx`, `navegacao.ts`.

```
Abrir /lixeiras sem sessão
  │
  ├─ RotaProtegida → useSessao() → GET /api/v1/auth/me ........ 401
  │     buscarSessao() transforma 401 em `null` (sem sessão, não é erro)
  │
  ├─ <Navigate to="/login" replace state={{ de: "/lixeiras", usuarioId }}/>
  │
  ▼
LoginPage (formulário controlado: email, senha)
  │  enviar(): preventDefault → validar() local
  │     e-mail obrigatório e com forma de e-mail; senha obrigatória
  │
  ├─ entrar.mutate({ email, password })        useEntrar().mutationFn:
  │     1. renovarCsrf()  → GET /sanctum/csrf-cookie
  │            Laravel grava o cookie XSRF-TOKEN (legível pelo JS)
  │     2. api.post('/api/v1/auth/login', {email, password})
  │            cliente.ts copia XSRF-TOKEN → cabeçalho X-XSRF-TOKEN
  │            Laravel confere credenciais, cria a sessão, devolve
  │            Set-Cookie (renvia-session, HttpOnly) e { "usuario": {...} }
  │
  ├─ useEntrar.onSuccess: apaga do cache tudo que não for a sessão
  │            e grava o usuário em CHAVE_SESSAO
  │
  ├─ LoginPage onSuccess: toast "Olá, <nome>." e
  │     navigate(destinoAposLogin(usuario, estado), { replace: true })
  │
  ▼
Roteador avalia as guardas:
  precisa_trocar_senha? → ExigeSenhaDefinida leva a /primeiro-acesso
  senão → /lixeiras (admin, operador) ou /organizacoes (superadmin)
  AppShell monta o menu de navegacaoPara(usuario.papel)
```

Observações:

- Depois do login, o frontend **não chama** `/auth/me` de novo: o usuário já veio na resposta do login. `/auth/me` roda **ao abrir ou recarregar** o app.
- **Erros do login** (`mensagemDeErro` em `LoginPage.tsx`, por `codigo`): `credenciais_invalidas` → "E-mail ou senha inválidos." (e limpa a senha; a resposta do servidor é a **mesma** para senha errada, e-mail inexistente e usuário inativo, o que evita revelar quais e-mails existem: `CLAUDE.md` §9.1); `limite_excedido` / 429 → "Muitas tentativas de login" com contagem regressiva do `Retry-After` (o botão fica desabilitado); `acesso_negado` → mensagem do servidor (origem fora de `SANCTUM_STATEFUL_DOMAINS`); `csrf_invalido` → "A verificação de segurança expirou"; 422 → erros por campo.
- O login nunca decide o papel: o `papel` vem do servidor em `usuario.papel`.

> **Como estudar.** Leia `LoginPage.tsx` de cima para baixo (a função `enviar` é o coração); depois `useEntrar` em `sessao.ts`. No navegador, abra a aba Rede, faça login e veja a **ordem exata**: `csrf-cookie`, depois `login`. Para explicar ao professor: "o login são duas chamadas: primeiro pego o cookie CSRF, depois envio as credenciais com ele".

### 13.2 Listagem de lixeiras (dashboard)

Arquivos: `features/lixeiras/LixeirasPage.tsx`, `consulta.ts`, `apresentacao.ts`, `componentes/*`, `components/dominio/*`, `api/tipos.ts`.

1. A rota `/lixeiras` carrega o chunk de `LixeirasPage` e, dentro dele, `useLixeiras()` dispara `GET /api/v1/lixeiras?pagina=1&por_pagina=100` (e as páginas seguintes, se houver).
2. Enquanto `isPending`, aparece `EsqueletoLixeiras`. Com erro e sem dados, `ErroLixeiras`. Com lista vazia, `SemLixeiras`.
3. Com dados: `resumir(lixeiras)` (contagens por estado, conectividade e origem) alimenta `ResumoFrota` e `PainelSituacao`; `ordenar(filtrar(...))` produz `visiveis`, mostrados em `CartaoLixeira` (cartões) ou `TabelaLixeiras` (lista).
4. Os filtros (`estado`, `comunicacao`, `origem`, `busca`, `ordem`, `visao`) ficam em `useSearchParams`; cada clique em um filtro chama `definir`, que troca a URL (`replace: true`, sem poluir o histórico).
5. A cada 30 s (aba visível) o TanStack busca de novo; `IndicadorAtualizacao` mostra "Atualizado há 12 s" com um botão "Atualizar agora".
6. Cada cartão tem um `Link` para `/lixeiras/{id}`.

Pontos para defender:
- **Estado ≠ conectividade.** `SeloEstado` (alertas) e `IndicadorConectividade` (`ultimo_contato_em`) são independentes; "em alerta e sem comunicação" ganha destaque (`emAlertaSemComunicacao`).
- **`ultima_leitura: null` → "Sem leitura"**, nunca 0 %.
- **Origem real × simulado** aparece pela **forma** do selo.
- A API devolve o **estado já calculado** (a partir de alertas com histerese; desde a Etapa 34, uma leitura basta para abrir ou fechar); o frontend não deriva estado da ocupação.

### 13.3 Detalhe da lixeira e gráfico de histórico

Arquivos: `lixeiras/detalhe/DetalheLixeiraPage.tsx`, `detalhe/consulta.ts`, `historico/PainelHistorico.tsx`, `historico/leituras.ts`, `historico/serie.ts`, `historico/periodos.ts`, `historico/GraficoOcupacao.tsx`.

1. `DetalheLixeiraPage` valida o `:id` da URL; `useLixeira(id)` pede `GET /api/v1/lixeiras/{id}` (a cada 30 s).
2. O detalhe traz limiares, geometria, instalação ativa, alertas e a última leitura. A página também usa `useAlertasAbertos(lixeira.id)`.
3. `PainelHistorico` (código do gráfico só é baixado aqui, via `React.lazy`) escolhe o **período** (`24h`, `7d`, `31d`, guardado na URL em `?periodo=`).
4. `useHistoricoLeituras` monta a janela `[de, ate)` (`janelaDoPeriodo`, o contrato limita a 31 dias) e lê **página a página** (`paginasDeLeituras`, 500 por página, `ordem=asc`) com `streamedQuery`: o gráfico aparece com a primeira página e **cresce** enquanto as outras chegam, com barra de progresso.
5. `prepararSerie` (`serie.ts`) prepara os pontos **sem inventar dado**:
   - ordena por `medido_em` (desempate por `id`), **nunca por `recebido_em`** (uma leitura retroativa chega com `medido_em` antigo e `id` maior; `CLAUDE.md` §13);
   - se o intervalo entre duas leituras passa de **3 × o intervalo de envio** (`FATOR_LACUNA = 3`, o mesmo fator do offline), insere um ponto nulo que **quebra a linha**: nada de interpolar nem preencher com zero;
   - separa **real** e **simulado** em séries diferentes (a simulada, tracejada), que nunca se ligam.
6. `GraficoOcupacao` (Recharts) desenha área/linha, as faixas dos limiares (vindos da lixeira, **nunca fixos no código**) e uma tabela alternativa acessível ("Ver como tabela", 100 mais recentes). Acima de 300 pontos não há animação de entrada.

**Limitação conhecida:** a lista do período inteiro é carregada no navegador (até 40 páginas de 500, `MAX_PAGINAS_LEITURAS`); suficiente para 31 dias a cada 15 min (~3 mil leituras, 6 páginas).

**Ocupação operacional depois de uma coleta (Etapa 35; substitui a apresentação da Etapa 33).** O Laravel manda `ocupacao_operacional` (`valor_pct`, `base`, `referencia_em`) ao lado de `ultima_leitura`; **nenhuma tela compara a data da medição com a da coleta** nem olha o tipo do dispositivo: `features/lixeiras/ocupacao.ts` só traduz o campo em `VisaoOcupacao` (`medida`, `esvaziada`, `aguardando`, `sem_leitura`), e todas as telas usam essa mesma visão, então listagem, detalhe, mapa e esquema 2D não divergem.

- **Lixeira SIMULADA** (`coleta_simulada`): o valor grande é **0 %**, com o rótulo "Esvaziada por coleta simulada" e, discreto, "Última medição antes da coleta: 98%". O 98 % **não** é mais a ocupação mostrada. O aviso do detalhe (`AvisoOcupacao`) diz que o 0 % é um valor operacional derivado da coleta, **não uma medição do HC-SR04**.
- **Lixeira REAL** (`anterior_a_coleta`): **"Ocupação aguardando confirmação"**, sem número (nem 0 % nem o 98 % antigo), com "Última medição antes da coleta: 98%" ao lado; o aviso explica que os alertas foram encerrados pela coleta e que **Normal** significa só "sem alertas abertos", não esvaziamento confirmado. No mapa o pino mostra "?".
- **Medidor e esquema 2D:** depois da coleta o esquema **não desenha enchimento, feixe nem caixa de distância** (nada é inventado para o 0 %); a última distância medida aparece como texto ("Última distância medida: … mm, antes da coleta"). Fora disso, o esquema é o de sempre.
- **Listagem** (tabela, cartão), **ordenação "Maior ocupação"**, **mapa** (pino, texto acessível, resumo) e o **simulador** usam o valor operacional; a **fila de prioridades** não muda (só tem lixeiras com alerta aberto, e mostra a última medição rotulada como tal). O **cartão "Última leitura"** e o histórico seguem mostrando a medição, com uma nota de que ela é anterior à coleta; o **gráfico** só tem medições (uma nota diz que a coleta e o 0 % operacional não são pontos da série).
- **Painel de coletas:** explica o efeito conforme a origem (simulada → 0 %; real → aguardando) e trata o 422 `sem_medicao_apos_coleta` (2ª coleta real sem medição no meio) com a mensagem "Falta uma nova medição para registrar outra coleta" (limitação provisória do MVP, `CLAUDE.md` §15, item 35).
- Registrar uma coleta invalida `['lixeiras']`, então tudo atualiza sem recarregar. Testes: `ocupacao.test.ts`, `OcupacaoOperacional.test.tsx` (as fixtures de `test/fabricas.ts` espelham a regra do servidor só para os testes), `PainelColetas.test.tsx`, `Simulacao.test.tsx`.

### 13.4 Cadastro de lixeira

Arquivos: `lixeiras/LixeirasPage.tsx` (botão "Nova lixeira", só admin), `lixeiras/admin/FormularioLixeira.tsx`, `modelos.ts`, `validacao.ts`, `intervalo.ts`, `codigoSugerido.ts`, `consulta.ts`, `api/mutacoes.ts`, `api/erros.ts`, `mapa/SeletorLocalizacao.tsx`.

1. O admin clica em **Nova lixeira**; abre-se o `Dialog` com `FormularioLixeira` (recebe `codigosExistentes` da lista já carregada).
2. **Campos visíveis:** Código (já **sugerido**: maior número do prefixo mais usado + 1, só uma sugestão, nunca reserva; `codigoSugerido.ts`), Descrição, **Modelo do recipiente** e **Localização**.
3. **Modelos de recipiente** (`modelos.ts`): Pequeno (260 mm, 10 L), Médio (380 mm, 30 L), Grande (520 mm, 50 L), todos com zona morta de 20 mm, ou **Personalizado**. **Atenção (Decisão documentada, `CLAUDE.md` §16 Etapa 28):** esses valores são **configurações de referência deste projeto** (as mesmas dos perfis do simulador), **não medidas padrão de mercado**; por isso todo rótulo diz "(referência: 260 mm)". O modelo é só uma forma de **preencher** três campos da lixeira (`altura_util_mm`, `zona_morta_mm`, `volume_util_l`); a API continua recebendo os três números, nunca um "modelo". O modelo começa **sem escolha** (nada é decidido em silêncio) e é obrigatório.
4. **Configurações avançadas** (`Recolhivel`, recolhida por padrão): limiares de atenção/crítico (70/90), histerese (5) e **intervalo de envio em minutos** (padrão 15; a tela fala em minutos e o estado guarda segundos: `intervalo.ts`; aceita 0,5 = 30 s e recusa o que não vira segundos inteiros). Abre sozinha se houver erro nela.
5. **Localização opcional** (Etapa 29): "Definir depois" (padrão, envia latitude 0 e longitude 0, a **sentinela** de "sem localização") ou "Definir agora", que troca o conteúdo do **mesmo** diálogo pelo painel do mapa (`SeletorLocalizacao` em `modo: 'selecao'`: devolve a coordenada e **não grava nada**). O Leaflet só é baixado nesse momento (`React.lazy`). O ponto confirmado só existe no estado do formulário até "Criar lixeira".
6. **Validação local** (`validarLixeira`): obrigatórios, inteiros, faixas, relações entre limiares (as dos CHECKs do banco). Se houver erros, nada é enviado.
7. **Envio:** `useCriarLixeira()` → `POST /api/v1/lixeiras` com o corpo montado por `corpoDaLixeira` (**números**, sem `organizacao_id`: a organização é sempre a do admin, derivada da sessão pelo Laravel). Enviar `organizacao_id` seria recusado com 422 (comentário de `admin/consulta.ts`, Etapa 24).
8. **Sucesso:** `useAcaoAdm` invalida `['lixeiras']`; a lista é buscada de novo e a lixeira nova aparece; `toast` "Lixeira criada. Falta instalar um dispositivo...".
9. **Erro:** 422 → mensagens no campo (`erroDoCampo`); 403 → "Seu papel não permite esta ação."; falha de conexão → aviso de que **pode** ter sido criada, e, se a nova tentativa der 422 de código repetido, a dica do campo explica que provavelmente a lixeira já existe.

**Edição (mesmo componente):** parte dos valores **atuais** da lixeira (nunca reaplica Pequeno nem 70/90/5/900), o modelo exibido só é reconhecido se os três valores batem exatamente (`modeloDe`), e o PATCH leva **só o que mudou** (`corpoDaEdicao`). Se a lixeira **já tem leituras**, `altura_util_mm`/`zona_morta_mm` ficam desabilitadas com a explicação do caminho: o backend recusaria com **409 `geometria_com_leituras`** (porque recalcular o histórico exige decisão própria; `CLAUDE.md` §13 e §14). Se o 409 vier mesmo assim (tela desatualizada), a tela trava a geometria e restaura os valores gravados.

### 13.5 Instalação de dispositivo

Conceito (`CLAUDE.md` §10): a **lixeira** é o ativo físico permanente; o **dispositivo** (ESP32 ou simulado) é hardware trocável; a **instalação** registra o vínculo no tempo. As leituras referenciam a instalação.

Arquivos: `instalacoes/FormularioInstalacao.tsx`, `consulta.ts`, `elegibilidade.ts`, `validacao.ts`, `EncerrarInstalacaoDialogo.tsx`; chamado de `DetalheLixeiraPage.tsx` (com `lixeiraId` fixo) e de `DispositivosPage.tsx` (com `dispositivoId` fixo).

1. O admin escolhe "Instalar dispositivo" no detalhe da lixeira ou "Instalar em uma lixeira…" no menu de um dispositivo.
2. O formulário carrega `useLixeiras()` e `useDispositivos()` e mostra dois seletores. O lado já fixado vem preenchido e desabilitado.
3. `elegibilidade.ts`: opções **indisponíveis** ficam na lista, esmaecidas, **com o motivo** ("lixeira desativada", "já tem REN-xxx instalado", "dispositivo já instalado em REN-yyy"). Só entra o que é da **mesma organização** da outra ponta (`daMesmaOrganizacao`): é a regra de aplicação do `CLAUDE.md` §7, que o schema não garante.
4. Campo opcional: **Observação**. **Decisão documentada** (`CLAUDE.md` §16, 16/11/2026): o formulário **não pede peso/calibração**: o MVP mede ocupação (HC-SR04), e a balança é evolução futura; o `POST /instalacoes` leva `dispositivo_id`, `lixeira_id` e, se houver, `observacao`; **nunca** `peso_offset` nem `peso_escala`. O backend segue aceitando calibração (`peso_kg` fica nulo sem ela). **Limitação conhecida:** hoje não existe tela para informar ou corrigir calibração.
5. `validarInstalacao` (cortesia): lixeira e dispositivo escolhidos.
6. `useCriarInstalacao()` → `POST /api/v1/instalacoes`; invalida `['lixeiras']` e `['dispositivos']`; `toast` "Dispositivo instalado. A instalação começa agora."
7. Recusas do servidor: 409 (`lixeira_com_instalacao_ativa`, `dispositivo_com_instalacao_ativa`...) viram orientação em `api/erros.ts`; 422 de id de outra organização é igual ao de inexistente.
8. **Encerrar** (`EncerrarInstalacaoDialogo`): `POST /instalacoes/{id}/encerrar`; depois de encerrada o dispositivo recebe 409 `sem_instalacao_ativa` ao enviar telemetria (comentário de `instalacoes/consulta.ts`: encerre depois que ele descarregar a fila).

### 13.6 Simulador manual

Para que serve: demonstrar o dashboard reagindo sem hardware. **Decisão documentada** (`CLAUDE.md` §13, Etapa 30; `docs/api/contrato-simulacao.md`).

Arquivos: `simulacao/SimulacaoPage.tsx`, `ControleDeOcupacao.tsx`, `SituacaoDosAlertas.tsx`, `consulta.ts`, `ocupacao.ts`.

```
Admin escolhe a lixeira e a ocupação DESEJADA (0 a 100)
  │
  ├─ GET /api/v1/simulacao/lixeiras ............. lista elegível (servidor decide)
  ├─ GET /api/v1/simulacao/lixeiras/{id} ......... detalhe + situação dos alertas (estado e limites)
  │
  ├─ "Enviar leitura" → POST /api/v1/simulacao/lixeiras/{id}/leituras
  │        corpo: SÓ { "ocupacao_pct": 95 }   (cookie de sessão + X-XSRF-TOKEN; SEM token de dispositivo)
  │
  │   Laravel: sessão de admin → papel/organização → SimulacaoManual
  │     converte a ocupação em distância (Lixeira::distanciaPara)
  │     decide sozinho boot_count, sequência, horário, dispositivo, origem
  │     chama o MESMO TelemetriaService de qualquer dispositivo
  │        (validação, derivados, idempotência, AlertaService com histerese e UMA leitura)
  │
  └─ 201 { leitura: {pedida, gravada, distancia_mm, exata}, alertas: {estado, nivel_*: {aberto, limites}} }
        useAcaoAdm invalida ['simulacao'], ['lixeiras'], ['alertas']
        → listagem, detalhe e alertas se atualizam; o resultado e a situação
          dos alertas (já com o efeito da leitura) aparecem na hora
```

O que a tela garante (**Implementado**):

- O corpo enviado é **só** `{ ocupacao_pct }`: o navegador **não escolhe** `boot_count`, `sequencia`, horário, dispositivo nem origem (testado em `Simulacao.test.tsx`).
- A ocupação mostrada como **"Pedida"** nunca é apresentada como estado; o **estado** e a situação dos alertas vêm do Laravel (`alertas.estado`, e o Aberto/Fechado de cada nível).
- **Situação dos alertas (Etapa 34):** **uma leitura válida abre ou fecha o alerta na hora** (`CLAUDE.md` §12.1); a tela mostra o estado e, para Crítico e Atenção, "Aberto/Fechado", "Abre com uma leitura a partir de X %", "Fecha com uma leitura abaixo de Y %" e a explicação da histerese (`SituacaoDosAlertas.tsx`, em texto, sem depender de cor). Tudo vem do Laravel: a tela **nunca** deriva o estado da ocupação pedida. Até a Etapa 33 a tela contava "faltam N leituras seguidas" (debounce de 3); isso acabou.
- **Ocupação aproximada:** se a geometria não permite exatamente aquele percentual (`exata: false`), a tela avisa que o servidor gravou o valor mais próximo possível.
- Dados **simulados** são identificados (selo, aviso, "simulada" no resultado). Sem lixeira elegível: "Não há lixeiras com dispositivos simulados ativos. Cadastre um dispositivo simulado e instale-o em uma lixeira para começar."
- O botão fica desabilitado enquanto envia (uma requisição por clique). Limite do servidor: 20 por minuto por usuário (429 tratado como os demais).
- **Elegibilidade por dado:** só lixeiras da organização do admin com instalação ativa de um dispositivo **simulado** e ativo. Dispositivo `real` nunca é aceito (409 `lixeira_nao_simulada`).
- Histórico longo **não** pede confirmação nem bloqueia: a leitura é sempre **acrescentada**; nada existente é alterado. **Decisão documentada** (`CLAUDE.md` §13: "Sem habilitação por ambiente e sem lista de proteção (decisão definitiva)"). A proteção de uma base que importa é **backup**, não configuração.

**Simulador web e o simulador Python removido (pergunta comum).** O simulador Python foi removido na Etapa 32; a tabela registra a diferença entre os dois para explicar a origem dos dados antigos:

| | Simulador Python (removido) | Simulador manual do dashboard (em uso) |
|---|---|---|
| Quem usa | Equipe, por linha de comando | Admin, no navegador |
| Autenticação | **Token do dispositivo** (`Bearer <id>.<segredo>`) | **Sessão do admin** (cookie + CSRF) |
| Endpoint | `POST /api/v1/telemetria` (lote) | `POST /api/v1/simulacao/lixeiras/{id}/leituras` (uma leitura) |
| O que gera | Séries sintéticas ao longo do tempo: comandos `historico` (dias para trás) e `continuo` (tempo real); envia **dado bruto** (distância), com amostras, mediana e desvio | **Uma** leitura por clique, com a ocupação que o admin pediu (o servidor converte em distância) |
| Horário | Definido pelo simulador (gera séries no tempo) | Do servidor (`medido_em = recebido_em`) |
| `boot_count` | Namespace por campanha (`max(último+1, segundos desde 2026-01-01)`) | Fixo em 2.000.000.000 (`SimulacaoManual::BOOT_COUNT`); convenção provisória registrada em `CLAUDE.md` §11.2 |
| Em comum | Passam pelo **mesmo** `TelemetriaService` e `AlertaService`; ambos geram leituras de dispositivo `simulado`, identificadas como tais no dashboard | |

### 13.7 Mapa, prioridades e ligação indicativa

Arquivos: `mapa/MapaPage.tsx`, `consulta.ts`, `pontos.ts`, `marcador.ts`, `MapaLeaflet.tsx`, `prioridades.ts`, `PrioridadesColeta.tsx`, `ligacao.ts`, `distancia.ts`, `PainelLigacao.tsx`, `localizacao.ts`.

**1. Dados.** `MapaPage` faz **duas** consultas: `useLixeiras()` (a mesma listagem, que já traz `latitude`/`longitude`, estado, ocupação, conectividade e origem) e `useTodosAlertasAbertos()` (todas as páginas de `GET /alertas?situacao=aberto`). Antes (Etapa 25) o mapa fazia uma consulta de detalhe por lixeira para obter coordenadas; desde o ajuste final de 12/11/2026 não faz mais (**Decisão documentada**, `CLAUDE.md` §15, pendências da Etapa 25: de 22 para 2 requisições ao abrir).

**2. Marcadores.** `pinosDe` (`pontos.ts`) transforma a listagem em pinos **só das lixeiras com localização**. O par exato **(0, 0)** é a **sentinela** "localização não cadastrada" (as colunas no banco são NOT NULL): **nunca vira marcador**; a lixeira vai para a lista "Lixeiras sem localização". Cada lixeira tem três situações (`localizada`, `sem_localizacao`, `desconhecida`); a terceira (a resposta não trouxe coordenadas numéricas) **não** é tratada como "sem localização", porque isso afirmaria o que não se verificou. O marcador (`marcador.ts`, `mapa.css`) usa **três linguagens**: forma + cor = estado (círculo, quadrado, octógono), anel sólido ou tracejado = origem (real ou simulado), selinho no canto = conectividade; a ocupação da última medição fica no centro (`–` sem leitura, nunca 0 %); o rótulo completo vai em texto dentro do marcador para leitor de tela ("REN-001 · Crítico · 95 % · Offline · Real").

**3. Fila de prioridades** (`prioridades.ts`, função `montarFila`). **Elegibilidade (inalterada desde a Etapa 25):** só entra quem tem **alerta aberto** de atenção ou crítico; uma entrada por lixeira (crítico e atenção da mesma lixeira viram uma entrada crítica com os dois alertas); alertas resolvidos nunca entram; lixeira cheia **sem alerta aberto** fica de fora. Desde a **Etapa 31** (**Decisão documentada**, `CLAUDE.md` §16), a fila tem **dois grupos**, por **conectividade** (`grupoDe`):

| Grupo | Quem entra | O que a ocupação mostrada significa |
|---|---|---|
| **Precisam de coleta** | Dispositivo **online**: com **comunicação** recente | A última medição conhecida |
| **Precisam de verificação** | Dispositivo **offline**, que **nunca comunicou**, ou sem dispositivo | A **última ocupação registrada**, de antes do silêncio; **nunca** apresentada como medição atual |

Dentro de cada grupo (um comparador só): **maior ocupação** primeiro (sem leitura por último, nunca vira 0 %), depois o alerta aberto mais antigo (`aberto_em`), depois o código (ordem natural: REN-2 antes de REN-10) e por fim o `id`. A **severidade deixou de ser critério de ordem** (continua visível em cada entrada).

> **Comunicação recente × última medição.** "Online" vem de `ultimo_contato_em` (o **relógio do servidor** na última requisição autenticada do dispositivo) e **não** garante que a **última medição** (`medido_em`, o relógio do **dispositivo**) seja recente: um dispositivo pode estar online e a última leitura registrada ser antiga. **Limitação conhecida e decisão da equipe (alternativa A, 18/11/2026; `CLAUDE.md` §16, Etapa 31):** manter a classificação por conectividade, e a tela **diz isso**: "Estar online indica comunicação recente do dispositivo, mas não garante que a última medição seja recente" (descrição do grupo em `PrioridadesColeta.tsx`); o painel da ligação rotula "Última medição", nunca "Recente". Não foi inventado nenhum limite de frescor (como 24 h): a listagem não traz o intervalo de envio, o fator 3× mede contato e não idade da medição, e a estratégia de relógio do ESP32 está em aberto (`CLAUDE.md` §11.3). **Pendência (backend, não implementar antes da decisão):** um critério de frescor de `medido_em` calculado no servidor.

É uma **ordem de leitura**, não uma rota, trajeto, sequência de paradas ou ETA.

**4. Ligação indicativa** (`ligacao.ts`, `distancia.ts`, `PainelLigacao.tsx`, camadas em `MapaLeaflet.tsx`):

1. A pessoa escolhe um **ponto de partida** (botão "Selecionar ponto de partida" e um clique no mapa; alternativa de teclado "Usar o centro do mapa"; `Esc` cancela).
2. Escolhe o **destino**: "Traçar ligação até a mais prioritária" (o primeiro de "Precisam de coleta" ou, sem coleta, o primeiro de "Precisam de verificação", usando a fila **inteira**, sem os filtros da tela) ou "Traçar ligação" em qualquer entrada da fila.
3. `montarLigacao(origem, destino)` só devolve algo com **duas coordenadas válidas**; `distanciaEmLinhaRetaM` aplica a **fórmula de Haversine** (distância sobre a esfera, raio médio da Terra 6.371.008,8 m).
4. `MapaLeaflet` desenha **uma `Polyline` de exatamente dois pontos**: tracejada (`dashArray="10 9"`, roxa com halo branco), com o rótulo "N m em linha reta" (formatado por `formatarDistancia`: metro inteiro abaixo de 1 km, "1,2 km" acima).
5. O aviso **"Ligação indicativa: esta linha mostra a direção até a lixeira, mas não representa um percurso pelas ruas ou caminhos do campus."** aparece **sempre** junto das informações.

> **A linha tracejada é uma LINHA RETA calculada no frontend (Haversine). Não é uma rota de caminhada.** Não há tempo de caminhada, "melhor rota" nem otimização. Tudo vive em `useState` da página: origem e destino **nunca vão ao Laravel**, não são guardados no navegador, e **não há geolocalização** do navegador.

**Por que não há roteamento** (**Decisão documentada**, `CLAUDE.md` §16, Etapa 31, "Por que NÃO há roteamento"): antes de implementar, a equipe investigou e concluiu que a **cobertura dos caminhos internos do campus da FHO no OpenStreetMap é insuficiente**. Medido no OSRM público (perfil a pé, mesmos dados do OSM que o openrouteservice usa; a API autenticada do ORS **não** foi testada), as rotas seguiam só vias de serviço e estacionamentos e deslocavam origem e destino **25 a 38 m** para a via mais próxima (as lixeiras ficam entre edifícios): por exemplo REN-002 → REN-008, 93 m em linha reta, deu 282 m. O resultado seria uma rota **plausível e enganosa**. Alternativas registradas: mapear os caminhos internos no OSM (ou construir um grafo próprio verificado) e só então rotear. **Futuro:** não implementado; exige decisão nova. O arquivo `mapa/ligacao.arquitetura.test.ts` **falha** se alguém introduzir um provedor de rotas, geolocalização, persistência da origem ou rede nesse recorte.

**Detalhes de comportamento** (`CLAUDE.md` §16): o destino é guardado por **id** (o código só é único dentro da organização); se a fila mudar e o destino deixar de ser o mais prioritário, a linha **não salta** para a nova lixeira (o painel diz que já não é o mais prioritário, e recalcular é uma ação explícita); lixeira sem localização: **avisa** e não troca em silêncio por outra; `fitBounds` só roda quando a **geometria** da ligação muda, nunca a cada atualização de 30 s.

**5. Tiles.** O mapa base é o do **OpenStreetMap online** (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`), com a atribuição visível, sem chave de API e sem cache offline. **Limitação conhecida:** depende de internet. Se 4 tiles seguidos falham (`LIMITE_ERROS_DE_TILE`), aparece "Mapa base indisponível" e **tudo mais continua funcionando** (marcadores, filtros, fila); um tile lento não dispara nada.

**6. Papéis.** Admin e operador usam o mapa e a ligação; só o **admin** edita coordenadas (`SeletorLocalizacao` em `modo: 'edicao'`: clique, arraste ou digitação, e **nada é gravado sem "Salvar localização"**; o PATCH leva só `{latitude, longitude}` como números; (0, 0) e mais de 6 casas são recusados, nunca arredondados em silêncio). O superadmin nem monta a página.

> **Como estudar esta parte.** Comece por `prioridades.ts` (comentário de abertura excelente) e `ligacao.ts`; depois `MapaPage.tsx` (veja como as peças se ligam por `useMemo`); por fim `MapaLeaflet.tsx`. Na interface, selecione um ponto de partida, trace a ligação até a mais prioritária e confira o aviso e a distância. Para explicar ao professor: "a fila vem dos alertas abertos, ordenada por ocupação em dois grupos; a linha é só direção e distância em linha reta, porque o OpenStreetMap do campus não tem caminhos suficientes para uma rota honesta".

---

## 14. Decisões arquiteturais

Para cada decisão: o **rótulo** (decisão documentada, com a fonte, ou justificativa inferida), uma **alternativa comum** e o **trade-off**. Onde não há registro de que a equipe discutiu o assunto, o texto diz "justificativa inferida": não afirme uma reunião que não existe.

| # | Decisão | Rótulo e fonte |
|---|---|---|
| 1 | React com SPA | Decisão documentada: stack em `CLAUDE.md` §2 e §16; justificativa de "por quê React" é inferida |
| 2 | TypeScript | Decisão documentada: stack (`CLAUDE.md` §16, `frontend/README.md`); o porquê é inferido |
| 3 | Vite | Decisão documentada (stack); o porquê é inferido |
| 4 | Tailwind 4 + shadcn/ui + Radix | Decisão documentada (`CLAUDE.md` §16: "componentes copiados em `src/components/ui/`") |
| 5 | TanStack Query | Decisão documentada (stack); o porquê é inferido |
| 6 | Leaflet + OpenStreetMap | Decisão documentada (`CLAUDE.md` §16, Etapa 25: sem chave, atribuição visível, sem cache offline) |
| 7 | Recharts, carregado sob demanda | Decisão documentada (`CLAUDE.md` §16, Etapa 22) |
| 8 | Separação `features` / `components` / `api` / `lib` | Decisão documentada (`frontend/README.md`, "Convenção"); o porquê é inferido |
| 9 | Regras em funções puras, fora dos componentes | Justificativa inferida (evidência: `apresentacao.ts`, `regras.ts`, `validacao.ts` e seus testes) |
| 10 | Proteção por papel em duas camadas | Decisão documentada (`CLAUDE.md` §7, §16 Etapa 24; `permissoes.ts`) |
| 11 | Filtrar, buscar e ordenar no navegador | Decisão documentada (`CLAUDE.md` §16, "Listagem", com gatilho) |
| 12 | Atualização por *polling* a cada 30 s | Justificativa inferida (valor em `consulta.ts`) |
| 13 | Segredos de uso único fora do cache | Decisão documentada (`CLAUDE.md` §16, Etapa 24) |
| 14 | Validação local como cortesia | Decisão documentada (comentário de `validacao.ts`) |
| 15 | Ligação em linha reta, sem roteamento | Decisão documentada (`CLAUDE.md` §16, Etapa 31) |
| 16 | Fila de coleta × verificação pela conectividade | Decisão documentada (`CLAUDE.md` §16, Etapa 31, alternativa A) |
| 17 | Tema Claro/Escuro, sem "Sistema" | Decisão documentada (`CLAUDE.md` §16, Etapa 26) |
| 18 | Testes automatizados com Vitest, sem rede e sem banco | Decisão documentada (`vite.config.ts`, `CLAUDE.md` §16, Etapa 22) |
| 19 | Proxy do Vite e sessão por cookie | Decisão documentada (seções 3.3 e 6) |

### 14.1 React e SPA

Uma SPA em React dá uma interface que reage sem recarregar (atualização a cada 30 s, filtros instantâneos, mapa interativo) e separa o frontend do backend, que é uma API REST consumida também por ESP32 e simulador. **Alternativa comum:** páginas renderizadas no servidor (Blade/Livewire no Laravel). *Trade-off:* menos JavaScript e uma pilha só, mas o mapa, o gráfico e a atualização contínua ficariam mais difíceis, e o frontend não poderia ser desenvolvido contra um contrato de API independente. **Custo da escolha:** duas pilhas (PHP e TypeScript) e duas formas de validar dados.

### 14.2 TypeScript

Os tipos de `api/tipos.ts` fazem o compilador exigir o tratamento de `null` e de cada valor de uma união (por exemplo, os três estados). **Alternativa:** JavaScript puro. *Trade-off:* menos configuração, mas erros como `lixeira.ultima_leitura.dispositivo.codigo` com `ultima_leitura` nula só apareceriam em execução, como tela branca. **Limite:** os tipos são manuais; não há geração a partir do contrato.

### 14.3 Vite

Servidor de desenvolvimento rápido, build simples, proxy embutido, e integração com o Vitest (que reaproveita `vite.config.ts`). **Alternativa:** Create React App (descontinuado) ou webpack/Next.js. *Trade-off:* o Next.js traria renderização no servidor e rotas por arquivo, que o projeto não precisa (a API é o Laravel).

### 14.4 Tailwind + shadcn/ui + Radix

Tailwind: estilo ao lado do HTML, sem arquivos CSS por componente e com tokens de tema. shadcn/ui: componentes **copiados** para o projeto, portanto 100 % editáveis (o RenVia os alterou: variante `cta`, remoção de `dark:` conflitantes), com **acessibilidade do Radix** pronta. **Alternativa:** uma biblioteca fechada como Material UI. *Trade-off:* a biblioteca fechada atualiza sozinha, mas cada ajuste de identidade vira briga com o tema dela; com shadcn, **a manutenção do código copiado é da equipe**.

### 14.5 TanStack Query

Cache de dados do servidor, repetição, invalidação, `refetchInterval` e *streaming* de páginas já prontos. **Alternativa:** `useEffect` + `fetch` + `useState` em cada tela, ou Redux. *Trade-off:* a alternativa manual repetiria, em cada tela, o código de carregando/erro/atualização e criaria inconsistências; uma biblioteca de estado global como Redux serve para estado **do cliente**, e quase todo estado do RenVia é **do servidor**. **Limite:** `experimental_streamedQuery` é uma API marcada como experimental.

### 14.6 Leaflet

Mapa de código aberto, sem chave de API, com tiles do OpenStreetMap e atribuição visível. **Alternativa:** Google Maps ou Mapbox. *Trade-off:* mapas pagos têm mais recursos (e dependem de chave e cobrança), enquanto o Leaflet com OSM tem custo zero, mas **depende de internet** para os tiles e a cobertura de caminhos do OSM no campus é limitada (motivo de não haver rota; seção 13.7).

### 14.7 Separação páginas / componentes / API

`features/*` (assuntos do negócio) usam `components/*` (peças compartilhadas) e `api/*` (comunicação). **Regra seguida:** só `api/cliente.ts` chama `fetch`; só `lib/tema.ts` mexe na classe `dark` e no `localStorage` do tema; só `mapa/MapaLeaflet.tsx` e `SeletorLocalizacao.tsx` importam o Leaflet (os dois últimos casos são **travados por testes** de arquitetura, seção 15). **Alternativa:** organizar por tipo (`pages/`, `hooks/`, `services/`) para o projeto todo. *Trade-off:* por tipo é simples no começo, mas tudo que muda junto fica espalhado; por *feature*, tudo de "alertas" está em um lugar.

### 14.8 Reutilização de componentes

`SeloEstado`, `SeloOrigem`, `IndicadorConectividade`, `Campo`, `Moldura`, `ConfirmarDialogo`, `ModalSegredoUnico` são usados por várias telas. Benefício concreto: o **vocabulário visual** (estado, origem, conectividade) muda em um só lugar e os testes de contraste e de arquitetura valem para todos. **Custo:** componentes genéricos precisam de props bem pensadas (veja `Campo` com função como filho).

### 14.9 Proteção de rotas por papel: **esconder botão não é autorização**

O frontend esconde o que o papel não pode usar, **não monta** telas barradas (nenhuma consulta sai) e explica em vez de mostrar uma tela quebrada. **A autoridade é do backend:** middleware de papel, scopes de organização e Policies respondem 403/404 (`CLAUDE.md` §7 e §8). **Por quê duas camadas:** a camada do frontend é **experiência** (não oferecer o que daria erro); a do backend é **segurança** (qualquer pessoa pode chamar a API sem usar a interface, ou alterar o JavaScript no navegador). **Alternativa:** confiar só no frontend (inseguro) ou só no backend (a interface ofereceria botões que sempre dão erro). **Prova de que o frontend não é a barreira:** toda ação trata 403 (`api/erros.ts`).

### 14.10 Testes automatizados

Veja a seção 15. **Alternativa:** testar só manualmente. *Trade-off:* manual detecta o que o autor lembra de olhar; os testes automáticos travam as **regras que falhariam em silêncio** (ordenar por `medido_em`, não mostrar 0 % sem leitura, não vazar segredo para o cache) e as decisões de arquitetura.

> **Como estudar esta parte.** Escolha três decisões da tabela e, para cada uma, abra o arquivo que a prova (por exemplo, para a 9: `features/lixeiras/apresentacao.ts` e `apresentacao.test.ts`). Para explicar ao professor: "para cada tecnologia eu sei dizer o que ela resolve, qual alternativa existia e o que custa".

---

## 15. Estratégia de testes

### 15.1 Ferramentas

**Vitest** (corredor de testes compatível com o Vite), **jsdom** (imita um navegador sem abrir um) e **Testing Library** (`@testing-library/react`: renderiza componentes e consulta o que o usuário veria, por papel e texto, não por detalhes internos). Configuração em `vite.config.ts` (`test`): `environment: 'jsdom'`, `setupFiles`, `include`, `css: false`. Comando: `npm test` (`vitest run`).

**Quantidade:** 59 arquivos de teste (conferido) e **1311** casos, valor registrado em `CLAUDE.md` §16 (Etapa 31); esta documentação **não** rodou os testes.

### 15.2 Infraestrutura (`src/test/`)

| Arquivo | O que oferece |
|---|---|
| `setup.ts` | Fixa o fuso (`TZ = 'America/Sao_Paulo'`) para datas não dependerem da máquina; simula `matchMedia` e `ResizeObserver`; e, a cada teste, restaura mocks, limpa `localStorage`/`sessionStorage`, remove a classe `dark` do `<html>` e apaga o cookie `XSRF-TOKEN` (cada teste começa como a primeira visita) |
| `ambiente.tsx` | `renderizar(elemento, rota, { usuario })` (envolve com cache, rotas e tooltips); `simularRede([...manipuladores])` (**substitui `fetch`** por um roteador de respostas falsas e devolve o registro das requisições); `USUARIOS` (um por papel) |
| `fabricas.ts` | Fábricas de dados no formato dos contratos (`leitura`, `alerta`, `lixeiraResumo`, `lixeiraDetalhe`, `dispositivoAdm`, `organizacao`, `erroApi`, `resposta`, `paginaUnica`...) |
| `contraste.ts` | Utilitários que leem o `index.css` e o código-fonte para os testes de contraste e de arquitetura |

**Garantia (Implementado):** nenhum teste faz requisição de rede de verdade (`fetch` é simulado) e nenhum toca o banco `renvia`.

### 15.3 O que cada categoria prova

| Categoria | Exemplos | O que prova |
|---|---|---|
| **Funções puras** (sem tela) | `mapa/prioridades.test.ts`, `mapa/distancia.test.ts`, `lixeiras/historico/serie.test.ts`, `periodos.test.ts`, `lixeiras/apresentacao.test.ts`, `lixeiras/admin/modelos.test.ts`, `lixeiras/detalhe/geometria2d.test.ts`, `auth/retorno.test.ts`, `lib/telefone.test.ts`, `lib/tempo.test.ts`, `simulacao/progresso.test.ts`, `admin.regras.test.ts` | As regras de negócio do frontend: ordenação por `medido_em`, quebra de linha em lacunas, grupos da fila, Haversine, destino pós-login, regras de papel, validações de formulário |
| **API e infraestrutura** | `api/cliente.test.ts`, `erros.test.ts`, `mutacoes.test.tsx`, `app/query-client.test.ts` | Erro decidido por status e código; 419 renova e repete **uma** vez; 401 zera a sessão; `Retry-After`; ordem papel → validação → 404 → 403 → 409 |
| **Telas com rede simulada** | `alertas/AlertasPage.test.tsx`, `coletas/PainelColetas.test.tsx`, `dispositivos/Dispositivos.test.tsx`, `instalacoes/Instalacoes.test.tsx`, `usuarios/Usuarios.test.tsx`, `organizacoes/Organizacoes.test.tsx`, `simulacao/Simulacao.test.tsx`, `mapa/Mapa.test.tsx`, `mapa/Prioridades.test.tsx`, `mapa/Ligacao.test.tsx`, `lixeiras/admin/FormularioLixeira*.test.tsx` | O comportamento visível: corpo enviado, mensagens, papéis, e **que segredos não vazam** para cache, storage ou URL (token e senha temporária) |
| **Roteador real em memória** | `app/rotas.test.tsx`, `app/trocaDeConta.test.tsx`, `app/tema.integracao.test.tsx` | Usam a **mesma árvore `ROTAS` do app**: superadmin não dispara consulta operacional; senha pendente só vê o primeiro acesso; a conta nova **não herda** a página da anterior; tema em login e shell |
| **Arquitetura** (leem o código-fonte) | `test/tema.arquitetura.test.ts`, `mapa/ligacao.arquitetura.test.ts`, `lib/tema.inicial.test.ts`, `mapa/SeletorLocalizacao.tipos.test.tsx`, `lixeiras/admin/FormularioLixeira.leaflet.test.tsx` | **Decisões que não podem ser desfeitas sem querer**: nenhum `prefers-color-scheme`; nenhuma cor fixa fora dos tokens; só `lib/tema.ts` toca a classe `dark`; nenhum provedor de rotas/geolocalização/persistência na ligação; o Leaflet só é carregado sob demanda; o script do `index.html` concorda com `lib/tema.ts` |
| **Contraste** | `test/contraste.test.ts` | 81 pares de cor (número registrado em `CLAUDE.md` §16) atendem às razões WCAG 2.2 AA em ambos os temas; todo token do claro existe no escuro |

**Exemplo de teste de arquitetura** (`ligacao.arquitetura.test.ts`, trecho simplificado): lê o texto de cada arquivo do mapa e falha se ele contiver `openrouteservice`, `osrm`, `mapbox`, `geolocation`, `localStorage` (nos arquivos da ligação), `useMutation` na página... Isso transforma uma **decisão** ("não há roteamento") em um **teste que falha** se alguém a violar sem nova decisão.

### 15.4 O que os testes não cobrem (**Limitação conhecida**)

- Não há teste de ponta a ponta (navegador real contra backend real): a verificação em navegador foi feita **manualmente**, contra uma cópia isolada do banco, e está relatada em `CLAUDE.md` §16 (por exemplo, Etapas 25 e 31).
- A rede é simulada: os testes provam que o frontend envia e interpreta o **contrato**; que o Laravel de fato responde assim é papel dos testes do backend (`backend/tests`).
- O jsdom não tem layout: responsividade (375/768/desktop) foi verificada à mão.

> **Como estudar esta parte.** Abra `test/ambiente.tsx` e depois `features/simulacao/Simulacao.test.tsx`: é um bom exemplo de teste de tela completo. Depois `mapa/ligacao.arquitetura.test.ts`. Para explicar ao professor: "testamos regras puras com testes rápidos, as telas com rede simulada, e travamos as decisões de arquitetura com testes que leem o código".

---

## 16. Guia dos principais arquivos

| Arquivo | Responsabilidade | Quando estudar |
|---|---|---|
| `frontend/index.html` | Página única; script que aplica o tema antes do React | Ao entender o "sem piscar" do tema |
| `frontend/vite.config.ts` | Plugins, alias `@`, proxy, `strictPort`, Vitest | Ao explicar o proxy e a sessão por cookie |
| `frontend/package.json` | Dependências e scripts | Ao listar a stack |
| `src/main.tsx` | Monta o React com providers | **Primeiro arquivo a abrir** |
| `src/app/rotas.tsx` | Árvore de rotas, chunks `lazy`, guardas | Ao explicar navegação e proteção |
| `src/app/query-client.ts` | Política global de erro e repetição | Ao explicar 401/403/429/5xx |
| `src/api/cliente.ts` | Único `fetch`: CSRF, cookies, `ErroApi` | Ao explicar autenticação e erros |
| `src/api/tipos.ts` | Tipos das respostas (do contrato) | Ao explicar TypeScript e o contrato |
| `src/api/erros.ts` | Tradução de erros em mensagens e campos | Ao explicar 403/404/409/422 |
| `src/api/mutacoes.ts` | `useAcaoAdm` (ação + invalidação) | Ao explicar "invalidar e buscar de novo" |
| `src/api/emissaoDeSegredo.ts` | Ação que devolve segredo sem `useMutation` | Ao explicar token/senha temporária |
| `src/api/paginacao.ts` | Lê todas as páginas de uma lista | Ao explicar listas administrativas |
| `src/features/auth/sessao.ts` | `useSessao`, `useEntrar`, `useSair` | Ao explicar login/logout |
| `src/features/auth/RotaProtegida.tsx` | Sem sessão → login; retorno | Ao explicar proteção de rota |
| `src/features/auth/guardas.tsx` | Primeiro acesso, área institucional | Ao explicar superadmin e senha pendente |
| `src/features/auth/permissoes.ts` | O que cada papel pode **ver/oferecer** | Ao explicar "esconder não é autorizar" |
| `src/features/auth/retorno.ts` | Destino pós-login seguro | Ao explicar redirecionamento |
| `src/features/auth/LoginPage.tsx` | Tela de login | Ao explicar o fluxo 13.1 |
| `src/components/layout/AppShell.tsx` | Sidebar, cabeçalho, `Outlet`, contador | Ao explicar o layout |
| `src/components/layout/navegacao.ts` | Menus por papel | Ao explicar permissões na interface |
| `src/components/dominio/indicadores.tsx` | Selos de estado/origem/conectividade, barra | Ao explicar a linguagem visual |
| `src/components/formulario/Campo.tsx` | Campo com `aria`, `SelectNativo`, `AvisoDeErro` | Ao explicar formulários e acessibilidade |
| `src/components/credencial/ModalSegredoUnico.tsx` | Mostra segredo uma vez | Ao explicar segurança de token/senha |
| `src/lib/tema.ts` | Tema Claro/Escuro | Ao explicar temas |
| `src/lib/tempo.ts` | Datas e relógio compartilhado | Ao explicar "há 12 s" e fuso |
| `src/index.css` | Tailwind, tokens, temas | Ao explicar estilos |
| `src/features/lixeiras/LixeirasPage.tsx` | Listagem com filtros na URL | Fluxo 13.2 |
| `src/features/lixeiras/consulta.ts` | `useLixeiras` (30 s) | Ao explicar TanStack Query |
| `src/features/lixeiras/apresentacao.ts` | Filtrar, ordenar, resumir (puras) | Ao explicar regras sem tela |
| `src/features/lixeiras/detalhe/DetalheLixeiraPage.tsx` | Detalhe e ações do admin | Fluxo 13.3 |
| `src/features/lixeiras/detalhe/geometria2d.ts` | Geometria do esquema 2D | Ao explicar "o desenho só representa" |
| `src/features/lixeiras/historico/serie.ts` | Série do gráfico sem inventar dado | Ao explicar lacunas e `medido_em` |
| `src/features/lixeiras/historico/leituras.ts` | Leitura paginada com `streamedQuery` | Ao explicar o carregamento progressivo |
| `src/features/lixeiras/admin/FormularioLixeira.tsx` | Cadastro/edição de lixeira | Fluxo 13.4 |
| `src/features/lixeiras/admin/modelos.ts` | Modelos de recipiente (referência) | Ao explicar os 3 modelos |
| `src/features/lixeiras/admin/validacao.ts` | Validação local e corpo do POST/PATCH | Ao explicar validação local × servidor |
| `src/features/instalacoes/FormularioInstalacao.tsx` | Instalar dispositivo | Fluxo 13.5 |
| `src/features/instalacoes/elegibilidade.ts` | Quem pode ser instalado em quem | Ao explicar a regra de mesma organização |
| `src/features/alertas/AlertasPage.tsx` | Central de alertas | Ao explicar reconhecer × resolver |
| `src/features/coletas/PainelColetas.tsx` | Coleta manual e histórico | Ao explicar coletas |
| `src/features/dispositivos/DispositivosPage.tsx` | Lista e ações de dispositivos | Ao explicar token e tipos |
| `src/features/usuarios/regras.ts` | O que oferecer em usuários | Ao explicar último admin |
| `src/features/organizacoes/OrganizacoesPage.tsx` | Institucional (superadmin) | Ao explicar administrador inicial |
| `src/features/simulacao/SimulacaoPage.tsx` | Simulador manual | Fluxo 13.6 |
| `src/features/mapa/MapaPage.tsx` | Orquestra o mapa | Fluxo 13.7 |
| `src/features/mapa/prioridades.ts` | Fila em dois grupos | Fluxo 13.7 |
| `src/features/mapa/ligacao.ts`, `distancia.ts` | Ligação indicativa e Haversine | Fluxo 13.7 |
| `src/features/mapa/MapaLeaflet.tsx` | O mapa Leaflet | Ao explicar integração com bibliotecas de fora do React |
| `src/features/mapa/localizacao.ts` | Sentinela (0, 0), faixas, enquadramento | Ao explicar "sem localização" |
| `src/test/ambiente.tsx` | `renderizar`, `simularRede` | Ao explicar testes |
| `src/test/tema.arquitetura.test.ts` | Trava de arquitetura de temas | Ao explicar testes de arquitetura |
| `src/features/mapa/ligacao.arquitetura.test.ts` | Trava "sem roteamento" | Ao defender a decisão da linha reta |

---

## 17. Glossário

| Termo | Significado | Onde aparece |
|---|---|---|
| **SPA** | Aplicação de uma página só: o navegador baixa o app uma vez e o JavaScript troca as "telas" | `index.html` + `main.tsx` |
| **Componente** | Função que recebe *props* e devolve JSX (interface) | `SeloEstado`, `LixeirasPage` |
| **Props** | Dados que um componente recebe de quem o usa; só leitura | `{ estado, className }` em `SeloEstado` |
| **State (estado)** | Dado que o componente lembra; mudar redesenha | `useState` em `LoginPage` |
| **Hook** | Função `useAlgo` que dá recursos do React a um componente ou reaproveita lógica | `useState`, `useQuery`, `useTema` |
| **JSX** | Sintaxe parecida com HTML dentro do JavaScript/TypeScript (arquivos `.tsx`) | todo `.tsx` |
| **Renderização** | O React chamar os componentes para descobrir o que desenhar | seção 12.6 |
| **Efeito (`useEffect`)** | Código que sincroniza o componente com algo de fora (título, timer, teclado) | `lib/titulo.ts` |
| **Memoização (`useMemo`, `memo`)** | Guardar resultado/componente para não refazer à toa | `LixeirasPage`, `CartaoLixeira` |
| **Rota** | Endereço (`/lixeiras/7`) associado a uma tela | `app/rotas.tsx` |
| **Guarda de rota** | Componente que decide o que montar conforme sessão/papel | `guardas.tsx`, `ExigePapel.tsx` |
| **Chunk / lazy** | Pedaço de JavaScript baixado só quando preciso (`import()` + `lazy`) | rotas; Recharts; Leaflet |
| **Query** | Consulta a dados do servidor guardada em cache (TanStack Query) | `useLixeiras` |
| **`queryKey`** | A "etiqueta" de uma query no cache; chaves que começam igual formam famílias | `['lixeiras','detalhe',id]` |
| **Cache** | Cópia local de dados do servidor, que pode ficar velha | `QueryClient` |
| **Invalidar** | Marcar uma cópia como velha para buscar de novo | `useAcaoAdm` |
| **Mutation** | Ação que **altera** dados no servidor (POST/PUT/PATCH) | `useMutation`, `useAcaoAdm` |
| **Polling** | Perguntar ao servidor a cada intervalo (`refetchInterval`) | 30 s nas lixeiras e alertas |
| **Proxy (do Vite)** | O servidor de desenvolvimento repassa `/api` e `/sanctum` ao Laravel, para tudo parecer a mesma origem | `vite.config.ts` |
| **Origem / CORS** | Combinação protocolo+host+porta; CORS é a regra de quando uma origem pode chamar outra | seção 3.3 |
| **Cookie `HttpOnly`** | Cookie que o JavaScript não consegue ler; guarda a sessão | `renvia-session` |
| **CSRF** | Ataque em que outro site usa seu cookie para agir em seu nome; combatido com o cabeçalho `X-XSRF-TOKEN` | `api/cliente.ts` |
| **Sanctum (SPA)** | Parte do Laravel que autentica a SPA por sessão/cookie | backend; `CLAUDE.md` §9.1 |
| **Token de design** | Nome com significado para uma cor/medida (`cromo`, `forte`), em vez do valor | `index.css` |
| **Tema** | Conjunto de valores dos tokens (Claro ou Escuro), escolhido pela classe `dark` | `lib/tema.ts` |
| **Mapper** | Função que monta uma resposta com campos explícitos, sem despejar o objeto inteiro. É um termo do **backend** (`LixeiraJson`, `LeituraJson`, `AlertaJson`); no frontend o equivalente são os **tipos** de `api/tipos.ts`, que declaram só os campos do contrato | `CLAUDE.md` §13 |
| **Sentinela (0, 0)** | Valor especial que significa "localização não cadastrada" | `mapa/localizacao.ts` |
| **Haversine** | Fórmula da distância entre dois pontos sobre uma esfera | `mapa/distancia.ts` |
| **Debounce (do alerta)** | Exigir N=3 leituras seguidas para abrir/fechar um alerta. **Removido na Etapa 34**: hoje uma leitura basta | `CLAUDE.md` §12.1 (histórico) |
| **Histerese** | Limiar de fechamento diferente do de abertura, para evitar "pisca-pisca" | limiares da lixeira |
| **Error boundary** | Componente que captura erro de renderização e mostra uma tela de recuperação | `LimiteDeErro.tsx` |
| **Esqueleto (*skeleton*)** | Formato do conteúdo enquanto carrega | `ui/skeleton.tsx` |
| **Toast** | Aviso temporário no canto da tela | `sonner` |
| **Fábrica de teste** | Função que cria dados falsos no formato do contrato | `test/fabricas.ts` |
| **Mock / rede simulada** | Substituir o `fetch` real por respostas falsas | `simularRede` |

---

## 18. Como estudar cada parte do código

### Trilha sugerida (uma semana)

| Dia | Foco | Abra | Observe na interface | Para explicar ao professor |
|---|---|---|---|---|
| 1 | Visão geral e arranque | `frontend/README.md`, `vite.config.ts`, `src/main.tsx`, `app/rotas.tsx` | O app em `localhost:5173`; o menu muda por papel | "SPA em React, proxy do Vite, rotas por chunk" |
| 2 | Autenticação | `api/cliente.ts`, `features/auth/sessao.ts`, `LoginPage.tsx`, `RotaProtegida.tsx` | Aba Rede no login; cookies | "Cookie `HttpOnly` + CSRF; `/auth/me` ao abrir" |
| 3 | Dados | `features/lixeiras/consulta.ts`, `LixeirasPage.tsx`, `apresentacao.ts`, `api/mutacoes.ts` | Filtros na URL; atualização a cada 30 s | "TanStack Query: chave, invalidação, intervalo" |
| 4 | Domínio visual | `components/dominio/indicadores.tsx`, `DetalheLixeiraPage.tsx`, `historico/serie.ts` | Estado × conectividade × origem; lacunas do gráfico | "Nunca inventar dado; três dimensões independentes" |
| 5 | Formulários e papéis | `FormularioLixeira.tsx`, `validacao.ts`, `permissoes.ts`, `guardas.tsx` | Criar lixeira; entrar como operador e como superadmin | "Validação local é cortesia; esconder não é autorizar" |
| 6 | Mapa e simulador | `prioridades.ts`, `ligacao.ts`, `MapaPage.tsx`, `SimulacaoPage.tsx` | Fila em dois grupos; linha tracejada; enviar 50 → 75 → 95 → 30 % | "Linha reta, não rota; uma leitura muda o alerta, histerese protege" |
| 7 | Testes e temas | `test/ambiente.tsx`, `Simulacao.test.tsx`, `tema.arquitetura.test.ts`, `lib/tema.ts` | Trocar tema; `localStorage` | "Testes travam decisões" |

### Para a apresentação

1. Mostre o fluxo completo: **login → lista → detalhe (gráfico) → mapa → simulador**; no simulador, envie 50 %, 75 %, 95 % e 30 % e mostre o estado mudando a cada leitura (Normal, Atenção, Crítico, Normal), com os limites e a histerese na tela.
2. Mostre dois papéis (admin e operador) para provar que o frontend adapta o que **oferece**.
3. Tenha prontas as respostas das seções 14 e 19 sobre **proxy**, **cookie**, **linha reta** e **"online não garante medição recente"**.
4. Se algo falhar ao vivo, os motivos comuns estão no `README`: abrir em `127.0.0.1` em vez de `localhost`, porta 5173 ocupada, API fora do ar.

---

## 19. Perguntas que o professor pode fazer

**1. Como o React recebe os dados da lixeira?**
Por um *hook* de consulta. `useLixeiras()` (`features/lixeiras/consulta.ts`) usa `useQuery` do TanStack Query com a chave `['lixeiras']`; a função de busca chama `api.get('/api/v1/lixeiras')` (`api/cliente.ts`), que usa `fetch` com o cookie de sessão. O resultado fica em cache e a página recebe `data`, `isPending`, `isError`. Nada é buscado dentro do componente "à mão".

**2. Qual é a diferença entre componente e hook?**
Componente devolve interface (JSX) e é usado como `<SeloEstado />`; hook devolve dados ou funções e reaproveita lógica (`useLixeiras()`, `useTema()`), sem desenhar nada. Exemplos: `SeloEstado` em `components/dominio/indicadores.tsx` × `useTituloPagina` em `lib/titulo.ts`.

**3. Por que o proxy do Vite?**
Para que página e API pareçam a mesma origem: sem CORS e sem a armadilha `localhost` × `127.0.0.1`, que impede o cookie `SameSite=Lax` de ser gravado e faria o login falhar (419/401). `vite.config.ts` repassa `/api` e `/sanctum` a `127.0.0.1:8000`. Só existe em desenvolvimento; em produção alguém precisa fazer o mesmo papel (isso não está implementado nem decidido: limitação conhecida).

**4. Por que a sessão não fica em `localStorage`?**
Porque qualquer script na página lê o `localStorage`; o cookie `HttpOnly` o JavaScript não lê. O Sanctum em modo SPA usa esse cookie (`CLAUDE.md` §9.1), e o app pergunta `/auth/me` ao abrir em vez de acreditar num valor guardado. A única coisa em `localStorage` é a preferência de tema (`renvia:tema`), que não é credencial.

**5. O que acontece quando a sessão expira com o usuário dentro do sistema?**
Qualquer consulta que receba 401 `nao_autenticado` faz `app/query-client.ts` colocar `null` na sessão em cache e mostrar um aviso; a `RotaProtegida` redireciona ao login, guardando a página para voltar **só se for a mesma conta** (`retorno.ts`).

**6. O frontend decide quem pode fazer o quê?**
Só o que **oferecer** (`permissoes.ts`, `navegacao.ts`, `ExigePapel`). Quem **autoriza** é o Laravel (middleware de papel, scopes, Policies). Se um operador chamasse a API direto, receberia 403; e toda ação do frontend trata o 403 (`api/erros.ts`). Esconder botão não é autorização.

**7. Como a plataforma identifica as prioridades de coleta?**
`features/mapa/prioridades.ts`: só entram lixeiras com **alerta aberto** (atenção ou crítico), uma entrada por lixeira, em **dois grupos**: "Precisam de coleta" (dispositivo online) e "Precisam de verificação" (offline, nunca comunicou, sem dispositivo). Em cada grupo, ordem por **maior ocupação**, depois alerta mais antigo, código e `id`. É uma ordem de leitura, não uma rota.

**8. Por que não há rota real no mapa?**
Porque a cobertura dos caminhos internos do campus da FHO no OpenStreetMap é insuficiente: nos testes feitos no OSRM público, as rotas seguiam vias de serviço e estacionamentos e deslocavam os pontos 25 a 38 m (REN-002 → REN-008: 93 m em linha reta, 282 m de "rota"). Seria uma rota plausível e **enganosa**. Por isso há só uma **linha reta tracejada** com a distância por Haversine, e um aviso fixo ("Ligação indicativa..."). `CLAUDE.md` §16, Etapa 31; `ligacao.arquitetura.test.ts` impede a mudança sem decisão nova. Futuro: mapear os caminhos e só então rotear.

**9. Como sabemos, na tela, se uma lixeira é simulada?**
Pelo **selo de origem** (`SeloOrigem`): Real = selo sólido; Simulado = selo **tracejado e hachurado** (forma, não só cor); no mapa, anel sólido × tracejado; no gráfico, série simulada tracejada. A origem vem da API (`origem: 'real' | 'simulado' | 'sem_dispositivo'`, derivada de `dispositivos.tipo`), nunca de prefixo de código.

**10. O que aconteceu com o simulador Python, e como o simulador web funciona?**
O Python (removido na Etapa 32; o histórico que gerou continua no banco) usava o **token do dispositivo** em `POST /api/v1/telemetria` e gerava séries (histórico e contínuo). O web (`features/simulacao/`) usa a **sessão do admin** em `POST /api/v1/simulacao/lixeiras/{id}/leituras`, envia **uma** leitura por clique com a ocupação desejada, e o servidor decide `boot_count`, horário, dispositivo e origem. Os dois passam pelo **mesmo** `TelemetriaService` e `AlertaService`. Tabela na seção 13.6.

**11. Uma leitura de 95 % no simulador abre o alerta na hora?**
Sim, desde a Etapa 34: **uma leitura válida** abre (>= limiar) ou fecha (< limiar − histerese) o alerta, sem debounce (até a Etapa 33 eram 3 leituras seguidas). Entre os dois limites nada muda (histerese). Quem decide é o Laravel; a tela mostra o estado e o Aberto/Fechado que ele devolve, e os limites (`SituacaoDosAlertas.tsx`).

**12. O que significa "online" na fila de coleta? Online garante medição recente?**
Online vem de `ultimo_contato_em` (o relógio do servidor na última requisição do dispositivo): é **comunicação recente**. **Não** garante que a última medição (`medido_em`) seja recente. É uma **limitação conhecida e decisão da equipe** (alternativa A, `CLAUDE.md` §16): a tela avisa ("Estar online indica comunicação recente do dispositivo, mas não garante que a última medição seja recente") e mostra a idade da medição em cada item. Um critério de frescor de `medido_em` depende de definição futura no backend e dos testes com o ESP32 real.

**13. O frontend calcula a ocupação?**
Não. O Laravel calcula e grava `ocupacao_pct` (`CLAUDE.md` §11.4). O frontend mostra o número que vem da API. O esquema 2D da lixeira só **representa** esse número: a altura do preenchimento vem de `ocupacao_pct`, e a distância bruta é exibida como veio, sem mover o desenho (`geometria2d.ts`).

**14. Como o frontend impede mostrar "0 %" quando não há leitura?**
`ultima_leitura` é `... | null` em `api/tipos.ts`; o compilador obriga a tratar o `null`, e as telas mostram "Sem leitura" (e `–` no marcador do mapa). Sem leitura a lixeira entra por último nas ordenações por ocupação.

**15. Como a validação de formulário funciona? Por que validar duas vezes?**
O frontend valida localmente (`validacao.ts`) para dar resposta imediata; o servidor valida sempre, pois é a garantia (o usuário pode burlar o frontend). Um 422 do servidor volta com erros por campo e é mostrado no campo correto (`erroDoCampo`); erros de campos que a tela não tem vão ao banner (`camposSemLugar`), nunca são engolidos.

**16. O que é invalidar o cache e por que não atualizar a tela direto?**
Depois de uma ação, o frontend marca as consultas afetadas como velhas (`invalidateQueries`) e o TanStack busca de novo. Não edita a cópia à mão porque o servidor pode ter feito mais que o pedido (uma coleta **resolve** alertas; um reconhecimento tem regras de data). `api/mutacoes.ts`.

**17. O que é o código `senha_pendente` e por que existe a tela de primeiro acesso?**
Quem cadastra um usuário não escolhe a senha: o Laravel gera uma temporária. Enquanto a conta a usa, qualquer rota fora de `/auth/me`, `/auth/senha`, `/auth/primeiro-acesso` e `/auth/logout` devolve 403 `senha_pendente`. O frontend, pela guarda `ExigeSenhaDefinida`, mostra só `/primeiro-acesso`, que pede apenas a senha nova e a confirmação (a temporária já foi conferida no login). `query-client.ts` também trata o código se ele aparecer durante o uso.

**18. Como o segredo (token do dispositivo, senha temporária) é protegido no frontend?**
Aparece numa resposta **uma vez** e fica só num `useState` local do modal; **não** passa por `useMutation` (o cache de mutações o reteria), nem vai a cache, storage ou URL; Esc e clique fora não fecham o modal (`components/credencial/ModalSegredoUnico.tsx`, `api/emissaoDeSegredo.ts`). Há testes para cada uso.

**19. Por que carregar Recharts e Leaflet "sob demanda"?**
Porque são bibliotecas grandes e a maioria das telas não as usa. Cada tela é um *chunk* (`lazy`); o Recharts só vem com o detalhe da lixeira e o Leaflet com o mapa ou com o seletor de localização. O login não baixa nenhum deles. `app/rotas.tsx`, `PainelHistorico.tsx`.

**20. Como o tema é aplicado e por que não segue o Windows?**
Uma classe `dark` no `<html>` troca variáveis CSS; `lib/tema.ts` é o único código que a controla, e um script no `index.html` a aplica antes do React (sem piscar). Decisão da equipe: só Claro e Escuro, padrão claro, escolha manual salva em `localStorage` (`renvia:tema`). Segui-lo causou, na Etapa 21, campos cinza no login com o Windows em modo escuro.

**21. Como vocês sabem que as regras do frontend continuam valendo?**
Testes automatizados (Vitest; 1311 casos segundo `CLAUDE.md` §16): regras puras, telas com rede simulada, roteador real em memória e testes de **arquitetura** que leem o código e falham se alguém reintroduzir `prefers-color-scheme`, cores fixas, provedores de rota, etc. Limite: não há teste ponta a ponta automatizado.

**22. Por que filtrar e ordenar a lista de lixeiras no navegador?**
A API não tem busca textual e o resumo da frota precisa do conjunto inteiro; com dezenas de lixeiras é uma requisição de até 100 itens. O gatilho para mudar (acima de algumas centenas de lixeiras, passar a usar filtros do servidor) está documentado (`lixeiras/consulta.ts`, `CLAUDE.md` §16).

**23. O que o superadmin vê, e por que não vê lixeiras?**
O superadmin é **institucional**: cadastra organizações e designa o administrador inicial. Não vê dados operacionais (`CLAUDE.md` §8). No frontend, o menu é outro e `SomenteOrganizacional` impede a montagem das telas operacionais (nenhuma consulta sai); no Laravel, o middleware `papel.organizacional` responde 403 e os scopes devolvem nada.

---

## 20. Observações encontradas durante a documentação

Registro factual de pontos vistos ao ler o código. **Nada foi corrigido** (a tarefa era documentar).

1. **Comentário desatualizado em `components/layout/navegacao.ts`:** o item "Simulador" tem o comentário "desabilitado por padrão no servidor, e a tela explica". Desde a simplificação de 16/11/2026 (`CLAUDE.md` §13, "Sem habilitação por ambiente...") o simulador **não** é desabilitado por `.env`; a tela só explica quando não há lixeira elegível.
2. **Comentários `eslint-disable-next-line react-hooks/exhaustive-deps`** em `LixeirasPage.tsx`, `MapaPage.tsx` e `AlertasPage.tsx` (3 ocorrências), mas o linter do projeto é o **oxlint** com apenas duas regras configuradas (`.oxlintrc.json`); essa regra de dependências não está ligada, então os comentários não têm efeito.
3. **Comentário órfão** no fim de `features/lixeiras/LixeirasPage.tsx`: `/** "Atualizado há 12 s", que conta. ... */` sem nenhum componente depois (provável resto de uma extração para `components/dominio/IndicadorAtualizacao.tsx`).
4. **Duplicação:** a função `Atualizacao` em `DetalheLixeiraPage.tsx` repete quase todo o `IndicadorAtualizacao` (a diferença é o ícone de falha); a função `valido(valor, permitidos)` existe em três versões (`LixeirasPage.tsx`, `MapaPage.tsx` e, com parâmetro `padrao`, `AlertasPage.tsx`); a regex de id válido da URL aparece em `DetalheLixeiraPage.tsx` e (como `idDaUrl`) em `MapaPage.tsx`; a coluna de marca de `LoginPage.tsx` e `PrimeiroAcessoPage.tsx` é a mesma marcação copiada.
5. **Dois padrões de mutação:** `useAcaoAdm` (`api/mutacoes.ts`, traduz erro e invalida) é usado nas ações administrativas, mas `useReconhecerAlerta` (`alertas/consulta.ts`), `useRegistrarColeta` (`coletas/consulta.ts`), `useEntrar` e `useSair` usam `useMutation` direto com sua própria invalidação. Não é bug (os casos têm necessidades distintas), mas quem estuda vê duas formas.
6. **`dangerouslySetInnerHTML`** em `features/mapa/Legenda.tsx` (uma ocorrência): injeta o HTML gerado por `htmlDoPino`. É seguro no uso atual (o único texto variável é escapado por `escaparHtml` e a legenda usa código constante "Exemplo"), mas vale saber explicar o porquê (o marcador do Leaflet é HTML fora do React; a legenda reutiliza o mesmo HTML para não divergir do mapa).
7. **README do frontend desatualizado em detalhes:** a árvore de `frontend/README.md` lista `lib/` como "tempo, animação, título" e não menciona `components/formulario`, `components/credencial`, `components/tema`, nem `lib/tema.ts`, `lib/texto.ts`, `lib/telefone.ts`. A estrutura real está na seção 2 deste documento. O título do README ainda diz "Etapa 21".
8. **Contagens:** o pedido desta documentação citava 146 arquivos não-teste e 63 de teste; o conferido por `git ls-files` é **144** arquivos `.ts`/`.tsx` que não são teste e **59** arquivos de teste (coerente com "59 arquivos" de `CLAUDE.md` §16). Os 1311 casos de teste são o valor documentado e **não foram verificados** aqui (a busca textual por `it(`/`test(` acha cerca de 888 declarações literais, porque os testes parametrizados (`it.each`) se expandem em vários casos em tempo de execução).
9. **Dependência `cn`:** o pacote npm `cn` (usado em `lib/utils.ts` e `components/ui/*`) é do repositório do shadcn-ui (`shadcn-ui/cn`, conforme seu `package.json`) e substitui `clsx` + `tailwind-merge`. Não confundir com utilitários homônimos.
10. **`experimental_streamedQuery`** (histórico de leituras) é uma API experimental do TanStack Query: um upgrade da biblioteca pode exigir ajuste em `features/lixeiras/historico/leituras.ts`.
11. **Ponto de partida do mapa por nome da organização** (`mapa/localizacao.ts`, `referenciaInicial`): organizações cujo nome contém "FHO", "Herminio Ometto" ou "Uniararas" abrem o seletor no campus de Araras. É heurística de apresentação, já registrada em `CLAUDE.md` §15 (pendências da Etapa 25); o dado correto seria um campo de coordenada na organização (mudança de schema, não feita).
12. **Produção:** não há, no repositório, configuração de como a SPA seria servida junto da API em produção (o proxy do Vite só existe em desenvolvimento). Registrado como limitação na seção 3.3; não é decisão tomada.
