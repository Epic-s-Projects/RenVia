import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router'
import type { Usuario } from '@/api/tipos'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CHAVE_SESSAO } from '@/features/auth/sessao'
import { USUARIOS, simularRede, type RequisicaoVista } from '@/test/ambiente'
import { erroApi, organizacao, paginaUnica, resposta } from '@/test/fabricas'
import { ROTAS } from './rotas'

/**
 * Troca de conta com o ROTEADOR REAL (a mesma árvore do app, em memória) e uma sessão que o "servidor"
 * simulado controla: /auth/me, /auth/login e /auth/logout mudam a conta atual de verdade.
 *
 * Regressão: depois de sair de uma conta e entrar em outra, a tela aberta tem de ser a inicial do PAPEL
 * novo (organizações para o superadmin, lixeiras para admin e operador), nunca a última página da conta
 * anterior (por exemplo /usuarios aberto para um operador, que mostrava "Você não tem acesso a esta tela").
 * Antes da correção os 5 cenários de "troca de conta" falhavam, todos, em toda execução.
 *
 * Nenhuma requisição sai da máquina (`fetch` simulado): nenhum teste toca o banco `renvia`.
 */

// Cada teste baixa os chunks `lazy` do login e das telas (como o app). Sob a suíte inteira em paralelo isso
// passa de 5 s; o prazo é de ESPERA de carga, não de uma ação lenta do app.
vi.setConfig({ testTimeout: 20_000 })

const OUTRO_ADMIN: Usuario = { ...USUARIOS.admin, id: 5, email: 'admin2@renvia.test', name: 'Outro Admin', organizacao: { id: 2, nome: 'Outra Org' } }
const PENDENTE: Usuario = { ...USUARIOS.operador, id: 9, email: 'novo@renvia.test', name: 'Novo Operador', precisa_trocar_senha: true }

const CONTAS: Record<string, Usuario> = {
  'super@renvia.test': USUARIOS.superadmin,
  'admin@renvia.test': USUARIOS.admin,
  'admin2@renvia.test': OUTRO_ADMIN,
  'op@renvia.test': USUARIOS.operador,
  [PENDENTE.email]: PENDENTE,
}

interface Cenario {
  roteador: ReturnType<typeof createMemoryRouter>
  cliente: QueryClient
  vistas: RequisicaoVista[]
  servidor: { atual: Usuario | null }
}

/**
 * Abre o app com `inicial` autenticado (ou sem sessão, com `null`). `historico` são as entradas do
 * histórico do navegador, da mais antiga à atual; sem ele, só `rota`.
 */
function abrir(inicial: Usuario | null, rota: string, historico?: string[]): Cenario {
  const servidor = { atual: inicial }
  // O cliente HTTP devolve o XSRF-TOKEN no cabeçalho das mutações (como o navegador faria).
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede([
    (r) => (r.url === '/api/v1/auth/me' ? (servidor.atual ? resposta(200, { usuario: servidor.atual }) : erroApi(401, 'nao_autenticado')) : undefined),
    (r) => {
      if (r.url !== '/api/v1/auth/login') return undefined
      const conta = CONTAS[(r.corpo as { email: string }).email]
      if (!conta) return erroApi(401, 'credenciais_invalidas')
      servidor.atual = conta
      return resposta(200, { usuario: conta })
    },
    (r) => {
      if (r.url !== '/api/v1/auth/logout') return undefined
      servidor.atual = null
      return new Response(null, { status: 204 })
    },
    (r) => (r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', [organizacao({ nome: 'Organização Reservada' })]) : undefined),
    (r) => (r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/alertas') ? paginaUnica('alertas', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/dispositivos') ? paginaUnica('dispositivos', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/usuarios') ? paginaUnica('usuarios', []) : undefined),
    (r) => (r.url === '/sanctum/csrf-cookie' ? new Response(null, { status: 204 }) : undefined),
  ])
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 }, mutations: { retry: false } } })
  const entradas = historico ?? [rota]
  const roteador = createMemoryRouter(ROTAS, { initialEntries: entradas, initialIndex: entradas.length - 1 })
  render(
    <QueryClientProvider client={cliente}>
      <TooltipProvider>
        <RouterProvider router={roteador} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { roteador, cliente, vistas, servidor }
}

