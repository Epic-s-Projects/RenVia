# RenVia — Frontend (guia prático)

Este guia explica como o frontend do RenVia foi feito. Serve para abrir o VS Code, apontar uma funcionalidade, achar os arquivos e explicar a um professor como ela funciona. Os caminhos são relativos a `frontend/src/`.

**Estado real do projeto (importante ao apresentar):**

- O ESP32 **envia telemetria por HTTP/JSON** (distância, RSSI e temperatura) ao Laravel. O ESP32-001, dispositivo `real` com firmware 0.2.0, está instalado na REN-001, e o dashboard mostra as leituras reais dela. A ocupação em % **não** vem do ESP32: o Laravel calcula e devolve, e o ESP32 a mostra na OLED e acende o LED do estado (detalhes em `docs/arquitetura-firmware.md`).
- A maior parte do histórico do dashboard vem de **dispositivos simulados** (cargas antigas e simulador manual) e é identificada com o selo SIMULADO; não são medições físicas. Só a REN-001 tem dispositivo do tipo real, com selo REAL. A REN-001 também mostra coletas feitas por **cartão RFID** (coluna Origem = RFID).
- Não há aprendizado de máquina, previsão de enchimento nem otimização de rotas. A linha do mapa é uma **ligação ilustrativa em linha reta**, não segue ruas.
- Uma coleta real **não gera medição nova**. Só uma nova leitura do sensor confirma a ocupação depois dela.

Quatro pares que a tela nunca mistura: **última leitura × ocupação operacional**, **ocupação × estado de alerta × conectividade**, **real × simulado**, **permissão no frontend × autorização no Laravel**.

---

## 1. Visão geral

**O que o React faz.** O React é só a **tela**. Ele mostra o que o Laravel responde e envia o que o usuário pede. Quem calcula a ocupação, decide alertas, isola organizações e autoriza ações é o Laravel. O frontend não recalcula nada disso.

**Como recebe os dados.**

1. Toda conversa com o Laravel passa por **um único arquivo**: `api/cliente.ts`. Ele usa o `fetch` do navegador e exporta o objeto `api` com `get`, `post`, `patch` e `put`.
2. Os dados chegam como JSON. Os formatos esperados estão escritos em `api/tipos.ts`, copiados dos contratos da API.
3. A **sessão** é um cookie do navegador, que o JavaScript não consegue ler (`HttpOnly`). O React não guarda senha nem token em lugar nenhum.
4. Nas requisições que alteram dados, o `cliente.ts` manda também o cabeçalho `X-XSRF-TOKEN` (proteção CSRF do Laravel). Se o servidor responder 419, o cliente renova o cookie e tenta de novo uma vez.
5. O **proxy do Vite** (`frontend/vite.config.ts`) repassa `/api` e `/sanctum` para o Laravel (`http://127.0.0.1:8000`). Assim, página e API ficam no mesmo endereço (`http://localhost:5173`) e o cookie funciona sem CORS.

**Caminho completo de uma consulta:**

```
Navegador (React) → fetch /api/v1/... → proxy do Vite → Laravel → PostgreSQL
                                                        ↓
Tela atualizada  ← React guarda a resposta ← JSON ← Laravel
```

**Como saber quando buscar de novo.** Quem cuida disso é o **TanStack Query** (ver glossário). Ele guarda as respostas, refaz a consulta a cada 30 segundos nas telas de monitoramento e quando a aba volta ao foco, e refaz de novo depois de uma ação (criar, reconhecer, coletar). Configuração geral em `app/query-client.ts`.

**Erros em um lugar só.** `app/query-client.ts` trata o que vale para todas as telas: sessão que acabou (volta ao login), senha temporária pendente (vai ao primeiro acesso), 403 (aviso "seu papel não permite") e novas tentativas em falha de rede. A tradução de erros para mensagens fica em `api/erros.ts` (`descreverErro`).

---

## 2. Organização do código

O frontend usa React 19, Vite, TypeScript, Tailwind e componentes shadcn/ui (versões em `frontend/package.json`). A regra é simples: o que é de uma funcionalidade fica na pasta dela; o que várias telas usam fica em `components/`.

```
frontend/src/
├── main.tsx                 ponto de entrada: monta o app, o cache de dados, as rotas e os avisos (toast)
├── index.css                cores e tema (variáveis CSS), clara e escura
├── app/
│   ├── rotas.tsx            lista de telas (rotas) e quais guardas protegem cada uma
│   └── query-client.ts      configuração do TanStack Query e tratamento global de erros
├── api/
│   ├── cliente.ts           único ponto de contato com o Laravel (fetch)
│   ├── tipos.ts             formato dos dados que a API devolve
│   ├── erros.ts             erro da API → mensagem em português
│   ├── mutacoes.ts          useAcaoAdm: ação administrativa que depois refaz as consultas
│   └── paginacao.ts         buscarTodasPaginas: lê todas as páginas de uma lista
├── features/                uma pasta por funcionalidade
│   ├── auth/                login, primeiro acesso, sessão, permissões e guardas
│   ├── lixeiras/            listagem, detalhe, cadastro, histórico (gráfico), esquema 2D
│   ├── alertas/  coletas/  dispositivos/  instalacoes/  usuarios/  organizacoes/
│   ├── simulacao/           simulador manual (só admin)
│   └── mapa/                mapa, prioridades de coleta e ligação ilustrativa
├── components/
│   ├── ui/                  botões, campos, diálogos (shadcn/ui)
│   ├── layout/              AppShell (menu + cabeçalho) e navegacao.ts
│   ├── dominio/             selos de estado/origem, barra de ocupação, tempo relativo
│   ├── formulario/          Campo (rótulo + erro), ConfirmarDialogo, Recolhivel
│   ├── tema/                SeletorDeTema (claro/escuro)
│   └── credencial/          janela de segredo de uso único (token e senha temporária)
└── lib/                     utilitários: tema.ts, tempo.ts, animacao.ts, texto.ts
```

**Como cada feature costuma se dividir** (exemplo em `features/lixeiras/`):

| Peça | Arquivo | Para quê |
|---|---|---|
| Página | `LixeirasPage.tsx` | monta a tela |
| Consulta à API | `consulta.ts` | hook que chama o Laravel (`useLixeiras`) |
| Regras de exibição | `apresentacao.ts` | filtrar, ordenar, contar (funções simples, sem tela) |
| Componentes | `componentes/` | cartão, tabela, painel |
| Formulário | `admin/FormularioLixeira.tsx` | cadastro e edição |

As funções puras (`apresentacao.ts`, `ocupacao.ts`, `prioridades.ts`, `geometria2d.ts`) são fáceis de explicar e de testar, porque só recebem dados e devolvem um resultado.

---

## 3. Funcionalidades na prática

### Login

**O que faz?** Identifica o usuário e leva cada papel à sua tela inicial. Não existe cadastro público: as contas são criadas por um administrador.

**Como funciona?**

1. O usuário digita e-mail e senha em `features/auth/LoginPage.tsx`. A página confere o básico (e-mail com formato válido, senha preenchida) antes de enviar.
2. O hook `useEntrar` (`features/auth/sessao.ts`) pede um cookie CSRF novo e faz `POST /api/v1/auth/login`.
3. O **Laravel** confere a senha no PostgreSQL e cria a sessão (cookie).
4. O React guarda o usuário que veio na resposta no cache (`CHAVE_SESSAO`) e navega para o destino calculado por `destinoAposLogin` (`features/auth/retorno.ts`).
5. Se o login falhar, a tela mostra uma mensagem única (`credenciais_invalidas`), sem dizer se foi o e-mail ou a senha que errou. Muitas tentativas viram aviso com contagem regressiva (429).

**Para onde vai depois de entrar** (`retorno.ts`): conta com senha temporária vai ao **primeiro acesso**; quem tentou abrir uma página protegida volta a ela, desde que o papel dele possa abri-la; o resto vai para a tela inicial do papel (`inicioDoPapel` em `permissoes.ts`: organizações para o superadmin, lixeiras para admin e operador).

**Primeiro acesso.** Conta nova (ou com a senha redefinida por um admin) recebe uma senha temporária. O login funciona, mas `usuario.precisa_trocar_senha` vem `true` e a guarda `ExigeSenhaDefinida` (`features/auth/guardas.tsx`) leva à tela `PrimeiroAcessoPage.tsx` ("Crie sua senha pessoal"). Ali a pessoa informa só a nova senha e a confirmação. Enquanto não trocar, o Laravel também responde 403 `senha_pendente` em qualquer outra rota.

**Quando a página é recarregada.** `features/auth/RotaProtegida.tsx` chama `GET /api/v1/auth/me`. Se o cookie ainda vale, a sessão continua; se não, vai para o login.

**Onde está no código?** `features/auth/` (`LoginPage.tsx`, `sessao.ts`, `retorno.ts`, `RotaProtegida.tsx`, `PrimeiroAcessoPage.tsx`, `senhaPropria.ts`).

