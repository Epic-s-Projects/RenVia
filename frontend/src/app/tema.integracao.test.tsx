import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router'
import type { Usuario } from '@/api/tipos'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CHAVE_SESSAO } from '@/features/auth/sessao'
import { CHAVE_TEMA, definirTema, temaAtual } from '@/lib/tema'
import { USUARIOS, simularRede } from '@/test/ambiente'
import { erroApi, organizacao, paginaUnica, resposta } from '@/test/fabricas'
import { ROTAS } from './rotas'

/**
 * Etapa 26, com o ROTEADOR REAL: o seletor de tema existe nos três shells e nas telas de entrada, a escolha
 * sobrevive a sair e entrar com outra conta, e trocar de tema não mexe em consultas, menu nem permissões.
 * Nenhuma requisição sai da máquina (`fetch` simulado): nenhum teste toca o banco `renvia`.
 */

vi.setConfig({ testTimeout: 20_000 })
const ESPERA = { timeout: 5000 }

const PENDENTE: Usuario = { ...USUARIOS.operador, id: 9, email: 'novo@renvia.test', name: 'Novo Operador', precisa_trocar_senha: true }
const CONTAS: Record<string, Usuario> = { 'super@renvia.test': USUARIOS.superadmin, 'admin@renvia.test': USUARIOS.admin, 'op@renvia.test': USUARIOS.operador, [PENDENTE.email]: PENDENTE }

function abrir(inicial: Usuario | null, rota: string) {
  const servidor = { atual: inicial }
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
    (r) => (r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', [organizacao()]) : undefined),
    (r) => (r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/alertas') ? paginaUnica('alertas', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/dispositivos') ? paginaUnica('dispositivos', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/usuarios') ? paginaUnica('usuarios', []) : undefined),
    (r) => (r.url === '/sanctum/csrf-cookie' ? new Response(null, { status: 204 }) : undefined),
  ])
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 }, mutations: { retry: false } } })
  if (inicial) cliente.setQueryData(CHAVE_SESSAO, inicial)
  const roteador = createMemoryRouter(ROTAS, { initialEntries: [rota] })
  render(
    <QueryClientProvider client={cliente}>
      <TooltipProvider>
        <RouterProvider router={roteador} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { roteador, vistas, servidor }
}

const seletor = () => screen.getByRole('radiogroup', { name: 'Tema da interface' })
const opcao = (nome: 'claro' | 'escuro') => within(seletor()).getByRole('radio', { name: `Tema ${nome}` })
const escolhido = () => (opcao('escuro').getAttribute('aria-checked') === 'true' ? 'escuro' : 'claro')
const html = () => document.documentElement

afterEach(() => cleanup())

describe('seletor nos três shells', () => {
  it.each([
    ['admin', USUARIOS.admin, '/lixeiras', 'Lixeiras'],
    ['operador', USUARIOS.operador, '/lixeiras', 'Lixeiras'],
    ['superadmin', USUARIOS.superadmin, '/organizacoes', 'Organizações'],
  ] as const)('%s: o controle está no cabeçalho, começa no claro e troca na hora', async (_papel, usuario, rota, titulo) => {
    abrir(usuario, rota)
    await screen.findByRole('heading', { name: titulo }, ESPERA)
    expect(escolhido()).toBe('claro')
    expect(html().classList.contains('dark')).toBe(false)
    // Fica no cabeçalho, antes do menu do usuário, e não atrapalha logout nem troca de senha.
    const cabecalho = screen.getAllByRole('banner')[0]!
    expect(within(cabecalho).getByRole('radiogroup', { name: 'Tema da interface' })).toBeTruthy()
    expect(within(cabecalho).getByRole('button', { name: /Menu do usuário/ })).toBeTruthy()

    fireEvent.click(opcao('escuro'))
    expect(html().classList.contains('dark')).toBe(true)
    expect(escolhido()).toBe('escuro')
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('escuro')

    fireEvent.click(opcao('claro'))
    expect(html().classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('claro')
  })

  it('o menu do usuário continua com "Alterar minha senha" e "Sair" (e seu portal herda o tema)', async () => {
    abrir(USUARIOS.admin, '/lixeiras')
    await screen.findByRole('heading', { name: 'Lixeiras' }, ESPERA)
    fireEvent.click(opcao('escuro'))
    fireEvent.keyDown(screen.getByRole('button', { name: /Menu do usuário/ }), { key: 'Enter' })
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: /Alterar minha senha/ })).toBeTruthy()
    expect(within(menu).getByRole('menuitem', { name: /Sair/ })).toBeTruthy()
    expect(menu.closest('body')).toBe(document.body)
    expect(menu.closest('.dark')).toBe(html())
  })
})