/** Sai pelo menu do usuário, como a pessoa faz, e espera a tela de login. */
async function sairPeloMenu(c: Cenario) {
  fireEvent.keyDown(await screen.findByRole('button', { name: /Menu do usuário/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: /Sair/ }))
  await screen.findByLabelText('E-mail', {}, ESPERA)
  await waitFor(() => expect(c.roteador.state.location.pathname).toBe('/login'))
}

/** Preenche o formulário de login e envia. */
async function entrarComo(email: string) {
  fireEvent.change(await screen.findByLabelText('E-mail', {}, ESPERA), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'qualquer-senha' } })
  fireEvent.click(screen.getByRole('button', { name: /Entrar/ }))
}

/** A sessão acaba sem logout (expirou, desativaram a conta): o servidor passa a responder 401. */
async function expirarSessao(c: Cenario) {
  c.servidor.atual = null
  await act(async () => {
    await c.cliente.invalidateQueries({ queryKey: CHAVE_SESSAO })
  })
  await screen.findByLabelText('E-mail', {}, ESPERA)
}

const ESPERA = { timeout: 5000 }
const SEM_ACESSO = /Você não tem acesso a esta tela/
const AREA_INSTITUCIONAL = /Área das organizações/
const caminho = (c: Cenario) => c.roteador.state.location.pathname
const irPara = (c: Cenario, destino: string) => waitFor(() => expect(caminho(c)).toBe(destino), ESPERA)

afterEach(() => cleanup())