**Como demonstrar?** Entrar como admin → cai em Lixeiras. Sair e entrar como superadmin → cai em Organizações. Recarregar a página (F5) mantém a sessão.

**Como explicar ao professor?** "O React envia e-mail e senha ao Laravel. Quem confere é o Laravel, que devolve um cookie de sessão. O React não guarda a senha. Ao recarregar, ele pergunta ao Laravel quem está logado."

### Menu e permissões

**O que faz?** Mostra a cada papel só o que ele pode usar: o **superadmin** administra organizações; o **admin** administra a própria organização; o **operador** monitora.

**Como funciona?**

- **Menu por papel:** `components/layout/navegacao.ts`. Cada item lista os papéis que o veem. A função `navegacaoPara(papel)` filtra. O superadmin recebe um menu só com "Organizações"; admin e operador recebem Lixeiras, Alertas e Mapa; só o admin vê também Dispositivos, Usuários e Simulador.
- **Regras de permissão:** `features/auth/permissoes.ts` (`podeVerOperacao`, `podeAdministrar`, `podeVerDispositivos`...). As telas usam isso para decidir se mostram botões como "Nova lixeira" ou "Editar".
- **Guardas de rota:** `features/auth/guardas.tsx` e `features/auth/ExigePapel.tsx`. Se alguém digitar a URL à mão, a guarda mostra uma explicação em vez da tela, e a tela nem é montada (nenhuma consulta sai).
- A árvore de rotas está em `app/rotas.tsx`.

**Como o operador é bloqueado em Dispositivos:**

1. **Menu:** o item "Dispositivos" tem `papeis: ['admin']` em `navegacao.ts`. O operador não o vê.
2. **URL digitada:** `DispositivosPage.tsx` envolve a tela em `<ExigePapel permite={podeVerDispositivos}>`. O operador vê "Você não tem acesso a esta tela".
3. **Servidor:** mesmo que alguém contorne a tela, o **Laravel responde 403** a quem não é admin. Esse é o bloqueio verdadeiro.

**Ponto-chave:** esconder um botão **não é segurança**. É só cortesia de interface. A autorização real está no Laravel (papel, organização e regras). Por isso `query-client.ts` também trata o 403 vindo de qualquer ação.

**Como demonstrar?** Entrar como operador: o menu não tem Dispositivos nem Usuários. Digitar `/dispositivos` na barra de endereço: aparece a mensagem de acesso negado.

**Como explicar ao professor?** "O menu e os botões mudam conforme o papel, para ficar claro e simples. Mas quem de fato barra é o Laravel: se um operador chamar a API de dispositivos, recebe 403."

### Listagem de lixeiras

**O que faz?** Lista todas as lixeiras da organização, com ocupação, estado, conectividade e origem (real ou simulada), em cartões ou em tabela.

**Como funciona?**

1. A página `features/lixeiras/LixeirasPage.tsx` chama o hook `useLixeiras` (`features/lixeiras/consulta.ts`).
2. O hook faz `GET /api/v1/lixeiras` (todas as páginas, 100 por vez). O Laravel devolve só as lixeiras da organização do usuário, lidas do PostgreSQL.
3. A resposta fica no cache e é renovada a cada 30 segundos (`INTERVALO_ATUALIZACAO_MS`).
4. A tela mostra: `ResumoFrota` (contadores clicáveis), `PainelSituacao` (frase "o que exige atenção agora"), busca, ordenação e os cartões (`componentes/CartaoLixeira.tsx`) ou a tabela (`componentes/TabelaLixeiras.tsx`).

**Filtros na URL.** Estado, comunicação, origem, busca, ordem e visão (cartões/lista) ficam na barra de endereço (`?estado=critico&origem=real`). A página lê com `useSearchParams` e valida cada valor (função `valido`). Por isso recarregar ou copiar o link mantém o recorte. A filtragem e a ordenação acontecem no navegador, em `features/lixeiras/apresentacao.ts` (`filtrar`, `ordenar`, `resumir`), porque a lista inteira já foi carregada.

**Ordem "Prioridade"** (decisão de 28/11/2026): crítico, atenção, normal; dentro do mesmo estado, maior ocupação operacional primeiro (sem valor numérico por último, nunca como 0 %). Só com ocupação igual a lixeira sem comunicação vem antes da online; depois, código em ordem natural e id. A conectividade não supera a ocupação: continua visível no selo Offline e em "Leitura há N dias". A fila de prioridades do mapa tem regra própria (ocupação, alerta aberto mais antigo, código, id).

**Indicadores** (`components/dominio/indicadores.tsx`): `SeloEstado` (Normal/Atenção/Crítico), `SeloOrigem` (REAL com borda sólida; SIMULADO tracejado), `IndicadorConectividade` (Online/Offline), `BarraOcupacao`, `TempoRelativo` ("Leitura há 6 dias").

**Sem leitura nunca é 0 %.** Se não há leitura, o cartão diz "Sem leitura". Se uma coleta real aconteceu depois da última medição, diz "Ocupação aguardando confirmação" (ver a seção do SVG).

**Onde está no código?** `features/lixeiras/` (`LixeirasPage.tsx`, `consulta.ts`, `apresentacao.ts`, `componentes/`).

**Como demonstrar?** Clicar num contador do resumo (ex.: "Críticas") e ver a URL mudar. Digitar parte do código na busca. Alternar Cartões/Lista.

**Como explicar ao professor?** "A tela pede a lista ao Laravel, guarda no cache e renova a cada 30 segundos. Os filtros ficam na URL, então o link já leva ao recorte. O cálculo de ocupação e estado vem pronto do servidor."

### Cadastro de lixeiras

**O que faz?** O admin cadastra uma nova lixeira num formulário em janela (`features/lixeiras/admin/FormularioLixeira.tsx`). O mesmo formulário serve para editar.

**Como funciona?**

1. Na criação, a pessoa informa **código**, **descrição** e o **modelo do recipiente**. O resto tem padrão (limiares 70/90, histerese 5, envio a cada 15 min) dentro de "Configurações avançadas".
2. **Modelo do recipiente** (`admin/modelos.ts`): Pequeno (260 mm, 10 L), Médio (380 mm, 30 L) ou Grande (520 mm, 50 L), todos com zona morta de 20 mm. Ou "Personalizado", para digitar as medidas. Esses números são **referências do projeto**, não medidas de mercado. O modelo é só um atalho para preencher `altura_util_mm`, `zona_morta_mm` e `volume_util_l`: a API continua recebendo os três números.
3. **Código sugerido** (`admin/codigoSugerido.ts`, função `proximoCodigo`): olha os códigos que a lista já carregou, acha o padrão "prefixo + número no fim" (como `REN-020`), escolhe o prefixo mais usado e sugere o **maior número + 1**, mantendo os zeros à esquerda (`REN-021`). Se o código já existir, pula para o próximo livre. Se nenhum código tem esse padrão, não sugere nada. É **só uma sugestão**: o campo continua editável, e o Laravel recusa código repetido (422).
4. **Localização**: duas opções. "Definir depois" (padrão) envia 0,0, que significa "sem localização". "Definir agora" abre o mapa dentro da própria janela para escolher o ponto.
5. **Validação no navegador** (`admin/validacao.ts`): campos obrigatórios, números inteiros, zona morta menor que a altura útil, limiar crítico maior que o de atenção. Serve para avisar rápido; o **Laravel valida de novo** e é quem manda.
6. Ao enviar, o hook `useCriarLixeira` (`admin/consulta.ts`) faz `POST /api/v1/lixeiras`. O Laravel grava no PostgreSQL. A organização é sempre a do admin logado, **nunca** enviada pelo formulário.
7. Depois do sucesso, o React **consulta o Laravel de novo** e a nova lixeira aparece na listagem sem atualizar a página. Isso é feito pelo `useAcaoAdm` (`api/mutacoes.ts`), que invalida as consultas de `['lixeiras']`. Um aviso (toast) confirma.

**Geometria travada.** Se a lixeira já tem leituras, altura útil e zona morta ficam bloqueadas na edição, porque a ocupação gravada em cada leitura foi calculada com elas. O Laravel também recusa (409 `geometria_com_leituras`).

**Onde está no código?** `features/lixeiras/admin/` (`FormularioLixeira.tsx`, `modelos.ts`, `validacao.ts`, `codigoSugerido.ts`, `intervalo.ts`, `consulta.ts`), `components/formulario/Campo.tsx`, `components/formulario/Recolhivel.tsx`.

**Como demonstrar?** Entrar como admin → "Nova lixeira". Ver o código sugerido. Escolher "Pequeno" e criar. A lixeira aparece na lista sem recarregar.

**Como explicar ao professor?** "O formulário guarda os valores num estado do React, valida e envia ao Laravel. Se der certo, o React pede a lista de novo e a lixeira nova aparece. O modelo do recipiente só preenche três números. O código é sugerido, mas quem garante que não repete é o servidor."

### Detalhe da lixeira

**O que faz?** Mostra tudo de uma lixeira em `/lixeiras/:id`. Arquivo principal: `features/lixeiras/detalhe/DetalheLixeiraPage.tsx`.

