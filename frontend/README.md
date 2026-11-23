# RenVia — frontend

React 19 + Vite + TypeScript, shadcn/ui + Tailwind 4, TanStack Query, React Router. Etapa 21.

## Rodar

```bash
# 1. API (outro terminal), em backend/
php artisan serve            # http://127.0.0.1:8000

# 2. Frontend, em frontend/
npm install
npm run dev                  # http://localhost:5173  ← abra SEMPRE em "localhost"
```

Entre com um usuário do seeder (`admin@renvia.invalid`, `operador@renvia.invalid`, `superadmin@renvia.invalid`; as senhas são as `SEED_*_PASSWORD` do `backend/.env`).

Papéis (Etapa 24): o **superadmin** vê só a área institucional (Organizações e o administrador inicial de cada uma); **admin** e **operador** veem o monitoramento e a administração da própria organização. Contas criadas por outra pessoa (ou com a senha redefinida) entram com uma **senha temporária** e caem em `/primeiro-acesso` ("Crie sua senha pessoal") até trocá-la.

Outros comandos: `npm run build` (typecheck + build), `npm run lint` (oxlint), `npm test` (Vitest, sem rede e sem banco).

## Comunicação com o Laravel

- **Proxy do Vite** (`vite.config.ts`): `/api` e `/sanctum` vão para `http://127.0.0.1:8000` (outro alvo: `RENVIA_API_URL=...`). O navegador só fala com `localhost:5173`: mesma origem, sem CORS e sem a armadilha localhost × 127.0.0.1 do `CLAUDE.md` §9.1.
- **Porta fixa** (`strictPort`): se a 5173 estiver ocupada, o Vite falha. Em outra porta o login daria 403, porque a origem ficaria fora de `SANCTUM_STATEFUL_DOMAINS=localhost:5173`.
- **Sessão por cookie** (Sanctum SPA). Nada vai para `localStorage`/`sessionStorage`. Ao abrir, `GET /api/v1/auth/me` decide: 200 → sessão ativa; 401 → login.
- **CSRF**: `GET /sanctum/csrf-cookie` antes do login; o cliente copia o cookie `XSRF-TOKEN` para `X-XSRF-TOKEN` em POST/PUT/PATCH; um 419 renova o cookie e repete uma vez.
- **Erros** (`src/api/cliente.ts` + `src/app/query-client.ts`): decisão por status e `erro.codigo`, nunca pelo texto. 401 `nao_autenticado` → volta ao login; 403 → aviso; 404/422 → tratados pela tela; 429 → espera `Retry-After`; sem resposta/5xx → até 2 novas tentativas.

## Estrutura

```
src/
├── api/            cliente HTTP único (fetch) e tipos escritos a partir de docs/api/
├── app/            QueryClient (tratamento global de erro) e rotas
├── assets/marca/   SVGs da marca (logo, assinatura, ODS 9)
├── components/
│   ├── ui/         componentes shadcn/ui (copiados para o projeto, editáveis)
│   ├── layout/     shell autenticado, navegação por papel, error boundary
│   ├── dominio/    indicadores do RenVia: estado, origem, conectividade, ocupação, tempo
│   └── marca/      logo e assinatura
├── features/
│   ├── auth/       sessão, login, rota protegida, guardas por papel e de primeiro acesso, troca da própria senha
│   ├── alertas/    central de alertas, reconhecimento
│   ├── dispositivos/ lista, cadastro, token (modal de uso único)
│   ├── instalacoes/  instalar (lixeira, dispositivo, observação; sem calibração de peso) e encerrar
│   ├── usuarios/     lista, cadastro (senha temporária gerada), papéis, redefinição (nova senha temporária)
│   ├── organizacoes/ só superadmin: cadastro institucional (CNPJ com máscara) e administrador inicial
│   ├── coletas/    coletas manuais (formulário e histórico)
│   ├── simulacao/  simulador manual (só admin): envia UMA leitura de um dispositivo SIMULADO pelo TelemetriaService e mostra o estado dos alertas, os limites e a histerese (uma leitura abre ou fecha, desde a Etapa 34)
│   ├── mapa/       mapa operacional (Leaflet, lazy), seletor de localização, fila de prioridades de coleta
│   └── lixeiras/   listagem, detalhe (detalhe/, com o esquema 2D do sensor) e gráfico de ocupação (historico/)
└── lib/            tempo (formatação e relógio compartilhado), animação, título
```

