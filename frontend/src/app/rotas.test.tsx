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
    // Etapa 30: o Simulador manual entra no menu do admin (só do admin).
    expect(links).toEqual(['Lixeiras', 'Alertas', 'Mapa', 'Dispositivos', 'Usuários', 'Simulador'])
    expect(within(menu()).queryByText('Organizações')).toBeNull()
  })

  it('operador: só o monitoramento (sem Dispositivos, Usuários, Simulador nem Organizações)', async () => {
    rede({ atual: USUARIOS.operador })
    abrir('/', USUARIOS.operador)
    await screen.findByRole('heading', { name: 'Lixeiras' })
    const links = within(menu()).getAllByRole('link').map((l) => l.textContent?.replace(/\d+/g, '').trim())
    expect(links).toEqual(['Lixeiras', 'Alertas', 'Mapa'])
    expect(within(menu()).queryByText('Dispositivos')).toBeNull()
  })

  it('operador que digita /dispositivos vê "sem acesso", fica na URL e nenhuma consulta de dispositivos sai', async () => {
    const vistas = rede({ atual: USUARIOS.operador })
    abrir('/dispositivos', USUARIOS.operador)
    expect(await screen.findByText('Você não tem acesso a esta tela', {}, { timeout: 5000 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Voltar ao início' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Dispositivos' })).toBeNull()
    await new Promise((r) => setTimeout(r, 50))
    expect(vistas.some((v) => v.url.startsWith('/api/v1/dispositivos'))).toBe(false)
  })

  it('admin continua acessando /dispositivos', async () => {
    rede({ atual: USUARIOS.admin })
    abrir('/dispositivos', USUARIOS.admin)
    expect(await screen.findByRole('heading', { name: 'Dispositivos' }, { timeout: 5000 })).toBeTruthy()
    expect(screen.queryByText('Você não tem acesso a esta tela')).toBeNull()
  })

  it('admin que digita /organizacoes vê "sem acesso" e nenhuma consulta de organizações sai', async () => {
    const vistas = rede({ atual: USUARIOS.admin })
    abrir('/organizacoes', USUARIOS.admin)
    expect(await screen.findByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas.some((v) => v.url.startsWith('/api/v1/organizacoes'))).toBe(false)
  })
})