**Como funciona?** O hook `useLixeira` (`detalhe/consulta.ts`) faz `GET /api/v1/lixeiras/{id}` e renova a cada 30 s. Na situação atual há um bloco de medições recentes (`componentes/MedicoesRecentes.tsx`): **temperatura, Wi-Fi (RSSI) e distância** da última leitura; o que a API não trouxe aparece como "Não enviada", nunca como 0 °C, 0 dBm ou 0 mm. O cartão "Última leitura" (`componentes/Cartoes.tsx`) repete a temperatura. A página mostra, de cima para baixo:

1. **Situação atual:** o `MedidorOcupacao` com a **ocupação operacional** e os limiares marcados; ao lado, o **estado** (Normal/Atenção/Crítico, calculado pelos alertas abertos), a **conectividade** e a **última medição do sensor**. São coisas diferentes e aparecem separadas.
2. **Alertas abertos** da lixeira, com botão de reconhecer. Se houver alerta aberto e o dispositivo estiver offline, aparece uma faixa "Sem comunicação com o dispositivo" avisando que o nível real pode ser maior que o último medido (só no detalhe; as prioridades do mapa não têm mais esse aviso).
3. **Esquema 2D** da lixeira (seção seguinte).
4. **Histórico de ocupação** (gráfico) e **Coletas**.
5. Cartões laterais: última leitura, instalação (dispositivo instalado), geometria e localização.
6. Para admin: editar, desativar, instalar e encerrar instalação, definir localização. O operador não vê esses botões (e o Laravel também o barra).

Se o id não existe **ou é de outra organização**, a tela diz a mesma coisa nos dois casos ("Lixeira não encontrada"), por segurança (o Laravel responde 404 igual nas duas situações).

**Ocupação operacional.** O valor grande da tela vem do campo `ocupacao_operacional`, calculado pelo Laravel. A tradução para a tela está em `features/lixeiras/ocupacao.ts` (`visaoOcupacao`), que devolve um destes casos:

| Caso (`tipo`) | Quando | O que a tela mostra |
|---|---|---|
| `medida` | sem coleta depois da última medição | o número medido pelo sensor |
| `esvaziada` | coleta depois da medição, em lixeira **simulada** | **0 %**, rotulado "Esvaziada por coleta simulada" (não é medição) |
| `aguardando` | coleta depois da medição, em lixeira **real** | "Ocupação aguardando confirmação", sem número |
| `sem_leitura` | nunca houve leitura | "Sem leitura" |

Nos casos `esvaziada` e `aguardando`, a última medição continua visível, como histórico ("Última medição antes da coleta: 98%"). O aviso explicativo é `AvisoOcupacao` (`componentes/OcupacaoOperacional.tsx`). O frontend **não compara datas**: quem decide é o Laravel.

**Onde está no código?** `features/lixeiras/detalhe/` (`DetalheLixeiraPage.tsx`, `consulta.ts`, `componentes/MedidorOcupacao.tsx`, `componentes/Cartoes.tsx`), `features/lixeiras/ocupacao.ts`.

**Como demonstrar?** Abrir uma lixeira simulada, registrar uma coleta e ver "0 % · Esvaziada por coleta simulada". Comparar com uma lixeira de dispositivo do tipo real (a REN-001), onde a mesma coleta deixaria "aguardando confirmação".

**Como explicar ao professor?** "Estado, ocupação e conectividade são três informações independentes. A ocupação que aparece é a que o Laravel considera válida agora: se houve coleta depois da última medição, a tela deixa isso claro em vez de mostrar um número antigo como se fosse atual."

### SVG dinâmico da lixeira (esquema 2D)

**O que faz?** Desenha, em corte lateral, uma lixeira com o sensor HC-SR04 na tampa e o conteúdo subindo conforme a ocupação. Fica na seção "Como a ocupação é medida" do detalhe.

**Ideia central, em uma frase:** o **Laravel calcula** a ocupação; o desenho só **representa** o número recebido. O SVG não mede nada, não calcula volume e não corrige dados. É um **esquema**, não um modelo em escala.

**Antes das contas: como um SVG vira desenho.**

- **Não é uma imagem pronta.** A lixeira não vem de um `.png` nem de um `.svg` salvo no projeto (os únicos arquivos de imagem são os da marca, em `src/assets/marca/`). Ela é **escrita à mão no código**, em `VisualizacaoLixeira.tsx`, e **montada no navegador**.
- **SVG é texto.** Um SVG é uma lista de instruções ("desenhe um retângulo aqui, uma linha ali") com números. O navegador lê o texto e pinta as formas. Por isso é possível gerar o desenho com código e trocar um número para mudar a imagem.
- **O plano de desenho.** `viewBox="0 0 360 279"` cria uma "folha" de 360 por 279 unidades. O ponto (0, 0) é o canto **superior esquerdo**; o `x` cresce para a direita e o `y` cresce **para baixo**. A folha escala sozinha à largura da tela.

**Um trecho real, para a lixeira "Pequeno"** (260 mm de altura útil, 60 % de ocupação). É o que o navegador recebe, com os números já calculados (o código-fonte usa `X_CENTRO - 44` etc. no lugar dos números prontos):

```xml
<path d="M 88 46 L 272 46 L 242 241 L 118 241 Z" fill="none" stroke-width="3" />   <!-- corpo -->
<rect x="136" y="8" width="88" height="30" rx="4" />                               <!-- caixa do sensor -->
<line x1="180" y1="38" x2="180" y2="133" stroke-dasharray="5 4" />                 <!-- feixe -->
<g style="transform: translateY(133px)"> <rect x="0" y="0" width="360" height="203" /> </g>  <!-- material -->
```

- **`<rect>` (retângulo):** `x` e `y` são o canto superior esquerdo; `width` e `height`, o tamanho; `rx`, o arredondamento. A caixa do sensor começa em y = 8 e vai até y = 38, onde fica a face do sensor.
- **`<line>` (linha):** vai de (`x1`, `y1`) a (`x2`, `y2`). `stroke-dasharray="5 4"` faz o **tracejado** (5 de traço, 4 de vazio). O feixe sai do sensor (y = 38) e desce até a superfície (y = 133).
- **`<path>` (forma livre):** é uma sequência de comandos. `M` = ir até um ponto, `L` = traçar uma reta até outro ponto, `Z` = fechar a forma. O corpo é um **trapézio**: topo de 88 a 272 (largura 184), fundo de 118 a 242 (largura 124), por isso é mais largo em cima. A onda do material usa `q` e `t`, que desenham curvas suaves.
- **`<g>` (grupo):** junta formas para movê-las juntas. O material é um retângulo grande dentro de um grupo. `translateY(133px)` o empurra para baixo até a superfície; um recorte (`clipPath`) com o formato do corpo esconde o que passaria para fora da lixeira.

**Como as formas se juntam.** Na ordem de `VisualizacaoLixeira.tsx`, cada uma é pintada por cima da anterior: interior vazio → faixa hachurada da zona morta → **material** → contorno do corpo → tampa → caixa e olhos do sensor → feixe e seta → cotas e textos. Essa ordem é o "empilhamento" do desenho.

**Como o React muda o desenho sem criar outra imagem.** Quando chega uma leitura nova, o React **não gera outro arquivo**: ele executa o componente de novo, e `calcularEsquema` devolve outros números. O React atualiza **só os atributos que mudaram** nos mesmos elementos (por exemplo, `translateY(133px)` vira `translateY(80px)`). O contorno, a tampa e o sensor ficam como estavam.

**Como a porcentagem escolhe a posição.** O material não "cresce": ele **sobe**. A ocupação vira uma fração (60 % = 0,6) e `ySuperficieDe` a transforma num `y` entre o fundo e o limite da zona morta. É esse `y` que vai em `translateY(...)`. A conta está em "Como a porcentagem vira altura", mais abaixo.

**Como o movimento é animado.** São duas animações, ambas de CSS, sem biblioteca: (1) `transition-transform duration-700` faz o grupo do material **deslizar** do `y` antigo ao novo em vez de pular; (2) a onda é um caminho curvo dentro de um grupo com a classe `animate-onda` (`@keyframes onda` em `index.css`), que desliza 60 px na horizontal e recomeça sem emenda. Com `prefers-reduced-motion`, as duas são desligadas.

**Dois arquivos, duas responsabilidades:**

- `features/lixeiras/detalhe/geometria2d.ts` — **onde** cada coisa fica (funções puras, só contas de posição; não desenha nada).
- `features/lixeiras/detalhe/componentes/VisualizacaoLixeira.tsx` — **o desenho** (componente React que escreve as formas do SVG usando essas posições).

Depois disso, as contas abaixo respondem só a uma pergunta: **quais números colocar nesses atributos?**

**Como as posições são calculadas** (`calcularEsquema` em `geometria2d.ts`). Ela recebe `alturaUtilMm`, `zonaMortaMm`, `ocupacaoPct` e `distanciaMm` e devolve um objeto `Esquema` com:

