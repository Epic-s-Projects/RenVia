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
│   ├── instalacoes/  instalar e encerrar (a partir da lixeira ou do dispositivo)
│   ├── usuarios/     lista, cadastro (senha temporária gerada), papéis, redefinição (nova senha temporária)
│   ├── organizacoes/ só superadmin: cadastro institucional (CNPJ com máscara) e administrador inicial
│   ├── coletas/    coletas manuais (formulário e histórico)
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
- A fila de prioridades vem dos alertas abertos (crítico antes de atenção, mais antigo primeiro) e **não é uma rota**. Conectividade e atualidade da medição são mostradas à parte da prioridade.
- O esquema 2D no detalhe da lixeira representa o `ocupacao_pct` calculado pelo servidor; não recalcula nada e mostra a distância bruta como veio.
- Testes dos componentes do mapa rodam no jsdom com o Leaflet real (`src/features/mapa/ambienteMapa.tsx` dá tamanho ao contêiner); nenhum teste usa rede ou banco.