Convenção: domínio em português (como o backend); pastas técnicas em inglês (`components`, `lib`), que é o que o shadcn espera. Cada tela nova entra em `features/<assunto>/` e como filha do `AppShell` em `app/rotas.tsx`; se for operacional ou de usuários, **dentro de `SomenteOrganizacional`** (o superadmin não a monta). O item da sidebar (`components/layout/navegacao.ts`) passa a `disponivel: true`.

Para adicionar um componente shadcn: `npx shadcn@4.23.0 add <nome>`.

## Mapa e esquema 2D (Etapa 25)

- `/mapa` usa Leaflet + OpenStreetMap (atribuição visível, sem chave de API, sem cache offline). O Leaflet só entra nos chunks lazy; o restante do app não o carrega.
- As coordenadas vêm no item da listagem (`GET /lixeiras`, `latitude` e `longitude`): o mapa não pede o detalhe de cada lixeira. O par exato (0, 0) significa "localização não cadastrada" e não vira marcador.
- Só admin define a localização (clique, arraste ou digitação), e só ao confirmar; operador vê, não edita.
- No cadastro ("Nova lixeira") a localização é opcional: "Definir depois" (padrão, envia 0,0) ou "Definir agora", que abre o MESMO seletor como painel no mesmo diálogo (`modo: 'selecao'`: devolve a coordenada, não grava nada) e só baixa o Leaflet nesse momento. A edição de uma lixeira existente continua pelo seletor de edição (`modo: 'edicao'`, PATCH).
- A fila de prioridades vem dos alertas abertos e **não é uma rota**. Desde a Etapa 31 tem dois grupos, "Precisam de coleta" (dispositivo com comunicação recente; isso não garante que a última medição seja recente: a tela mostra a idade dela, e a classificação por frescor de `medido_em` depende de definição futura no backend) e "Precisam de verificação" (sem comunicação: a ocupação é a última registrada, não uma medição atual), cada um da maior ocupação para a menor (desempate: alerta mais antigo, código, id). Conectividade e atualidade da medição são mostradas à parte da prioridade.
- O esquema 2D no detalhe da lixeira representa o `ocupacao_pct` calculado pelo servidor; não recalcula nada e mostra a distância bruta como veio.
- Testes dos componentes do mapa rodam no jsdom com o Leaflet real (`src/features/mapa/ambienteMapa.tsx` dá tamanho ao contêiner); nenhum teste usa rede ou banco.

## Ligação indicativa no mapa (Etapa 31)

- O painel "Ligação até a lixeira" (abaixo do mapa) permite **Selecionar ponto de partida** (um clique no mapa, ou "Usar o centro do mapa" pelo teclado; Esc cancela) e **Traçar ligação até a mais prioritária** (o primeiro de "Precisam de coleta" ou, sem coleta, de "Precisam de verificação"). Cada entrada da fila também tem "Traçar ligação" para escolher outro destino; "Limpar ligação" remove a linha e mantém a origem.
- A linha é **reta, tracejada e indicativa**: mostra a direção até a lixeira, **não um percurso** pelas ruas ou caminhos. A distância é em linha reta (Haversine); não há tempo de caminhada, rota nem otimização. O aviso aparece sempre junto às informações da ligação.
- Por que não há rota real: a cobertura dos caminhos internos do campus da FHO no OpenStreetMap é insuficiente (um serviço de roteamento seguiria vias de serviço e estacionamentos e deslocaria 25 a 38 m os pontos, que ficam entre edifícios). Detalhes e alternativas em `CLAUDE.md` §16, Etapa 31. Se houver caminhos verificados no futuro, a geometria (hoje dois pontos) poderá ser uma lista maior de coordenadas.
- Origem e destino ficam só no estado do React: nada é enviado à API, gravado ou guardado no navegador, e não há geolocalização. Admin e operador usam; só o admin edita coordenadas. As consultas do mapa continuam sendo lixeiras e alertas; os mapas base (tiles do OpenStreetMap) continuam dependendo de internet.