| Campo | Significado |
|---|---|
| `yTopo` | onde o corpo da lixeira começa (constante `Y_CORPO` = 46) |
| `yFundo` | `yTopo + alturaPx`: onde fica o fundo |
| `yZonaMorta` | `yTopo + zonaPx`: o limite da zona morta |
| `ySuperficie` | onde fica a superfície do conteúdo (`null` sem leitura) |
| `fracao` | `ocupacaoPct / 100`, limitada entre 0 e 1 |
| `foraDaFaixa` | `'alem_do_fundo'`, `'na_zona_morta'` ou `null` |
| `valido` | `false` se a altura útil e a zona morta não permitem desenhar |

**Como a porcentagem vira altura.** A superfície anda entre o fundo e o limite da zona morta (função `ySuperficieDe`):

```
ySuperficie = yFundo − fracao × (yFundo − yZonaMorta)
```

Ocupação 0 % deixa a superfície no fundo; 100 % deixa no limite da zona morta (o mesmo ponto em que o sensor já considera a lixeira cheia).

**Como as medidas configuradas mudam o desenho.**

- A altura do desenho é proporcional à `altura_util_mm` (`PX_POR_MM = 0.75`), com limites para não ficar pequeno nem gigante (`ALTURA_PX_MIN = 170`, `ALTURA_PX_MAX = 300`). Uma lixeira de 520 mm fica mais alta no desenho que uma de 260 mm.
- A zona morta é proporcional à `zona_morta_mm`, mas nunca fica mais fina que 14 px nem passa de 40 % do corpo (`ZONA_PX_MIN`, `ZONA_FRACAO_MAX`), para continuar visível em lixeiras altas.
- O corpo é um trapézio: mais largo no topo (`LARGURA_TOPO` = 184) e mais estreito no fundo (`LARGURA_FUNDO` = 124), como a lixeira afunilada. `larguraEm` calcula a largura em cada altura.

**Exemplo numérico.** Lixeira "Pequeno": altura útil 260 mm, zona morta 20 mm, ocupação 60 %.

1. `alturaPx` = 260 × 0,75 = 195 px (dentro dos limites). `zonaPx` = 20/260 × 195 = 15 px.
2. `yTopo` = 46, `yFundo` = 46 + 195 = 241, `yZonaMorta` = 46 + 15 = 61.
3. `ySuperficie` = 241 − 0,6 × (241 − 61) = 241 − 108 = **133**.
4. O sensor mediu, no mundo real, 260 − 0,6 × 240 = **116 mm** até a superfície. Esse número é só exibido: ele **não** posiciona o desenho. Quem posiciona é a ocupação.

**Quais partes são fixas e quais mudam** (`VisualizacaoLixeira.tsx`):

| Elemento | Muda com os dados? |
|---|---|
| Contorno do corpo, tampa, caixa do sensor, rótulo "HC-SR04", "fundo" | Só com a geometria da lixeira (altura útil e zona morta) |
| Faixa hachurada da zona morta e seu rótulo | Só com a geometria |
| Cota "altura útil" | Só com a geometria |
| **Material** (preenchimento, com onda animada) | **Sim**: sobe e desce com a ocupação; a cor segue o **estado** (normal, atenção, crítico) |
| **Feixe** tracejado e seta do sensor até a superfície | **Sim**: acompanha a superfície |
| Caixa "distância medida" e "ocupação %" | **Sim**: números da última leitura |

**Detalhes do preenchimento.** A faixa ondulada é o caminho `ONDA` (em `VisualizacaoLixeira.tsx`). O feixe é a linha do sensor, esticada ou encolhida com `scaleY` para chegar à superfície. As cores são variáveis CSS `--esquema-*` (`index.css`, claras e escuras), por isso o desenho se adapta ao tema sem recalcular.

**Como reage a novas leituras.**

1. A cada 30 segundos (ou após ação do usuário), o TanStack Query refaz `GET /lixeiras/{id}`.
2. Se os dados mudaram, o React renderiza `VisualizacaoLixeira` com a nova lixeira e `calcularEsquema` devolve outras posições.
3. O componente guarda a fração mostrada num estado (`exibida`) e a atualiza com `requestAnimationFrame`. O CSS (`transition-transform duration-700`) anima o movimento. Resultado: o nível **desliza** do valor antigo ao novo, em vez de pular.
4. Se o usuário prefere menos movimento (`prefers-reduced-motion`, lido em `lib/animacao.ts`), a troca é direta, sem animação.

Depois de enviar uma leitura no Simulador, o envio invalida as consultas de lixeiras, e o desenho muda na hora, sem recarregar a página.

**O que muda depois de uma coleta** (a variável `visao` e `depoisDaColeta` no componente):

- **Coleta em lixeira SIMULADA** (`esvaziada`): ocupação operacional **0 %**. O desenho **não** mostra material, feixe nem distância. Aparece "0 % operacional — definido pela coleta simulada". Uma nota explica que o sensor não foi consultado.
- **Coleta em lixeira REAL** (`aguardando`): **sem número**. O desenho mostra "Aguardando confirmação", sem material, sem feixe e sem distância inventados. A nota lembra que uma nova leitura do ESP32 é que confirma.
- Nos dois casos, a **última medição** (inclusive a distância em mm) fica escrita como texto histórico ao lado: "Última distância medida … ANTES da coleta".
- **Sem leitura:** estrutura vazia e o texto "Sem leitura" (nunca 0 %).

**Casos de aviso.**

- Distância fora da faixa útil (maior que a altura útil, ou dentro da zona morta): aparece `fora da faixa útil` e uma nota. O desenho **não é ajustado** para a distância "caber": mostra o que a API calculou (0 % ou 100 %) e a distância exatamente como veio.
- Geometria que não dá para desenhar (zona morta maior ou igual à altura útil): aparece "Geometria insuficiente".

**Acessibilidade.** O SVG tem `<title>` e `<desc>` gerados com os valores, para leitores de tela. A tela diz em texto que a ocupação é estimada pela **altura**, não necessariamente pelo volume, e que a silhueta é simplificada.

**Como demonstrar?** (1) Abrir uma lixeira com dispositivo simulado. (2) Em outra aba, abrir Simulador e enviar 20 %, depois 90 %. (3) Voltar ao detalhe e ver o nível subir e o feixe encurtar. (4) Registrar uma coleta e ver o desenho mudar para o estado "depois da coleta".

**Como explicar ao professor?** "O Laravel manda a ocupação, por exemplo 60 %. O React transforma isso em altura: 0 % é o fundo, 100 % é o limite da zona morta. A função `calcularEsquema` faz a conta; o componente `VisualizacaoLixeira` desenha. O desenho é esquemático: não mede nada, só representa o valor recebido. Quando chega uma leitura nova, o nível desliza para a nova posição."

**Pergunta provável: "Como vocês desenharam essa lixeira? Usaram uma imagem pronta?"**
"Não usamos imagem. A lixeira é um **SVG escrito por nós, em código**, no arquivo `VisualizacaoLixeira.tsx`. SVG é um texto com formas e números: o corpo é um `path` em forma de trapézio, a tampa e a caixa do sensor são `rect`, os dois 'olhos' do HC-SR04 são `circle`, o feixe é uma `line` tracejada e o material é um `rect` recortado pelo formato do corpo (`clipPath`). O navegador lê esse texto e pinta as formas. As posições vêm de `geometria2d.ts` (`calcularEsquema`): 0 % deixa o material no fundo, 100 % no limite da zona morta. Quando chega uma leitura nova, o React só troca o número do `translateY` do material e o CSS faz o nível deslizar. Por isso não precisamos de uma imagem por nível de ocupação."

### Gráfico de histórico

**O que faz?** Mostra a ocupação ao longo de 24 horas, 7 dias ou 31 dias.

**Como funciona?**

1. `features/lixeiras/historico/PainelHistorico.tsx` mostra os botões de período (24 h, 7 d, 31 d). O período escolhido fica na URL (`?periodo=7d`).
2. `historico/leituras.ts` (`useHistoricoLeituras`) pede `GET /api/v1/lixeiras/{id}/leituras` por **páginas de 500**, em ordem do mais antigo ao mais novo. O gráfico já aparece com a primeira página e vai crescendo, com barra de progresso. Trocar de período cancela o que estava carregando.
3. `historico/serie.ts` (`prepararSerie`) prepara os pontos sem inventar dados: ordena por `medido_em` (o momento da medição, não o do recebimento), separa dispositivo real e simulado em linhas diferentes e **quebra a linha** onde houver lacuna maior que 3 vezes o intervalo de envio (`FATOR_LACUNA`). Não liga pontos distantes e não preenche com zero.
4. `historico/GraficoOcupacao.tsx` desenha com o Recharts, com as linhas de limiar (atenção e crítico) da própria lixeira. Simulado é tracejado.
5. No período de 24 h, atualiza sozinho a cada 60 s; em 7 e 31 dias, só sob demanda (botão de atualizar), para não baixar milhares de pontos à toa.

