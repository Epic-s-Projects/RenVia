import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { erroApi, organizacao, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { OrganizacoesPage } from './OrganizacoesPage'

const lista = (...o: ReturnType<typeof organizacao>[]) => (r: { metodo: string; url: string }) =>
  r.metodo === 'GET' && r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', o) : undefined

const abrirMenu = (nome: RegExp) => fireEvent.keyDown(screen.getByRole('button', { name: nome }), { key: 'Enter' })

describe('organizações: restritas ao superadmin', () => {
  it.each([['admin' as const], ['operador' as const]])('%s vê "sem acesso" e NENHUMA consulta de organizações sai', (papel) => {
    const vistas = simularRede([])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS[papel] })
    expect(screen.getByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Nova organização/ })).toBeNull()
    expect(vistas).toHaveLength(0)
  })

  it('superadmin (organizacao: null no /auth/me NÃO é erro) vê a lista e as ações', async () => {
    simularRede([lista(organizacao())])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    expect(await screen.findByText('FHO')).toBeTruthy()
    expect(screen.getByText('11.222.333/0001-81')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Nova organização/ })).toBeTruthy()
  })

  it('lista vazia: estado vazio que explica o próximo passo', async () => {
    simularRede([lista()])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    expect(await screen.findByText('Nenhuma organização cadastrada')).toBeTruthy()
  })
})

describe('criar organização', () => {
  async function abrirFormulario(extras: Parameters<typeof simularRede>[0] = []) {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([...extras, lista(organizacao())])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    fireEvent.click(await screen.findByRole('button', { name: /Nova organização/ }))
    return { vistas, d: within(await screen.findByRole('dialog')) }
  }

  function preencher(d: ReturnType<typeof within>, cnpj = '11222333000181') {
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Escola Nova' } })
    fireEvent.change(d.getByLabelText(/^CNPJ/), { target: { value: cnpj } })
    fireEvent.change(d.getByLabelText(/^Tipo/), { target: { value: 'escola' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'contato@escola.co' } })
    fireEvent.change(d.getByLabelText(/^Telefone/), { target: { value: '(19) 3000-1111' } })
    fireEvent.change(d.getByLabelText(/^Cidade/), { target: { value: 'Araras' } })
    fireEvent.change(d.getByLabelText(/^UF/), { target: { value: 'SP' } })
  }

  it('a máscara do CNPJ é aplicada ao digitar, e o corpo vai FORMATADO', async () => {
    const { vistas, d } = await abrirFormulario([(r) => (r.metodo === 'POST' ? resposta(201, { organizacao: organizacao({ id: 2 }) }) : undefined)])
    preencher(d)
    expect((d.getByLabelText(/^CNPJ/) as HTMLInputElement).value).toBe('11.222.333/0001-81')
    fireEvent.click(d.getByRole('button', { name: /Criar organização/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toMatchObject({ cnpj: '11.222.333/0001-81', estado: 'SP', tipo: 'escola', nome: 'Escola Nova' })
  })

  it('CNPJ com dígito errado é barrado antes de enviar', async () => {
    const { vistas, d } = await abrirFormulario()
    preencher(d, '11222333000182')
    fireEvent.click(d.getByRole('button', { name: /Criar organização/ }))
    expect(await d.findByText(/CNPJ inválido/)).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)
  })

  it('422 do servidor (CNPJ repetido) aparece no campo', async () => {
    const { d } = await abrirFormulario([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'x', { cnpj: ['Este CNPJ já está cadastrado.'] }) : undefined)])
    preencher(d)
    fireEvent.click(d.getByRole('button', { name: /Criar organização/ }))
    expect(await d.findByText('Este CNPJ já está cadastrado.')).toBeTruthy()
  })

  it('403 (papel mudou no meio): só a mensagem de permissão, sem erros de campo', async () => {
    const { d } = await abrirFormulario([(r) => (r.metodo === 'POST' ? erroApi(403, 'acesso_negado', 'x', { cnpj: ['não deveria aparecer'] }) : undefined)])
    preencher(d)
    fireEvent.click(d.getByRole('button', { name: /Criar organização/ }))
    expect((await d.findByRole('alert')).textContent).toMatch(/Seu papel não permite esta ação/)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/não deveria aparecer/)
  })
})

describe('desativar organização: confirmação proporcional ao efeito em cascata', () => {
  it('exige digitar o nome, explica que os usuários perdem a sessão, e só então envia', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(200, { organizacao: organizacao({ ativo: false }) }) : undefined), lista(organizacao())])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('FHO')
    abrirMenu(/Ações de FHO/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Desativar organização/ }))

    const dialogo = within(await screen.findByRole('dialog'))
    expect(screen.getByRole('dialog').textContent).toMatch(/ninguém desta organização consegue mais entrar/)
    expect(screen.getByRole('dialog').textContent).toMatch(/perde a sessão/)
    const botao = dialogo.getByRole('button', { name: 'Desativar organização' }) as HTMLButtonElement
    expect(botao.disabled).toBe(true)

    fireEvent.change(dialogo.getByLabelText(/Para confirmar, digite/), { target: { value: 'FH' } })
    expect(botao.disabled).toBe(true)
    fireEvent.change(dialogo.getByLabelText(/Para confirmar, digite/), { target: { value: 'FHO' } })
    expect(botao.disabled).toBe(false)
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)

    fireEvent.click(botao)
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST' && v.url === '/api/v1/organizacoes/1/desativar')).toBe(true))
  })

  it('reativar não pede confirmação (é seguro e reversível)', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(200, { organizacao: organizacao({ ativo: true }) }) : undefined), lista(organizacao({ ativo: false }))])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('FHO')
    abrirMenu(/Ações de FHO/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Reativar organização/ }))
    await waitFor(() => expect(vistas.some((v) => v.url === '/api/v1/organizacoes/1/ativar')).toBe(true))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('não existe nenhuma ação de EXCLUIR: só desativar (o backend não tem DELETE)', async () => {
    simularRede([lista(organizacao())])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('FHO')
    abrirMenu(/Ações de FHO/)
    await screen.findByRole('menuitem', { name: /Editar dados/ })
    expect(screen.queryByRole('menuitem', { name: /excluir|apagar|remover/i })).toBeNull()
  })
})