## Temas claro e escuro (Etapa 26)

- **Duas opções: Claro e Escuro. Não existe "Sistema".** O RenVia NÃO acompanha o tema do Windows: primeira visita, sem escolha salva ou com escolha inválida = **claro**; o seletor manual sempre vale. O seletor fica no cabeçalho (sol/lua, ao lado do menu do usuário, nos três papéis) e nas telas de login e de primeiro acesso.
- **Uma única fonte de verdade: a classe `dark` no `<html>`** (`src/lib/tema.ts`). O CSS troca as variáveis de cor por ela (`:root` = claro, `.dark` = escuro, em `src/index.css`), e o `color-scheme` dos controles nativos também. Portais (diálogo, menu, tooltip, toast) herdam, pois vivem dentro do `<html>`.
- **Por que isso resolve o problema da Etapa 21** (campos do login cinza com o Windows em modo escuro): o `dark:` do Tailwind 4 vale, por padrão, sob `prefers-color-scheme`; os componentes shadcn aplicavam estilos escuros por conta própria. Hoje `@custom-variant dark (&:is(.dark, .dark *))` o prende à classe, e nada no código lê `prefers-color-scheme` (travado por `src/test/tema.arquitetura.test.ts`).
- **Persistência:** `localStorage`, chave `renvia:tema` (`claro` | `escuro`). Local ao navegador: não vai ao Laravel nem ao banco, sobrevive a logout e a login de outra conta. Armazenamento bloqueado: o tema vale só na aba, sem erro. Troca em outra aba chega a esta (evento `storage`).
- **Sem piscar o claro:** um `<script>` síncrono no `index.html` aplica a classe antes da primeira pintura. É a mesma regra de `lib/tema.ts` escrita à mão (um script clássico não importa módulos); `src/lib/tema.inicial.test.ts` executa esse script e confere que ele concorda com o módulo.
- **Tokens semânticos, nunca cor literal:** `bg-cromo` (sidebar/cabeçalho), `bg-solido` (seleção, selo REAL), `text-forte` / `text-marca-media` / `text-marca-suave` (texto de marca), `bg-tinta` / `bg-tinta-fraca`, `bg-campo` (campos), `bg-card`, `text-atencao-fg` / `text-critico-fg` (texto sobre fundo tingido de status), `shadow-cartao*`. Cores de gráfico e do esquema 2D são `var(--grafico-*)` / `var(--esquema-*)` nos atributos SVG: a troca repinta na hora, sem re-render. **Para uma cor nova: defina o token em `:root` E em `.dark`** (o teste confere que os dois temas têm as mesmas variáveis e que nenhum `bg-white`, `verde-900`, hexadecimal ou `prefers-color-scheme` entrou no código).
- **O que NÃO muda com o tema:** os marcadores DENTRO do mapa (o mapa base do OpenStreetMap continua claro nos dois temas, sem filtro) e as cores de preenchimento dos selos de estado (texto escuro sobre preenchimento). Dados, consultas e permissões não dependem do tema.
- **Contraste (Etapa 26.1):** `src/test/contraste.test.ts` mede, nos dois temas e a partir do próprio `index.css`, as razões WCAG 2.2 AA de 81 pares (texto 4,5:1; formas, bordas de campo, anéis de foco e gráficos 3:1), com transparência composta sobre o fundo real. Não há pisos reduzidos para o claro; o que ficou fora (componentes desabilitados, logotipos, redundâncias de texto, hairlines decorativas) está justificado em `src/test/contraste.ts`. É auditoria de contraste, não de conformidade WCAG completa. Cor nova de texto ou de borda: adicione o par ao teste.