O Recharts é pesado, então só é baixado quando o painel aparece (`lazy` em `PainelHistorico.tsx`). O gráfico mostra **só medições do sensor**: uma coleta não é ponto do gráfico, e uma nota avisa isso.

**Onde está no código?** `features/lixeiras/historico/` (`PainelHistorico.tsx`, `leituras.ts`, `serie.ts`, `periodos.ts`, `GraficoOcupacao.tsx`).

**Como demonstrar?** Trocar entre 24 h, 7 d e 31 d. Procurar uma lacuna: a linha está cortada, não ligada.

**Como explicar ao professor?** "Cada leitura vira um ponto. Se o dispositivo ficou calado por muito tempo, a linha é cortada em vez de ligar dois pontos distantes, porque ligar seria inventar o que aconteceu no intervalo."

### Alertas

**O que faz?** A central de alertas (`features/alertas/AlertasPage.tsx`) lista alertas abertos e já resolvidos, com filtros por situação, severidade, período e lixeira (também na URL).

**Como funciona?**

- `alertas/consulta.ts`: `useAlertas` (lista filtrada, paginada, renovada a cada 30 s) e `useAlertasAbertos` (usado no contador do menu e no detalhe da lixeira).
- Quem **abre e fecha** alertas é o Laravel, quando chegam leituras e coletas (regra de limiares com histerese). O React só exibe.
- **Reconhecer não é resolver.** O botão "Reconhecer" (`alertas/componentes/BotaoReconhecer.tsx`) faz `POST /api/v1/alertas/{id}/reconhecer`, que só registra "eu vi". O alerta continua aberto até a ocupação baixar ou uma coleta ser registrada. Por isso, depois da ação, a tela **não edita** o alerta localmente: refaz a consulta (`invalidateQueries`) e mostra o que o servidor devolveu. A tela mostra "Aberto" e "Reconhecido" como duas informações separadas.

**Como demonstrar?** Reconhecer um alerta aberto e mostrar que ele continua na lista de abertos, agora marcado como reconhecido.

**Como explicar ao professor?** "Reconhecer é só avisar que alguém viu. Quem fecha o alerta é o sistema, quando a ocupação cai ou quando uma coleta é registrada."

### Coletas

**O que faz?** No detalhe da lixeira, qualquer papel pode registrar uma **coleta manual** (esvaziamento) e ver o **histórico de coletas**, que inclui também as feitas por **cartão RFID** no ESP32. Arquivo: `features/coletas/PainelColetas.tsx`.

**Como funciona?**

1. A pessoa informa o horário (ou deixa em branco para "agora") e envia.
2. Se a coleta vai **encerrar alertas abertos**, a tela pede uma confirmação nomeando quantos e quais (`alertasResolvidosPelaColeta`, em `coletas/apresentacao.ts`). Sem alertas a encerrar, vai direto.
3. O hook `useRegistrarColeta` (`coletas/consulta.ts`) faz `POST /api/v1/lixeiras/{id}/coletas`. O Laravel grava a coleta, guarda a ocupação de antes e encerra os alertas abertos até aquele horário.
4. Depois, o React refaz as consultas de lixeiras e alertas. A tela mostra o resultado confirmado pelo servidor (quantos alertas foram resolvidos). Se já existia uma coleta a até 60 s, o servidor responde 200 em vez de 201 e a tela avisa "já estava registrada" (não é erro).
5. Erros previstos têm mensagem própria: sem nenhuma leitura anterior (422 `sem_leitura`) e, em lixeira real, segunda coleta sem nova medição (422 `sem_medicao_apos_coleta`).

**Histórico:** tabela com Data e hora, Operador, Origem (`Manual` ou `RFID`, por `rotuloOrigemColeta`), Ocupação antes e Peso antes, atualizada a cada 10 s (`useColetas`). Uma coleta por RFID não é registrada por esta tela: nasce no Laravel quando o ESP32 envia o evento `rfid_lido` e o cartão pertence a um operador ativo da organização. A tela mostra o **nome do operador**, nunca o número do cartão (o UID não sai da API). Na REN-001 há coletas RFID reais, e o teste de tela (`PainelColetas.test.tsx`) cobre a linha com origem RFID.

**Importante:** a coleta **não cria leitura** nem deixa o dispositivo online. Em lixeira simulada, a ocupação operacional passa a 0 %; em lixeira real, fica "aguardando confirmação".

**Como demonstrar?** Abrir uma lixeira com alerta aberto, registrar coleta, confirmar a janela, e ver: o alerta some dos abertos, a coleta entra no histórico e a ocupação muda para "esvaziada" (simulada).

**Como explicar ao professor?** "A coleta é um registro manual. O Laravel guarda quanto estava ocupada antes e fecha os alertas. A tela só afirma o que o servidor confirmou."

### Simulador manual

**O que faz?** Para testar e demonstrar sem mexer na lixeira física, o admin gera uma leitura simulada pelo dashboard e vê a tela reagir (ocupação, estado, alertas, esquema 2D). Tela: `features/simulacao/SimulacaoPage.tsx`, só para o admin.

**Como funciona?**

1. A tela lista só as lixeiras **elegíveis** (`GET /api/v1/simulacao/lixeiras`): da própria organização, com dispositivo **simulado** e ativo instalado. Lixeira com dispositivo real (como a REN-001) nunca aparece.
2. O admin escolhe a lixeira e a ocupação (`ControleDeOcupacao.tsx`: campo numérico, controle deslizante e atalhos Vazia/Atenção/Crítico/Cheia, baseados nos limiares da lixeira).
3. O botão "Enviar leitura" faz `POST /api/v1/simulacao/lixeiras/{id}/leituras` com **apenas** `{ ocupacao_pct }` (`simulacao/consulta.ts`, `useEnviarLeituraSimulada`). O navegador não escolhe horário, dispositivo, sequência nem origem: o Laravel decide.
4. O Laravel converte a ocupação em distância, grava a leitura **pelo mesmo caminho que a telemetria do dispositivo usa**, avalia os alertas e responde com a leitura gravada e a situação dos alertas.
5. O envio invalida as consultas de simulação, lixeiras e alertas: o dashboard inteiro se atualiza.
6. O resultado mostra "Pedida × Gravada × Distância". Se a geometria não permite o valor exato, aparece "Ocupação aproximada".

A tela deixa claro que são **dados simulados** (faixa tracejada de aviso, selo SIMULADO). Cada leitura é **acrescentada**; nenhuma leitura existente é alterada. Há limite de 20 envios por minuto.

**Como demonstrar?** Simulador → escolher lixeira → "Crítico" → enviar → abrir a lixeira e ver estado, alerta e esquema 2D mudarem.

**Como explicar ao professor?** "O simulador usa o mesmo caminho da telemetria real. A única diferença é quem manda a leitura: um botão no dashboard, em vez do ESP32. Dá para testar alertas, gráficos e mapa sem o hardware."

### Mapa

**O que faz?** Mostra onde estão as lixeiras, com estado, ocupação, conectividade e origem. Página: `features/mapa/MapaPage.tsx`.

**As tecnologias, em linguagem simples.**

- **OpenStreetMap (OSM)** é um projeto colaborativo que reúne **dados geográficos** abertos (ruas, prédios, caminhos), mapeados por voluntários. Dado e imagem são coisas diferentes: os **dados** são coordenadas e atributos (uma linha com o nome "Rua X"); as **imagens do mapa** (os *tiles*) são quadradinhos PNG de 256 px, já desenhados a partir desses dados, que os servidores do OSM entregam por região e nível de zoom (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, em `MapaLeaflet.tsx`). **O RenVia usa só as imagens**: não baixa nem consulta os dados de ruas.
- **Leaflet** é uma biblioteca JavaScript que **monta o mapa interativo no navegador**: pede os tiles certos, encaixa-os como um mosaico, cuida de arrastar e dar zoom, e posiciona marcadores e linhas a partir de latitude e longitude. Ela **não é fonte de mapa**: depende de alguém fornecer os tiles (aqui, o OSM). **react-leaflet** a encaixa em componentes React (`MapContainer`, `TileLayer`, `Marker`, `Polyline`).
- **Como o mapa aparece na tela**, de verdade: (1) ao abrir `/mapa`, o navegador baixa o pacote do Leaflet (sob demanda); (2) `MapContainer` cria o mapa e `TileLayer` pede os tiles do OSM para a região visível; (3) a listagem de lixeiras traz `latitude` e `longitude`; (4) `pinosDe` (`pontos.ts`) escolhe os pontos válidos e `MarcadorDoPino` cria um `Marker` em cada coordenada, com o ícone de `marcador.ts` (um HTML do próprio RenVia, com forma, cor e ocupação); (5) o Leaflet converte cada coordenada em posição na tela e a recalcula ao arrastar ou dar zoom; (6) o clique num marcador seleciona a lixeira, e o clique no mapa (com o modo ativo) escolhe o ponto de partida.

