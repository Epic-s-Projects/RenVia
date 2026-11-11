import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router'
import type { Usuario } from '@/api/tipos'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CHAVE_SESSAO } from '@/features/auth/sessao'
import { USUARIOS, simularRede, type RequisicaoVista } from '@/test/ambiente'
import { erroApi, organizacao, paginaUnica, resposta } from '@/test/fabricas'
import { ROTAS } from './rotas'

/**
 * Etapa 24, com o ROTEADOR REAL (a mesma árvore do app, em memória):
 * - o shell é escolhido pelo papel `superadmin` (menu institucional), não por `organizacao: null`;
 * - URL operacional digitada pelo superadmin: explicação, e NENHUMA consulta operacional sai;
 * - senha temporária pendente: só a tela "Crie sua senha pessoal", até a troca;
 * - admin e operador mantêm o menu e as telas.
 */

const OPERACIONAIS = ['/api/v1/lixeiras', '/api/v1/alertas', '/api/v1/dispositivos', '/api/v1/usuarios', '/api/v1/instalacoes']
const operacionais = (vistas: RequisicaoVista[]) => vistas.filter((v) => OPERACIONAIS.some((p) => v.url.startsWith(p)))

/** Rede simulada: /auth/me devolve a sessão atual (mutável); listas vazias para as telas. */
function rede(sessao: { atual: Usuario }, extras: Parameters<typeof simularRede>[0] = []) {
  return simularRede([
    ...extras,
    (r) => (r.url === '/api/v1/auth/me' ? resposta(200, { usuario: sessao.atual }) : undefined),
    (r) => (r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', [organizacao()]) : undefined),
    (r) => (r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/alertas') ? paginaUnica('alertas', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/dispositivos') ? paginaUnica('dispositivos', []) : undefined),
    (r) => (r.url.startsWith('/api/v1/usuarios') ? paginaUnica('usuarios', []) : undefined),
    (r) => (r.url === '/sanctum/csrf-cookie' ? new Response(null, { status: 204 }) : undefined),
  ])
}

function abrir(rota: string, usuario: Usuario) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 }, mutations: { retry: false } } })
  cliente.setQueryData(CHAVE_SESSAO, usuario)
  const roteador = createMemoryRouter(ROTAS, { initialEntries: [rota] })
  render(
    <QueryClientProvider client={cliente}>
      <TooltipProvider>
        <RouterProvider router={roteador} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { roteador, cliente }
}

const menu = () => screen.getAllByRole('navigation', { name: 'Principal' })[0]!

describe('superadmin: shell institucional', () => {
  it('"/" leva a Organizações; o menu tem SÓ Organizações; nenhuma consulta operacional (nem o contador de alertas)', async () => {
    const vistas = rede({ atual: USUARIOS.superadmin })
    const { roteador } = abrir('/', USUARIOS.superadmin)
    expect(await screen.findByRole('heading', { name: 'Organizações' }, { timeout: 5000 })).toBeTruthy()
    expect(roteador.state.location.pathname).toBe('/organizacoes')

    const links = within(menu()).getAllByRole('link').map((l) => l.textContent?.trim())
    expect(links).toEqual(['Organizações'])
    expect(within(menu()).queryByText('Lixeiras')).toBeNull()
    expect(within(menu()).queryByText('Alertas')).toBeNull()
    expect(screen.getAllByText('Administração institucional').length).toBeGreaterThan(0)
    expect(operacionais(vistas)).toEqual([])
  })

  it.each(['/lixeiras', '/lixeiras/1', '/alertas', '/dispositivos', '/usuarios', '/mapa'])(
    'URL operacional digitada (%s): explicação, e a tela NÃO é montada (nenhuma consulta operacional)',
    async (rota) => {
      const vistas = rede({ atual: USUARIOS.superadmin })
      abrir(rota, USUARIOS.superadmin)
      // Renderiza o roteador inteiro: sob carga paralela o 1 s padrão do findBy não basta.
      expect(await screen.findByText('Área das organizações', {}, { timeout: 5000 })).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Ir para Organizações' })).toBeTruthy()
      // Dá tempo de qualquer consulta indevida sair.
      await new Promise((r) => setTimeout(r, 50))
      expect(operacionais(vistas)).toEqual([])
    },
  )
})