describe('troca de conta: a tela aberta depois do login é a do PAPEL novo', () => {
  it('Admin em /usuarios → sai → entra como Operador: abre /lixeiras (o bug do /usuarios)', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('op@renvia.test')

    await irPara(c, '/lixeiras')
    expect(await screen.findByRole('heading', { name: 'Lixeiras' }, ESPERA)).toBeTruthy()
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('Superadmin → sai → entra como Admin: abre /lixeiras', async () => {
    const c = abrir(USUARIOS.superadmin, '/organizacoes')
    await screen.findByRole('heading', { name: 'Organizações' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('admin@renvia.test')

    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('Superadmin → sai → entra como Operador: abre /lixeiras, não /organizacoes', async () => {
    const c = abrir(USUARIOS.superadmin, '/organizacoes')
    await screen.findByRole('heading', { name: 'Organizações' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('op@renvia.test')

    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('Admin → sai → entra como Superadmin: abre /organizacoes, não uma tela operacional', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('super@renvia.test')

    await irPara(c, '/organizacoes')
    expect(screen.queryByText(AREA_INSTITUCIONAL)).toBeNull()
  })

  it('Operador → sai → entra como Admin: abre /lixeiras', async () => {
    const c = abrir(USUARIOS.operador, '/alertas')
    await screen.findByRole('heading', { name: 'Alertas' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('admin@renvia.test')

    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('a MESMA conta que sai de propósito também volta ao início do papel (nada da sessão que saiu é reutilizado)', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('admin@renvia.test')

    await irPara(c, '/lixeiras')
  })

  it('o logout explícito não deixa destino de retorno no histórico (state do /login vazio)', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await sairPeloMenu(c)

    expect(c.roteador.state.location.state ?? null).toBeNull()
  })
})

describe('destino de retorno: só quando o usuário atual pode abrir aquela tela', () => {
  it('link direto SEM sessão para uma tela permitida: o login volta a ela (Operador → /alertas)', async () => {
    const c = abrir(null, '/alertas')
    await entrarComo('op@renvia.test')

    await irPara(c, '/alertas')
    expect(await screen.findByRole('heading', { name: 'Alertas' }, ESPERA)).toBeTruthy()
  })

  it('link direto para uma tela que o papel NÃO abre: cai no início do papel, sem tela de acesso negado', async () => {
    const c = abrir(null, '/usuarios')
    await entrarComo('op@renvia.test')

    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('link direto para /usuarios: o Admin (que pode) volta a ele; o parâmetro da URL é preservado', async () => {
    const c = abrir(null, '/usuarios?busca=ana')
    await entrarComo('admin@renvia.test')

    await irPara(c, '/usuarios')
    expect(c.roteador.state.location.search).toBe('?busca=ana')
  })

  it('link direto operacional entrando como Superadmin: /organizacoes, nunca a tela operacional', async () => {
    const c = abrir(null, '/lixeiras')
    await entrarComo('super@renvia.test')

    await irPara(c, '/organizacoes')
    expect(screen.queryByText(AREA_INSTITUCIONAL)).toBeNull()
    expect(c.vistas.some((v) => v.url.startsWith('/api/v1/lixeiras'))).toBe(false)
  })

  it('sessão que EXPIRA em /usuarios: a mesma conta volta a /usuarios', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await expirarSessao(c)
    await entrarComo('admin@renvia.test')

    await irPara(c, '/usuarios')
  })

  it('sessão que EXPIRA em /usuarios: um Operador que entre depois vai a /lixeiras', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await expirarSessao(c)
    await entrarComo('op@renvia.test')

    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('sessão que EXPIRA em /usuarios: OUTRO Admin (papel permitido, conta diferente) não herda a página', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await expirarSessao(c)
    await entrarComo('admin2@renvia.test')

    await irPara(c, '/lixeiras')
  })

  it('sessão que EXPIRA numa rota institucional: um Admin que entre depois vai a /lixeiras', async () => {
    const c = abrir(USUARIOS.superadmin, '/organizacoes')
    await screen.findByRole('heading', { name: 'Organizações' }, ESPERA)

    await expirarSessao(c)
    await entrarComo('admin@renvia.test')

    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })
})

describe('o bloqueio de acesso continua valendo (a correção só muda para onde o login navega)', () => {
  it('Operador autenticado que ABRE /usuarios: vê o bloqueio e continua lá, sem redirecionamento automático', async () => {
    const c = abrir(USUARIOS.operador, '/usuarios')

    expect(await screen.findByText(SEM_ACESSO, {}, ESPERA)).toBeTruthy()
    expect(caminho(c)).toBe('/usuarios')
    expect(screen.queryByRole('heading', { name: 'Usuários' })).toBeNull()
  })

  it('Admin autenticado que ABRE /organizacoes: bloqueio, na mesma URL', async () => {
    const c = abrir(USUARIOS.admin, '/organizacoes')

    expect(await screen.findByText(SEM_ACESSO, {}, ESPERA)).toBeTruthy()
    expect(caminho(c)).toBe('/organizacoes')
  })

  it('Superadmin autenticado que ABRE uma tela operacional: explicação, na mesma URL, e nenhuma consulta operacional', async () => {
    const c = abrir(USUARIOS.superadmin, '/lixeiras')

    expect(await screen.findByText(AREA_INSTITUCIONAL, {}, ESPERA)).toBeTruthy()
    expect(caminho(c)).toBe('/lixeiras')
    expect(c.vistas.some((v) => v.url.startsWith('/api/v1/lixeiras') || v.url.startsWith('/api/v1/alertas'))).toBe(false)
  })
})

describe('primeiro acesso (senha temporária) continua a frente de qualquer destino', () => {
  it('conta com senha pendente que entra por um link direto: vai a /primeiro-acesso, não ao destino do link', async () => {
    const c = abrir(null, '/alertas')
    await entrarComo(PENDENTE.email)

    await irPara(c, '/primeiro-acesso')
    expect(await screen.findByRole('heading', { name: 'Crie sua senha pessoal' }, ESPERA)).toBeTruthy()
  })

  it('Admin em /usuarios → sai → conta com senha pendente entra: /primeiro-acesso', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo(PENDENTE.email)

    await irPara(c, '/primeiro-acesso')
    expect(await screen.findByRole('heading', { name: 'Crie sua senha pessoal' }, ESPERA)).toBeTruthy()
  })
})

describe('troca de conta não reutiliza dados da conta anterior', () => {
  it('depois do logout, Voltar para a tela da conta anterior leva ao login e não mostra os dados dela', async () => {
    const c = abrir(USUARIOS.superadmin, '/minha-senha', ['/organizacoes', '/minha-senha'])
    await screen.findByRole('heading', { name: /senha/i }, ESPERA)
    await act(async () => {
      await c.roteador.navigate('/organizacoes')
    })
    expect(await screen.findByText('Organização Reservada', {}, ESPERA)).toBeTruthy()

    await sairPeloMenu(c)
    expect(screen.queryByText('Organização Reservada')).toBeNull()
    const aposLogout = c.vistas.length

    await act(async () => {
      await c.roteador.navigate(-1)
    })
    await screen.findByLabelText('E-mail', {}, ESPERA)

    expect(caminho(c)).toBe('/login')
    expect(screen.queryByText('Organização Reservada')).toBeNull()
    // Sem sessão, a tela protegida nem é montada: nenhuma consulta nova de dados.
    expect(c.vistas.slice(aposLogout).filter((v) => v.url.startsWith('/api/v1/organizacoes'))).toEqual([])
    // O cache guarda só a sessão (nula) e a marca de saída: nada da organização anterior.
    const chaves = c.cliente.getQueryCache().getAll().map((q) => String(q.queryKey[0]))
    expect(chaves.filter((k) => k !== 'sessao' && k !== 'saida-explicita')).toEqual([])
  })

  it('sessão que expira (sem logout) e outra conta que entra: o cache da conta anterior é descartado no login', async () => {
    const c = abrir(USUARIOS.superadmin, '/organizacoes')
    expect(await screen.findByText('Organização Reservada', {}, ESPERA)).toBeTruthy()
    expect(c.cliente.getQueryCache().getAll().some((q) => q.queryKey[0] === 'organizacoes')).toBe(true)

    await expirarSessao(c)
    await entrarComo('admin@renvia.test')
    await irPara(c, '/lixeiras')

    expect(c.cliente.getQueryCache().getAll().some((q) => q.queryKey[0] === 'organizacoes')).toBe(false)
    expect(screen.queryByText('Organização Reservada')).toBeNull()
  })
})

describe('botões Voltar e Avançar do navegador', () => {
  it('depois da troca de conta, Voltar para uma tela que o novo papel não abre mostra o bloqueio (sem redirecionar); Avançar volta à tela inicial', async () => {
    const c = abrir(USUARIOS.admin, '/alertas', ['/usuarios', '/alertas'])
    await screen.findByRole('heading', { name: 'Alertas' }, ESPERA)

    await sairPeloMenu(c)
    await entrarComo('op@renvia.test')
    await irPara(c, '/lixeiras')

    // Voltar: a entrada anterior é /usuarios (do Admin). O Operador autenticado só vê o bloqueio.
    await act(async () => {
      await c.roteador.navigate(-1)
    })
    expect(await screen.findByText(SEM_ACESSO, {}, ESPERA)).toBeTruthy()
    expect(caminho(c)).toBe('/usuarios')

    // Avançar: de volta ao início do Operador, sem bloqueio.
    await act(async () => {
      await c.roteador.navigate(1)
    })
    await irPara(c, '/lixeiras')
    expect(await screen.findByRole('heading', { name: 'Lixeiras' }, ESPERA)).toBeTruthy()
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })

  it('depois do logout, Voltar e Avançar ficam no login (sem sessão) e o login seguinte abre o início do papel', async () => {
    const c = abrir(USUARIOS.admin, '/alertas', ['/usuarios', '/alertas'])
    await screen.findByRole('heading', { name: 'Alertas' }, ESPERA)

    await sairPeloMenu(c)

    await act(async () => {
      await c.roteador.navigate(-1)
    })
    await screen.findByLabelText('E-mail', {}, ESPERA)
    expect(caminho(c)).toBe('/login')

    await act(async () => {
      await c.roteador.navigate(1)
    })
    await screen.findByLabelText('E-mail', {}, ESPERA)
    expect(caminho(c)).toBe('/login')

    await entrarComo('op@renvia.test')
    await irPara(c, '/lixeiras')
    expect(screen.queryByText(SEM_ACESSO)).toBeNull()
  })
})