**Por que OpenStreetMap e não Google Maps?** Não é que o Google Maps seja inadequado: é uma ótima opção, e a escolha foi pelo encaixe com um MVP acadêmico. Pontos a conferir na documentação oficial de cada um, porque preços e regras mudam:

| Critério | OpenStreetMap + Leaflet (usado) | Google Maps Platform |
|---|---|---|
| Custo e condições | Software e dados abertos e gratuitos. Os **servidores públicos de tiles** do OSM têm política de uso própria (uso moderado, atribuição visível, sem garantia de disponibilidade) e não servem para tráfego pesado | Exige conta com faturamento e chave de API; cobrança por uso, com cota gratuita que varia (ver a tabela de preços atual) |
| Integração | Sem chave, sem cadastro: o mapa aparece com poucas linhas | Chave, projeto e faturamento antes do primeiro mapa |
| Bibliotecas | Leaflet + react-leaflet (código aberto) | SDK próprio do Google, com bibliotecas React dedicadas |
| Adequação ao MVP | Boa: simples de configurar e de demonstrar, sem custo para o grupo | Também atenderia, com mais passos de configuração |
| Evolução | Dá para trocar o provedor de tiles ou hospedar o próprio, e acrescentar roteamento aberto (ver "Por que a ligação não segue ruas") | Recursos prontos (rotas, busca de endereços, satélite), com custo e termos do Google |

Se um dia trocarmos de provedor, as regras (`prioridades.ts`, `pontos.ts`, `distancia.ts`, `ligacao.ts`) **não dependem do Leaflet**; só `MapaLeaflet.tsx`, `marcador.ts` e `SeletorLocalizacao.tsx` o importam.

**Como funciona?**

1. A página usa **duas consultas**: a listagem de lixeiras (`useLixeiras`) e todos os alertas abertos (`useTodosAlertasAbertos`, em `mapa/consulta.ts`).
2. As **coordenadas vêm da própria listagem** (`latitude` e `longitude` em cada item). `localizacoesDe` (`mapa/consulta.ts`) monta um mapa de id → coordenadas. Não há consulta por lixeira.
3. `mapa/pontos.ts` (`pinosDe`) transforma as lixeiras localizadas em marcadores. `mapa/MapaLeaflet.tsx` desenha com **Leaflet / react-leaflet**, sobre mapa do OpenStreetMap (com a atribuição visível).
4. **Sentinela (0, 0).** O par exato 0,0 significa "localização não cadastrada" (`mapa/localizacao.ts`, `temLocalizacao`). Essas lixeiras não viram marcador: ficam numa lista "Lixeiras sem localização" (`ListaSemLocalizacao.tsx`), com botão "Definir localização" para o admin. Um eixo zero e o outro diferente de zero é localização válida.
5. **Marcador** (`mapa/marcador.ts`): o estado é a **forma** (círculo, quadrado, octógono) e a cor; o número dentro é a ocupação operacional ("?" se aguardando confirmação); a origem é o anel (sólido real, tracejado simulado); a conectividade é um selo pequeno. Nada depende só de cor.
6. Filtros e seleção ficam na URL, como na listagem. O mapa só é baixado nesta tela (Leaflet em pacote separado).
7. **Definir localização** (`mapa/SeletorLocalizacao.tsx`): o admin clica ou arrasta o marcador, ou digita as coordenadas; só grava ao clicar em "Salvar localização" (`PATCH /api/v1/lixeiras/{id}`, com apenas latitude e longitude). A mesma tela serve de painel no cadastro de lixeira.
8. Se o mapa base (tiles) falhar repetidamente, aparece um aviso, mas marcadores e filtros continuam funcionando (`useSaudeDosTiles.ts`).

**Como demonstrar?** Abrir Mapa, clicar num marcador (o resumo aparece), filtrar por "Crítico" e abrir a lista "sem localização".

**Como explicar ao professor?** "O mapa lê as coordenadas da própria lista de lixeiras. Coordenada 0,0 quer dizer 'ainda sem localização', então não vira ponto. O estado é mostrado por forma e cor, para não depender só da cor."

### Prioridades de coleta

**O que faz?** Uma **lista única** que ordena, no painel do mapa, as lixeiras com alerta aberto, da maior para a menor ocupação. Arquivos: `features/mapa/prioridades.ts` (regra) e `features/mapa/PrioridadesColeta.tsx` (tela).

**Como funciona?** A função `montarFila(lixeiras, alertasAbertos)`:

1. **Quem entra:** somente lixeiras com **alerta aberto** de atenção ou crítico, como o Laravel informou. A tela nunca reavalia alerta pela porcentagem (a histerese pode manter um alerta aberto abaixo do limiar). Alertas resolvidos nunca entram.
2. **Sem duplicação:** uma entrada por lixeira. Se ela tem atenção e crítico abertos ao mesmo tempo, aparece uma vez, com prioridade crítica.
3. **Ordem:** (1) maior **ocupação operacional** (`ocupacao_operacional.valor_pct`); sem número (aguardando confirmação, sem leitura) vai para o fim, nunca como 0 %; (2) alerta aberto mais antigo; (3) código (ordem natural, REN-2 antes de REN-10); (4) id.
4. A severidade **não** decide a ordem, mas continua visível no selo.

**Cartão simplificado:** posição, selo de estado, código, selo de origem, ocupação com barra, "Leitura há X", "Alerta há X", conectividade discreta e botões Detalhe, Centralizar e Traçar ligação. Não há mais caixa vermelha de "dispositivo offline". Se a lixeira estiver offline, sem dispositivo ou nunca comunicou, isso aparece apenas na conectividade discreta do cartão e na idade da leitura. A lixeira **continua na lista** (o alerta aberto é o que decide). A lista **não é uma rota**: é só uma ordem de leitura.

Lista vazia: "Nenhuma lixeira precisa de coleta no momento."

**Como demonstrar?** Abrir Mapa → aba Prioridades. Conferir que a lixeira mais cheia está no topo. Enviar 95 % no Simulador a uma lixeira com alerta e ver a posição mudar.

**Como explicar ao professor?** "Só entra quem tem alerta aberto. A ordem é pela ocupação atual válida, da maior para a menor. Não é um roteiro de coleta: é uma lista para o operador decidir por onde começar."

### Ligação ilustrativa

**O que faz?** Desenha uma linha reta tracejada entre um ponto de partida escolhido no mapa e uma lixeira, com a distância em linha reta.

**Como funciona?**

1. O usuário clica em "Selecionar ponto de partida" e clica no mapa (ou usa "Usar o centro do mapa", para teclado).
2. Escolhe o destino em "Traçar ligação" na lista de prioridades, ou "Traçar ligação até a mais prioritária" (a primeira da fila, `destinoPrioritario`).
3. `mapa/ligacao.ts` (`montarLigacao`) junta as duas coordenadas. `mapa/distancia.ts` calcula a distância pela **fórmula de Haversine** (distância sobre a esfera, em metros). `mapa/PainelLigacao.tsx` mostra o resultado e o aviso obrigatório.
4. Tudo fica só na memória do React: nada é enviado ao Laravel nem gravado no navegador.

**Isto NÃO é rota.** A linha não segue ruas nem caminhos, não calcula tempo de caminhada e não indica "melhor caminho". O aviso fixo é: "Ligação indicativa: esta linha mostra a direção até a lixeira, mas não representa um percurso pelas ruas ou caminhos do campus."

**Quatro coisas que parecem uma só.**

| O quê | Como o RenVia faz hoje |
|---|---|
| Desenhar uma linha entre duas coordenadas | Sim. `LinhaIndicativa` (`MapaLeaflet.tsx`) usa um `Polyline` do Leaflet com **dois pontos**: origem e destino (`montarLigacao`, `ligacao.ts`) |
| Calcular a distância em linha reta | Sim. Haversine em `distancia.ts`: só matemática sobre as duas coordenadas, sem consultar nenhum serviço |
| Calcular um percurso por ruas e caminhos | **Não.** Exigiria um serviço de roteamento (abaixo) |
| Desenhar esse percurso, sólido ou tracejado | O estilo é só visual (`dashArray="10 9"` e classes em `mapa.css`). Hoje a linha é tracejada e reta; um percurso real também poderia ser tracejado |

**Por que não seguimos ruas e caminhos? (É possível; só não foi feito no MVP.)**