describe('admin e operador: o shell organizacional continua igual', () => {
  it('admin: "/" leva a Lixeiras e o menu tem monitoramento e administração da organização', async () => {
    rede({ atual: USUARIOS.admin })
    const { roteador } = abrir('/', USUARIOS.admin)
    expect(await screen.findByRole('heading', { name: 'Lixeiras' })).toBeTruthy()
    expect(roteador.state.location.pathname).toBe('/lixeiras')
    const links = within(menu()).getAllByRole('link').map((l) => l.textContent?.replace(/\d+/g, '').trim())
    // Etapa 25: o Mapa deixou de ser "em breve" e é um link do menu organizacional.
    expect(links).toEqual(['Lixeiras', 'Alertas', 'Mapa', 'Dispositivos', 'Usuários'])
    expect(within(menu()).queryByText('Organizações')).toBeNull()
  })

  it('operador: monitoramento e dispositivos (sem Usuários nem Organizações)', async () => {
    rede({ atual: USUARIOS.operador })
    abrir('/', USUARIOS.operador)
    await screen.findByRole('heading', { name: 'Lixeiras' })
    const links = within(menu()).getAllByRole('link').map((l) => l.textContent?.replace(/\d+/g, '').trim())
    expect(links).toEqual(['Lixeiras', 'Alertas', 'Mapa', 'Dispositivos'])
  })

  it('admin que digita /organizacoes vê "sem acesso" e nenhuma consulta de organizações sai', async () => {
    const vistas = rede({ atual: USUARIOS.admin })
    abrir('/organizacoes', USUARIOS.admin)
    expect(await screen.findByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas.some((v) => v.url.startsWith('/api/v1/organizacoes'))).toBe(false)
  })
})

describe('primeiro acesso (senha temporária pendente)', () => {
  const pendente: Usuario = { ...USUARIOS.operador, precisa_trocar_senha: true }

  it.each(['/', '/lixeiras', '/alertas', '/usuarios', '/minha-senha'])('%s leva a "Crie sua senha pessoal", sem o shell e sem consultas de dados', async (rota) => {
    const vistas = rede({ atual: pendente })
    const { roteador } = abrir(rota, pendente)
    expect(await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })).toBeTruthy()
    expect(roteador.state.location.pathname).toBe('/primeiro-acesso')
    expect(screen.queryByRole('navigation', { name: 'Principal' })).toBeNull()
    await new Promise((r) => setTimeout(r, 50))
    expect(operacionais(vistas)).toEqual([])
  })

  it('a troca usa PUT /auth/senha com a temporária e, confirmada pelo /auth/me, libera a navegação do papel', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const sessao = { atual: pendente }
    const vistas = rede(sessao, [
      (r) => {
        if (r.metodo !== 'PUT' || r.url !== '/api/v1/auth/senha') return undefined
        sessao.atual = { ...pendente, precisa_trocar_senha: false }
        return new Response(null, { status: 204 })
      },
    ])
    const { roteador, cliente } = abrir('/lixeiras', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })

    fireEvent.change(screen.getByLabelText(/Senha temporária/), { target: { value: 'Kq7m-Xa4P-ru9T-Bz2W' } })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))

    expect(await screen.findByRole('heading', { name: 'Lixeiras' })).toBeTruthy()
    expect(roteador.state.location.pathname).toBe('/lixeiras')
    expect(vistas.find((v) => v.metodo === 'PUT')?.corpo).toEqual({
      senha_atual: 'Kq7m-Xa4P-ru9T-Bz2W', password: 'minha-senha-pessoal-1', password_confirmation: 'minha-senha-pessoal-1',
    })
    // As senhas não ficam em cache de mutações nem de consultas.
    expect(JSON.stringify(cliente.getMutationCache().getAll().map((m) => m.state))).not.toContain('minha-senha-pessoal-1')
    expect(JSON.stringify(cliente.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('Kq7m-Xa4P-ru9T-Bz2W')
  })

  it('senha temporária errada: mensagem clara, continua na tela', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    rede({ atual: pendente }, [(r) => (r.metodo === 'PUT' ? erroApi(422, 'validacao_falhou', 'x', { senha_atual: ['The password is incorrect.'] }) : undefined)])
    const { roteador } = abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/Senha temporária/), { target: { value: 'errada' } })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    expect(await screen.findByText(/A senha temporária não confere/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/password is incorrect/)
    expect(roteador.state.location.pathname).toBe('/primeiro-acesso')
  })

  it('validação local: nova igual à temporária e confirmação diferente não saem para o servidor', async () => {
    const vistas = rede({ atual: pendente })
    abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/Senha temporária/), { target: { value: 'mesma-senha-1' } })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'mesma-senha-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'outra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    expect(await screen.findByText('A nova senha precisa ser diferente da atual.')).toBeTruthy()
    expect(screen.getByText(/A confirmação não confere/)).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'PUT')).toHaveLength(0)
  })

  it('dá para sair sem criar a senha (logout)', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = rede({ atual: pendente }, [(r) => (r.url === '/api/v1/auth/logout' ? new Response(null, { status: 204 }) : undefined)])
    const { roteador } = abrir('/primeiro-acesso', pendente)
    fireEvent.click(await screen.findByRole('button', { name: /Sair sem criar a senha/ }))
    await waitFor(() => expect(roteador.state.location.pathname).toBe('/login'))
    expect(vistas.some((v) => v.url === '/api/v1/auth/logout')).toBe(true)
  })

  it('quem já definiu a senha e abre /primeiro-acesso vai para a tela inicial do papel', async () => {
    rede({ atual: USUARIOS.superadmin })
    const { roteador } = abrir('/primeiro-acesso', USUARIOS.superadmin)
    await screen.findByRole('heading', { name: 'Organizações' })
    expect(roteador.state.location.pathname).toBe('/organizacoes')
  })
})