describe('persistência e entrada', () => {
  it('Dark escolhido: sair mantém o escuro na tela de login, e outro usuário entra já no escuro', async () => {
    const c = abrir(USUARIOS.admin, '/usuarios')
    await screen.findByRole('heading', { name: 'Usuários' }, ESPERA)
    fireEvent.click(opcao('escuro'))

    fireEvent.keyDown(screen.getByRole('button', { name: /Menu do usuário/ }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Sair/ }))
    await screen.findByLabelText('E-mail', {}, ESPERA)
    await waitFor(() => expect(c.roteador.state.location.pathname).toBe('/login'))

    // Tela de login: respeita o tema salvo e oferece o mesmo controle.
    expect(html().classList.contains('dark')).toBe(true)
    expect(escolhido()).toBe('escuro')
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('escuro')

    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'super@renvia.test' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'qualquer-senha' } })
    fireEvent.click(screen.getByRole('button', { name: /Entrar/ }))

    await screen.findByRole('heading', { name: 'Organizações' }, ESPERA)
    expect(html().classList.contains('dark')).toBe(true)
    expect(escolhido()).toBe('escuro')
  })

  it('o login mostra o seletor e a escolha feita ali vale para o resto do app', async () => {
    abrir(null, '/login')
    await screen.findByLabelText('E-mail', {}, ESPERA)
    expect(escolhido()).toBe('claro')
    fireEvent.click(opcao('escuro'))
    expect(html().classList.contains('dark')).toBe(true)
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('escuro')
  })

  it('o primeiro acesso (senha temporária) respeita o tema salvo e oferece o seletor', async () => {
    definirTema('escuro')
    abrir(PENDENTE, '/lixeiras')
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' }, ESPERA)
    expect(html().classList.contains('dark')).toBe(true)
    expect(escolhido()).toBe('escuro')
    fireEvent.click(opcao('claro'))
    expect(temaAtual()).toBe('claro')
    // Continua sendo só a tela de primeiro acesso (o tema não libera nem bloqueia nada).
    expect(screen.queryByRole('navigation', { name: 'Principal' })).toBeNull()
  })

  it('preferência corrompida no armazenamento: a tela de login abre no claro', async () => {
    localStorage.setItem(CHAVE_TEMA, '{"tema":"escuro"')
    abrir(null, '/login')
    await screen.findByLabelText('E-mail', {}, ESPERA)
    expect(html().classList.contains('dark')).toBe(false)
    expect(escolhido()).toBe('claro')
  })
})

describe('o tema é só aparência', () => {
  it('trocar de tema não dispara nenhuma requisição nova e não muda o menu nem as telas', async () => {
    const c = abrir(USUARIOS.operador, '/lixeiras')
    await screen.findByRole('heading', { name: 'Lixeiras' }, ESPERA)
    const menu = () => within(screen.getAllByRole('navigation', { name: 'Principal' })[0]!).getAllByRole('link').map((l) => l.textContent?.trim())
    await waitFor(() => expect(c.vistas.length).toBeGreaterThan(0))
    const antes = { requisicoes: c.vistas.length, menu: menu(), rota: c.roteador.state.location.pathname }
    expect(antes.menu).not.toContain('Usuários') // operador não administra usuários

    await act(async () => {
      fireEvent.click(opcao('escuro'))
      fireEvent.click(opcao('claro'))
      fireEvent.click(opcao('escuro'))
      await new Promise((r) => setTimeout(r, 50))
    })

    expect(c.vistas.length).toBe(antes.requisicoes)
    expect(menu()).toEqual(antes.menu)
    expect(c.roteador.state.location.pathname).toBe(antes.rota)
    expect(c.vistas.filter((v) => v.metodo !== 'GET')).toEqual([])
  })

  it('o superadmin continua institucional no escuro: nenhuma consulta operacional', async () => {
    const c = abrir(USUARIOS.superadmin, '/organizacoes')
    await screen.findByRole('heading', { name: 'Organizações' }, ESPERA)
    fireEvent.click(opcao('escuro'))
    expect(within(screen.getAllByRole('navigation', { name: 'Principal' })[0]!).getAllByRole('link').map((l) => l.textContent?.trim())).toEqual(['Organizações'])
    const operacionais = ['/api/v1/lixeiras', '/api/v1/alertas', '/api/v1/dispositivos', '/api/v1/usuarios', '/api/v1/instalacoes']
    expect(c.vistas.filter((v) => operacionais.some((p) => v.url.startsWith(p)))).toEqual([])
  })
})