1. **Ver ruas no mapa não é saber rotear.** O mapa visual (os tiles) é uma **imagem**: o navegador vê o desenho de uma rua, mas não sabe que ela existe, para onde leva, se liga a outra ou se é de mão única. Rotear exige **dados**: a rede de ruas e caminhos como um grafo (trechos, cruzamentos, sentidos).
2. **Mapa visual × serviço de rotas.** O mapa só mostra. Um **serviço de roteamento** recebe origem e destino, procura o melhor caminho nesse grafo e devolve uma **lista de pontos** que formam o percurso (e distância e tempo). Leaflet e OSM-tiles não fazem isso.
3. **O que seria necessário no RenVia:** (a) um motor de rotas, próprio ou de terceiros; (b) dados de caminhos adequados para a área, que o motor usa para calcular; (c) o frontend (ou o Laravel) pedir a rota e receber a lista de pontos; (d) passar essa lista ao mesmo `Polyline` (hoje com 2 pontos, passaria a ter dezenas), com tratamento para falha, limites de uso e privacidade das coordenadas enviadas. O comentário de `ligacao.ts` já prevê isso: a geometria poderia virar uma lista maior.
4. **Existem serviços compatíveis com OpenStreetMap:** OSRM, GraphHopper, Valhalla e openrouteservice usam dados do OSM. Podem ser hospedados por nós ou contratados. Os servidores públicos de demonstração têm política de uso própria e não são pensados para produção.
5. **O Google Maps também faz isso**, com a API de rotas (Routes API), mediante chave e faturamento. Em geral os termos do Google pedem que o resultado seja exibido em mapa do Google, o que mudaria a biblioteca do mapa inteiro. Não testamos a qualidade dos caminhos internos do campus no Google.
6. **A linha pode continuar tracejada** e acompanhar as ruas: só trocamos os 2 pontos pelos pontos que o serviço devolver.
7. **Por que não está no MVP.** O marco do MVP é ver a mudança física da lixeira no dashboard; a ligação é um apoio de leitura. Rotear traria um serviço externo (ou um motor próprio), regras de uso e custo, e um resultado que precisa ser confiável.
8. **A dificuldade extra dentro da FHO.** Um motor só acerta se o grafo tiver os caminhos reais. **Observação do desenvolvimento (17/11/2026), não uma conclusão geral:** num teste pontual com o OSRM público (perfil a pé, dados do OSM), três pares de pontos do campus deram rotas bem mais longas que a linha reta (93 m reto → 282 m; 246 m → 416 m; 202 m → 379 m). As rotas seguiam vias de serviço e estacionamentos, e os pontos eram deslocados 25 a 38 m para a via mais próxima (as lixeiras ficam entre prédios). Na área testada havia pouco caminho de pedestre mapeado. Foram poucos pares, e o openrouteservice **não** foi testado. Para a demonstração, uma rota que parece confiável mas está errada seria pior que uma linha que se declara indicativa. A saída seria mapear melhor os caminhos do campus no OSM (ou montar um grafo próprio verificado) e só então rotear.

**Como explicar ao professor?** "É só uma linha reta com a distância, para dar noção de direção. Não é navegação."

**Pergunta provável: "Por que vocês não fizeram uma rota seguindo os caminhos da faculdade, já que utilizam uma API de mapa?"**
"É possível, mas exige mais do que mostrar o mapa. O que usamos do OpenStreetMap são imagens do mapa; para traçar caminho precisaríamos de um serviço de roteamento (como OSRM ou GraphHopper, ou a API de rotas do Google) e de dados de caminhos bons para o campus. Fizemos um teste pontual com o OSRM e as rotas ficaram bem mais longas que a linha reta e seguiam só vias de serviço e estacionamentos, então um trajeto desenhado pareceria preciso sem ser. Para o MVP, preferimos uma linha reta que se declara indicativa, com a distância calculada por Haversine, e deixamos o roteamento como evolução: mapear os caminhos do campus e integrar um serviço de rotas."

### Componentes visuais, tema e formulários

- **Tema claro e escuro.** Só existem dois, escolhidos no seletor do cabeçalho (`components/tema/SeletorDeTema.tsx`). O RenVia **não** segue o tema do Windows. `lib/tema.ts` coloca ou tira a classe `dark` no `<html>` e grava a escolha em `localStorage` (chave `renvia:tema`, preferência do navegador, não do usuário no banco). Um pequeno script no `index.html` aplica o tema antes de o React carregar, para a tela não piscar. Em `index.css`, `:root` guarda as cores do tema claro e `.dark` as do escuro, como variáveis CSS (`--barra-normal`, `--esquema-*` etc.). Os componentes usam nomes de cor (tokens do Tailwind), nunca cores soltas.
- **Avisos com faixa lateral.** Avisos importantes usam uma borda grossa à esquerda na cor do tipo (atenção, informação). Exemplos: `AvisoOcupacao`, `PainelSituacao`, a nota de geometria travada.
- **Botões:** `components/ui/button.tsx`. A variante `cta` (roxa) é reservada à ação principal (por exemplo "Nova lixeira" e "Enviar leitura").
- **Formulários:** `components/formulario/Campo.tsx` junta rótulo, campo, dica e mensagem de erro, com ligações de acessibilidade. `ConfirmarDialogo.tsx` pede confirmação em ações delicadas; `Recolhivel.tsx` esconde as configurações avançadas.
- **Selos e indicadores compartilhados:** `components/dominio/indicadores.tsx` (`SeloEstado`, `SeloOrigem`, `IndicadorConectividade`, `BarraOcupacao`, `TempoRelativo`). Usados em listagem, detalhe, mapa e prioridades, para o mesmo estado parecer igual em todo lugar.
- **Responsivo:** o layout usa as classes do Tailwind por largura de tela (`sm:`, `md:`, `lg:`), e a tabela de lixeiras vira cartões no celular.
- **Avisos rápidos (toast):** biblioteca `sonner`, montada em `main.tsx`.

---

## 4. Fluxos completos

Legenda: **[F]** frontend (React) · **[B]** backend (Laravel) · **[D]** banco (PostgreSQL).

### Fluxo 1 — Cadastrar uma lixeira

1. **[F]** Admin clica em "Nova lixeira". `FormularioLixeira` abre, com código sugerido por `proximoCodigo`.
2. **[F]** Preenche descrição, escolhe o modelo e clica em "Criar lixeira". `validarLixeira` confere os campos.
3. **[F]** `useCriarLixeira` envia `POST /api/v1/lixeiras` pelo `api` (cliente único, com o cabeçalho CSRF).
4. **[B]** O Laravel confere o papel (só admin), valida os dados de novo e usa a organização do usuário logado.
5. **[D]** A lixeira é gravada. Se o código já existe, o banco/Laravel recusam (422).
6. **[B→F]** O Laravel responde com a lixeira criada (ou o erro, que aparece no campo certo).
7. **[F]** `useAcaoAdm` invalida `['lixeiras']`; o React busca a lista de novo; o toast "Lixeira criada" aparece e a lixeira surge na listagem sem recarregar.

### Fluxo 2 — Abrir o detalhe e ver ocupação e SVG

1. **[F]** Clique no cartão: o React Router abre `/lixeiras/12` e carrega a tela em pacote separado.
2. **[F]** `useLixeira(12)` faz `GET /api/v1/lixeiras/12`.
3. **[B]** O Laravel busca só entre as lixeiras da organização do usuário. Se for de outra, responde 404.
4. **[D]** Lê lixeira, instalação ativa, última leitura, alertas abertos e coletas; **[B]** calcula estado, conectividade e `ocupacao_operacional`.
5. **[F]** `visaoOcupacao` traduz o campo; `MedidorOcupacao` mostra o número; `VisualizacaoLixeira` chama `calcularEsquema` e desenha o SVG.
6. **[F]** A cada 30 s a consulta se repete. Se a ocupação mudou, o nível desliza para a nova altura.

### Fluxo 3 — Enviar leitura pelo simulador e ver o alerta

1. **[F]** Admin abre Simulador, escolhe a lixeira e define 95 %.
2. **[F]** `useEnviarLeituraSimulada` faz `POST /api/v1/simulacao/lixeiras/{id}/leituras` com `{ ocupacao_pct: 95 }`.
3. **[B]** O Laravel confere elegibilidade (dispositivo simulado e ativo), converte a ocupação em distância, define horário e sequência e entrega a leitura ao mesmo serviço de telemetria do dispositivo.
4. **[D]** A leitura é gravada. O serviço de alertas avalia: 95 % ≥ limiar crítico, então abre alerta (e o de atenção, se ainda não existir).
5. **[B→F]** Responde com a leitura gravada e a situação dos alertas.
6. **[F]** O envio invalida simulação, lixeiras e alertas. O contador de alertas do menu sobe, o cartão da lixeira fica Crítico, o esquema 2D mostra o nível alto e a lixeira entra no topo das prioridades do mapa.

### Fluxo 4 — Registrar uma coleta

1. **[F]** No detalhe da lixeira, o usuário registra a coleta (horário opcional). Se há alertas abertos, `PainelColetas` pede confirmação.
2. **[F]** `useRegistrarColeta` faz `POST /api/v1/lixeiras/{id}/coletas`.
3. **[B]** O Laravel busca a última ocupação, grava a coleta com "ocupação antes" e resolve os alertas abertos até aquele horário (motivo "coleta"). Sem leitura anterior, responde 422.
4. **[D]** Nova linha em coletas; alertas marcados como resolvidos.
5. **[F]** O React refaz lixeiras e alertas. Alertas somem dos abertos; o histórico de coletas ganha a linha nova.
6. **[F]** Em lixeira **simulada**, a ocupação operacional vira 0 % ("Esvaziada por coleta simulada"). Em lixeira **real**, vira "aguardando confirmação" até o ESP32 medir de novo. Em nenhum dos dois casos nasce uma leitura.