describe('menu do usuário (avatar): enxuto, com "Sair" em vermelho no hover', () => {
  async function abrirMenu() {
    rede({ atual: USUARIOS.admin })
    abrir('/lixeiras', USUARIOS.admin)
    await screen.findByRole('heading', { name: 'Lixeiras' })
    fireEvent.keyDown(screen.getByRole('button', { name: /Menu do usuário/ }), { key: 'Enter' })
    return await screen.findByRole('menu')
  }

  it('só as duas ações: não repete e-mail, organização nem papel', async () => {
    const m = await abrirMenu()
    expect(within(m).getAllByRole('menuitem').map((i) => i.textContent?.trim())).toEqual(['Alterar minha senha', 'Sair'])
    // Tudo o que o menu contém: o nome (só abaixo de `sm`, onde some do botão) e as duas ações. Nada de e-mail,
    // organização ou papel. (O jsdom não aplica CSS: o `sm:hidden` é conferido pela classe.)
    expect(m.textContent).toBe(`${USUARIOS.admin.name}Alterar minha senhaSair`)
    expect(within(m).getByText(USUARIOS.admin.name).className).toMatch(/sm:hidden/)
  })

  it('as duas ações têm cursor de clique; só "Sair" ganha o realce vermelho; "Alterar minha senha" fica neutro', async () => {
    const m = await abrirMenu()
    const senha = within(m).getByRole('menuitem', { name: /Alterar minha senha/ })
    const sair = within(m).getByRole('menuitem', { name: /Sair/ })
    expect(senha.className).toMatch(/cursor-pointer/)
    expect(sair.className).toMatch(/cursor-pointer/)
    // Só classes de foco/hover DIRETAS (as `data-[variant=destructive]:` do componente base só valem na variante destrutiva).
    const realce = (el: Element) => el.className.split(/\s+/).filter((c) => /^(dark:)?focus:.*destructive/.test(c))
    expect(realce(sair)).toEqual(expect.arrayContaining(['focus:bg-destructive/10', 'focus:text-destructive']))
    expect(realce(senha)).toEqual([])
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

  it('a tela pede SÓ nova senha e confirmação: nenhum campo de senha temporária', async () => {
    rede({ atual: pendente })
    abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    expect(screen.queryByLabelText(/Senha temporária/)).toBeNull()
    expect(screen.queryByLabelText(/Senha atual/)).toBeNull()
    expect(screen.queryByText(/A que você recebeu de quem criou/)).toBeNull()
    expect(screen.getByLabelText(/^Nova senha/)).toBeTruthy()
    expect(screen.getByLabelText(/Confirmar nova senha/)).toBeTruthy()
    // Só os dois campos de senha: nada de campo oculto.
    expect(document.querySelectorAll('form input')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Criar senha e entrar' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Sair sem criar a senha/ })).toBeTruthy()
    expect(screen.getByText(/já foi conferida/)).toBeTruthy()
    // Conta e papel continuam visíveis.
    expect(screen.getByText(pendente.email)).toBeTruthy()
  })

  it('a definição usa PUT /auth/primeiro-acesso SÓ com as duas senhas e, confirmada pelo /auth/me, libera a navegação do papel', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const sessao = { atual: pendente }
    const vistas = rede(sessao, [
      (r) => {
        if (r.metodo !== 'PUT' || r.url !== '/api/v1/auth/primeiro-acesso') return undefined
        sessao.atual = { ...pendente, precisa_trocar_senha: false }
        return new Response(null, { status: 204 })
      },
    ])
    const { roteador, cliente } = abrir('/lixeiras', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })

    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))

    expect(await screen.findByRole('heading', { name: 'Lixeiras' })).toBeTruthy()
    expect(roteador.state.location.pathname).toBe('/lixeiras')
    const puts = vistas.filter((v) => v.metodo === 'PUT')
    expect(puts).toHaveLength(1)
    expect(puts[0]?.url).toBe('/api/v1/auth/primeiro-acesso')
    // Nada além das duas senhas: sem senha_atual, sem id, e-mail ou papel (a conta vem da sessão).
    expect(puts[0]?.corpo).toEqual({ password: 'minha-senha-pessoal-1', password_confirmation: 'minha-senha-pessoal-1' })
    // A rota da troca voluntária não é usada no primeiro acesso.
    expect(vistas.some((v) => v.url === '/api/v1/auth/senha')).toBe(false)
    // As senhas não ficam em cache de mutações nem de consultas.
    expect(JSON.stringify(cliente.getMutationCache().getAll().map((m) => m.state))).not.toContain('minha-senha-pessoal-1')
    expect(JSON.stringify(cliente.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('minha-senha-pessoal-1')
  })

  it.each([
    ['operador', USUARIOS.operador, 'Lixeiras', '/lixeiras'],
    ['admin', USUARIOS.admin, 'Lixeiras', '/lixeiras'],
    ['superadmin', USUARIOS.superadmin, 'Organizações', '/organizacoes'],
  ] as const)('%s pendente conclui e cai na tela inicial do papel', async (_, base, titulo, caminho) => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const conta: Usuario = { ...base, precisa_trocar_senha: true }
    const sessao = { atual: conta }
    rede(sessao, [
      (r) => {
        if (r.metodo !== 'PUT' || r.url !== '/api/v1/auth/primeiro-acesso') return undefined
        sessao.atual = { ...conta, precisa_trocar_senha: false }
        return new Response(null, { status: 204 })
      },
    ])
    const { roteador } = abrir('/primeiro-acesso', conta)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    expect(await screen.findByRole('heading', { name: titulo })).toBeTruthy()
    expect(roteador.state.location.pathname).toBe(caminho)
  })

  it('o servidor recusa a nova senha igual à temporária: mensagem no campo, continua na tela', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    rede({ atual: pendente }, [
      (r) => (r.metodo === 'PUT' ? erroApi(422, 'validacao_falhou', 'x', { password: ['A nova senha precisa ser diferente da senha temporária.'] }) : undefined),
    ])
    const { roteador } = abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'Kq7m-Xa4P-ru9T-Bz2W' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'Kq7m-Xa4P-ru9T-Bz2W' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    expect(await screen.findByText('A nova senha precisa ser diferente da senha temporária.')).toBeTruthy()
    expect(roteador.state.location.pathname).toBe('/primeiro-acesso')
  })

  it('validação local: senha curta e confirmação diferente não saem para o servidor', async () => {
    const vistas = rede({ atual: pendente })
    abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'curta' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'outra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    expect(await screen.findByText(/pelo menos 8 caracteres/)).toBeTruthy()
    expect(screen.getByText(/A confirmação não confere/)).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'PUT')).toHaveLength(0)
  })

  it('409 (a conta já tem senha pessoal, por exemplo concluída em outra aba): relê a sessão e sai da tela', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const sessao = { atual: pendente }
    rede(sessao, [
      (r) => {
        if (r.metodo !== 'PUT') return undefined
        sessao.atual = { ...pendente, precisa_trocar_senha: false }
        return erroApi(409, 'primeiro_acesso_concluido', 'Esta conta já tem senha pessoal.')
      },
    ])
    const { roteador } = abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    await waitFor(() => expect(roteador.state.location.pathname).toBe('/lixeiras'))
  })

  it('sessão expirada (401) ao enviar: volta ao login, sem manter a tela', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    rede({ atual: pendente }, [(r) => (r.metodo === 'PUT' ? erroApi(401, 'nao_autenticado', 'Sessão ausente ou expirada.') : undefined)])
    const { roteador } = abrir('/primeiro-acesso', pendente)
    await screen.findByRole('heading', { name: 'Crie sua senha pessoal' })
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'minha-senha-pessoal-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha e entrar' }))
    await waitFor(() => expect(roteador.state.location.pathname).toBe('/login'))
  })

  it('a TROCA VOLUNTÁRIA de quem já tem senha continua pedindo a senha atual e usando PUT /auth/senha', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = rede({ atual: USUARIOS.operador }, [(r) => (r.metodo === 'PUT' && r.url === '/api/v1/auth/senha' ? new Response(null, { status: 204 }) : undefined)])
    abrir('/minha-senha', USUARIOS.operador)
    const atual = await screen.findByLabelText(/Senha atual/)
    expect(screen.queryByLabelText(/Senha temporária/)).toBeNull()

    // Sem a senha atual: barrado antes de sair.
    fireEvent.change(screen.getByLabelText(/^Nova senha/), { target: { value: 'outra-senha-pessoal-2' } })
    fireEvent.change(screen.getByLabelText(/Confirmar nova senha/), { target: { value: 'outra-senha-pessoal-2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Alterar senha' }))
    expect(await screen.findByText('Informe a senha atual.')).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'PUT')).toHaveLength(0)

    fireEvent.change(atual, { target: { value: 'senha-de-hoje-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Alterar senha' }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'PUT')).toBe(true))
    const put = vistas.find((v) => v.metodo === 'PUT')
    expect(put?.url).toBe('/api/v1/auth/senha')
    expect(put?.corpo).toEqual({ senha_atual: 'senha-de-hoje-1', password: 'outra-senha-pessoal-2', password_confirmation: 'outra-senha-pessoal-2' })
    expect(vistas.some((v) => v.url === '/api/v1/auth/primeiro-acesso')).toBe(false)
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