---

## 5. Perguntas prováveis dos professores

**1. Como vocês fizeram essa tela?**
"Cada funcionalidade tem uma pasta em `features/`. A página (`...Page.tsx`) monta a tela, um arquivo `consulta.ts` busca os dados no Laravel e os componentes mostram. As regras de exibição ficam em funções simples, separadas da tela."

**2. Como funciona esse formulário?**
"O formulário guarda o que a pessoa digita num estado do React. Ao enviar, valida no navegador (para avisar rápido) e manda ao Laravel, que valida de novo e decide. Se o servidor recusar, a mensagem aparece no campo certo. Exemplo: `features/lixeiras/admin/FormularioLixeira.tsx` e `validacao.ts`."

**3. Como a listagem recebe as lixeiras?**
"A página chama o hook `useLixeiras`, que faz `GET /api/v1/lixeiras` pelo cliente único `api/cliente.ts`. O Laravel devolve só as lixeiras da organização do usuário. O resultado fica no cache do TanStack Query e é renovado a cada 30 segundos."

**4. Como a ocupação muda o SVG?**
"O Laravel manda a ocupação, por exemplo 60 %. A função `calcularEsquema` (`geometria2d.ts`) transforma isso numa posição: 0 % é o fundo e 100 % é o limite da zona morta. O componente `VisualizacaoLixeira.tsx` desenha o material nessa altura e anima a mudança. O desenho só representa o valor: não mede nem calcula volume."

**5. Como o gráfico é atualizado?**
"O hook `useHistoricoLeituras` busca as leituras do período em páginas e se renova sozinho a cada minuto no período de 24 h. Nos períodos maiores, só quando o usuário pede. Onde houve lacuna grande, a linha é cortada (`serie.ts`), para não inventar dados."

**6. Como o mapa encontra as coordenadas?**
"As coordenadas vêm na própria listagem de lixeiras (`latitude` e `longitude`). `localizacoesDe` monta o mapa de ids e `pinosDe` cria os marcadores. Coordenada 0,0 significa 'sem localização' e vai para uma lista à parte."

**7. Como os filtros funcionam?**
"Ficam na URL (`?estado=critico&origem=real`). A página lê com `useSearchParams` e aplica `filtrar` e `ordenar` (`apresentacao.ts`) sobre a lista já carregada. Assim, recarregar ou copiar o link mantém o filtro."

**8. Como o React sabe quando buscar novos dados?**
"O TanStack Query refaz a consulta a cada 30 segundos, quando a aba volta ao foco e depois de ações como criar lixeira, reconhecer alerta ou registrar coleta (ele marca as consultas afetadas como desatualizadas). Não usamos WebSocket: é uma consulta periódica."

**9. Como o operador é bloqueado em Dispositivos?**
"Em três camadas. O menu não mostra o item (`navegacao.ts`). Se ele digitar a URL, `ExigePapel` mostra 'sem acesso'. E, principalmente, o Laravel responde 403 a quem não é admin. As duas primeiras são conforto de interface; a terceira é a segurança real."

**10. Como funciona o tema escuro?**
"O seletor chama `definirTema` (`lib/tema.ts`), que põe a classe `dark` no `<html>` e salva a escolha no navegador. Em `index.css`, as cores são variáveis: `:root` tem as do tema claro e `.dark` as do escuro. Os componentes usam essas variáveis, então tudo troca junto, inclusive o SVG da lixeira."

**11. Os dados do dashboard são reais?**
"A REN-001 tem um ESP32 real enviando leituras, e o selo REAL a distingue das demais, que são simuladas e têm o selo SIMULADO. A ocupação em % é calculada pelo Laravel, não pelo ESP32. A arquitetura é a mesma para os dois: o simulador manual entra pelo mesmo caminho da telemetria."

**12. O que acontece depois de uma coleta?**
"A coleta fecha os alertas e a ocupação operacional é recalculada pelo Laravel. Em lixeira simulada vira 0 %; em lixeira real fica 'aguardando confirmação', porque coleta não é medição. Só uma nova leitura do sensor confirma o nível."

**13. A linha do mapa é uma rota?**
"Não. É uma linha reta com a distância (fórmula de Haversine) para dar noção de direção. Não segue ruas e não calcula tempo. Rota de verdade é possível, mas exige um serviço de roteamento e bons dados de caminhos; num teste pontual com o OSRM os caminhos do campus deram trajetos pouco confiáveis, então ficou como evolução (detalhes em 'Ligação ilustrativa')."

**14. Como a sessão é mantida? Onde fica a senha?**
"A sessão é um cookie que o JavaScript não consegue ler. O React não guarda senha nem token. Ao abrir ou recarregar, ele pergunta ao Laravel em `/auth/me` quem está logado."

---

## 6. Glossário

- **React:** biblioteca para montar telas a partir de pequenos pedaços chamados componentes.
- **Componente:** função que devolve um pedaço de tela. Ex.: `CartaoLixeira`.
- **Props:** dados que um componente recebe de quem o usa (como parâmetros de função). Ex.: o cartão recebe `lixeira`.
- **State (estado):** dado que o componente guarda e que, ao mudar, atualiza a tela. Ex.: o texto digitado num campo.
- **Hook:** função do React (nome começa com `use`) que dá um poder ao componente. Ex.: `useState`, `useEffect`, `useLixeiras`.
- **useState:** hook que cria um estado e a função para alterá-lo.
- **useEffect:** hook que executa algo depois da tela ser desenhada ou quando um valor muda. Ex.: iniciar a animação do nível no SVG.
- **useMemo:** hook que guarda o resultado de uma conta para não refazê-la sem necessidade.
- **JSX / TSX:** forma de escrever a tela dentro do código, parecida com HTML. Arquivos `.tsx`.
- **TypeScript:** JavaScript com tipos. Avisa erros antes de rodar. Os formatos da API estão em `api/tipos.ts`.
- **Vite:** ferramenta que roda o frontend em desenvolvimento e gera a versão final. Também faz o proxy para o Laravel.
- **Proxy:** intermediário. O Vite recebe a chamada `/api` e a repassa ao Laravel.
- **Tailwind:** biblioteca de estilos em que se escreve o visual por classes curtas (`p-4`, `rounded-xl`).
- **shadcn/ui:** conjunto de componentes prontos (botão, janela, campo), copiados para `components/ui/`.
- **SVG:** formato de desenho feito de texto (formas e coordenadas); o React pode gerá-lo a partir de números.
- **React Router:** biblioteca que liga cada endereço (URL) a uma tela. Ver `app/rotas.tsx`.
- **Rota:** associação entre um endereço, como `/lixeiras/12`, e uma tela.
- **Guarda de rota:** componente que decide se a tela pode ser mostrada (sessão, papel, senha pendente).
- **TanStack Query:** biblioteca que busca dados da API, guarda em cache e os mantém atualizados.
- **useQuery:** hook do TanStack Query para **ler** dados (ex.: lista de lixeiras).
- **useMutation:** hook do TanStack Query para **alterar** dados (criar, reconhecer, coletar).
- **Cache:** memória onde as respostas ficam guardadas para a tela aparecer rápido e evitar chamadas repetidas.
- **Invalidar (invalidateQueries):** marcar dados do cache como velhos para que sejam buscados de novo.
- **Renderização:** o React desenhar (ou redesenhar) a tela a partir dos dados atuais.
- **Toast:** aviso rápido que aparece num canto da tela e some sozinho.
- **Responsividade:** adaptação do layout a telas de tamanhos diferentes.
- **Variável CSS:** valor de cor ou medida reutilizável (`--barra-normal`); troca de valor entre tema claro e escuro.
- **CSRF:** proteção contra pedidos forjados; o navegador envia um token em toda ação que altera dados.
- **Cookie HttpOnly:** cookie que o JavaScript não consegue ler; guarda a sessão com segurança.
- **Ocupação operacional:** o valor de ocupação que o Laravel considera válido agora (medido, 0 % por coleta simulada, ou aguardando confirmação).
- **Última leitura:** a última medição enviada pelo sensor, mantida como histórico.
- **Estado (de alerta):** Normal, Atenção ou Crítico, derivado dos alertas abertos.
- **Conectividade:** se o dispositivo comunicou recentemente (online/offline); independe do estado.
- **Histerese:** margem que evita que um alerta abra e feche toda hora quando a ocupação oscila perto do limiar.
- **Zona morta:** faixa junto ao sensor onde ele não mede bem; distância nessa faixa conta como 100 %.
- **Haversine:** fórmula que calcula a distância em linha reta entre duas coordenadas na Terra.
- **Lazy (carregamento sob demanda):** baixar o código de uma tela só quando ela é aberta (gráfico e mapa fazem isso).
- **Vitest:** ferramenta de testes do frontend. A suíte atual tem 63 arquivos e 1394 testes passando (conferido em 07/12/2026), com TypeScript, lint e build limpos.
