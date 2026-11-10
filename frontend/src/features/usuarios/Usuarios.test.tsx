import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { erroApi, paginaUnica, resposta, usuarioAdm } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { FormularioUsuario } from './FormularioUsuario'
import { UsuariosPage } from './UsuariosPage'

/** Etapa 24: a senha temporária gerada pelo servidor (fictícia, só deste teste). */
const TEMPORARIA = 'Kq7m-Xa4P-ru9T-Bz2W'

const lista = (...u: ReturnType<typeof usuarioAdm>[]) => (r: { metodo: string; url: string }) =>
  r.metodo === 'GET' && r.url.startsWith('/api/v1/usuarios') ? paginaUnica('usuarios', u) : undefined

const abrirMenu = (nome: RegExp) => fireEvent.keyDown(screen.getByRole('button', { name: nome }), { key: 'Enter' })

const unicoAdmin = usuarioAdm({ id: 20, name: 'Gestora', email: 'g@x', papel: 'admin' })
const operador = usuarioAdm({ id: 21, name: 'Operadora', email: 'o@x', papel: 'operador' })

/** Procura a senha temporária em TUDO que poderia guardá-la: DOM, storages, URL, cache de consultas e de mutações. */
function ondeEstaASenha(cliente: ReturnType<typeof renderizar>['cliente']): string[] {
  const achados: string[] = []
  if (document.body.textContent?.includes(TEMPORARIA)) achados.push('DOM')
  if (JSON.stringify({ ...localStorage }).includes(TEMPORARIA)) achados.push('localStorage')
  if (JSON.stringify({ ...sessionStorage }).includes(TEMPORARIA)) achados.push('sessionStorage')
  if (window.location.href.includes(TEMPORARIA)) achados.push('URL')
  if (JSON.stringify(cliente.getQueryCache().getAll().map((q) => q.state.data)).includes(TEMPORARIA)) achados.push('cache de consultas')
  if (JSON.stringify(cliente.getMutationCache().getAll().map((m) => m.state)).includes(TEMPORARIA)) achados.push('cache de mutações')
  return achados
}

describe('regra do último admin no aviso', () => {
  it('marca o único admin ativo da organização com "Último admin"', async () => {
    simularRede([lista(unicoAdmin, operador)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Gestora')
    expect(screen.getAllByText('Último admin')).toHaveLength(1)
  })

  it('antes de oferecer desativar, explica: item desabilitado com o motivo, e nenhuma requisição sai', async () => {
    const vistas = simularRede([lista(unicoAdmin, operador)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Gestora')
    abrirMenu(/Ações de Gestora/)
    const item = await screen.findByRole('menuitem', { name: /Desativar usuário/ })
    expect(item.getAttribute('aria-disabled') ?? item.getAttribute('data-disabled')).not.toBeNull()
    expect(item.textContent).toMatch(/último administrador ativo de FHO/)
    fireEvent.click(item)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)
  })

  it('com um segundo admin ativo, desativar é oferecido (com confirmação)', async () => {
    simularRede([lista(unicoAdmin, usuarioAdm({ id: 22, name: 'Segunda', papel: 'admin' }))])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Gestora')
    expect(screen.queryByText('Último admin')).toBeNull()
    abrirMenu(/Ações de Gestora/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Desativar usuário/ }))
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Desativar Gestora/)
  })

  it('se o servidor mesmo assim recusar (409 ultimo_admin), a mensagem explica no diálogo', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(409, 'ultimo_admin', 'last admin') : undefined), lista(unicoAdmin, usuarioAdm({ id: 22, name: 'Segunda', papel: 'admin' }))])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Gestora')
    abrirMenu(/Ações de Gestora/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Desativar usuário/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Desativar usuário' }))
    expect((await within(await screen.findByRole('dialog')).findByRole('alert')).textContent).toMatch(/sem nenhum administrador ativo/)
  })

  it('você não pode desativar a si mesmo nem mudar o próprio papel', async () => {
    const eu = usuarioAdm({ id: USUARIOS.admin.id, name: 'Admin FHO', papel: 'admin' })
    simularRede([lista(eu, usuarioAdm({ id: 23, name: 'Outra Admin', papel: 'admin' }))])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Você')
    abrirMenu(/Ações de Admin FHO/)
    expect((await screen.findByRole('menuitem', { name: /Desativar usuário/ })).textContent).toMatch(/a si mesmo/)
    expect(screen.getByRole('menuitem', { name: /Gerar nova senha temporária/ }).textContent).toMatch(/Alterar minha senha/)
  })
})

describe('permissões da tela', () => {
  it('operador que digita a URL vê "sem acesso" e NENHUMA consulta de usuários sai', () => {
    const vistas = simularRede([])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.operador })
    expect(screen.getByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas).toHaveLength(0)
  })

  // Etapa 24 (invertido): antes o superadmin administrava os usuários de todas as organizações.
  it('superadmin que digita a URL vê "sem acesso" e NENHUMA consulta de usuários sai', () => {
    const vistas = simularRede([])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.superadmin })
    expect(screen.getByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas).toHaveLength(0)
  })

  it('tag_rfid_uid e senha não aparecem na lista (a API nem os envia)', async () => {
    simularRede([lista(operador)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Operadora')
    expect(document.body.textContent).not.toMatch(/tag_rfid_uid|password/i)
  })

  it('conta que ainda não fez o primeiro acesso aparece como "Aguardando primeiro acesso"', async () => {
    simularRede([lista(operador, usuarioAdm({ id: 30, name: 'Recém-criada', precisa_trocar_senha: true }))])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Recém-criada')
    expect(screen.getAllByText('Aguardando primeiro acesso')).toHaveLength(1)
  })
})

describe('formulário de usuário', () => {
  const abrirForm = (usuario = USUARIOS.admin, edicao?: ReturnType<typeof usuarioAdm>, todos: ReturnType<typeof usuarioAdm>[] = [], aoEmitirSenha = vi.fn()) => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    return renderizar(<FormularioUsuario aberto aoFechar={() => {}} usuario={edicao} todos={todos} aoEmitirSenha={aoEmitirSenha} />, '/', { usuario })
  }
  const papeis = () => within(within(screen.getByRole('dialog')).getByLabelText(/Papel/)).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)
  const preencher = (nome: string, email: string) => {
    const d = within(screen.getByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: nome } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: email } })
    fireEvent.click(d.getByRole('button', { name: /Criar e gerar senha temporária/ }))
  }

  it('NÃO oferece superadmin como papel', () => {
    simularRede([])
    abrirForm(USUARIOS.admin)
    expect(papeis()).toEqual(['admin', 'operador'])
  })

  // Etapa 24: quem cadastra não escolhe a senha de outra pessoa.
  it('não há campo de senha nem de organização; o formulário explica a senha temporária', () => {
    simularRede([])
    abrirForm(USUARIOS.admin)
    const d = within(screen.getByRole('dialog'))
    expect(d.queryByLabelText(/senha/i)).toBeNull()
    expect(d.queryByLabelText(/Organização/)).toBeNull()
    expect(screen.getByRole('dialog').textContent).toMatch(/senha temporária/)
  })

  it('o corpo leva só nome, e-mail e papel (sem senha, sem organização) e a senha temporária vai para quem abriu o formulário', async () => {
    const criado = usuarioAdm({ id: 40, name: 'Nova Pessoa', email: 'nova@x.co', precisa_trocar_senha: true })
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { usuario: criado, senha_temporaria: TEMPORARIA }, { 'Cache-Control': 'no-store' }) : undefined)])
    const aoEmitirSenha = vi.fn()
    const { cliente } = abrirForm(USUARIOS.admin, undefined, [], aoEmitirSenha)
    preencher('Nova Pessoa', 'nova@x.co')
    await waitFor(() => expect(aoEmitirSenha).toHaveBeenCalledTimes(1))
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toEqual({ name: 'Nova Pessoa', email: 'nova@x.co', papel: 'operador' })
    expect(aoEmitirSenha.mock.calls[0]?.[0]).toMatchObject({ senha_temporaria: TEMPORARIA, usuario: { id: 40 } })
    // A criação não passou por useMutation: nada de cache de mutações.
    expect(ondeEstaASenha(cliente)).toEqual([])
  })

  it('e-mail repetido (422): mensagem compreensível, sem revelar onde ele existe', async () => {
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'x', { email: ['The email has already been taken.'] }) : undefined)])
    abrirForm(USUARIOS.admin)
    preencher('Nova', 'existe@x.co')
    const d = within(screen.getByRole('dialog'))
    expect(await d.findByText(/Este e-mail não pode ser usado/)).toBeTruthy()
    expect(screen.getByRole('dialog').textContent).not.toMatch(/already been taken|outra organização/)
  })

  it('403 (papel) na criação: sem erros de campo', async () => {
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(403, 'acesso_negado', 'x', { email: ['inválido'] }) : undefined)])
    abrirForm(USUARIOS.admin)
    preencher('Nova', 'a@x.co')
    const d = within(screen.getByRole('dialog'))
    expect((await d.findByRole('alert')).textContent).toMatch(/Seu papel não permite esta ação/)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/inválido/)
  })

  it('edição do próprio usuário: papel travado com explicação; PATCH só leva o que mudou e nunca o papel travado', async () => {
    const eu = usuarioAdm({ id: USUARIOS.admin.id, name: 'Admin FHO', email: 'admin@x.co', papel: 'admin' })
    const vistas = simularRede([(r) => (r.metodo === 'PATCH' ? resposta(200, { usuario: eu }) : undefined)])
    abrirForm(USUARIOS.admin, eu, [eu, usuarioAdm({ id: 99, papel: 'admin' })])
    const d = within(screen.getByRole('dialog'))
    expect((d.getByLabelText(/Papel/) as HTMLSelectElement).disabled).toBe(true)
    expect(screen.getByRole('dialog').textContent).toMatch(/Ninguém muda o próprio papel/)
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Admin Renomeado' } })
    fireEvent.click(d.getByRole('button', { name: /Salvar alterações/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'PATCH')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'PATCH')?.corpo).toEqual({ name: 'Admin Renomeado' })
  })

  it('rebaixar o último admin: aviso na hora, antes de o servidor recusar', () => {
    simularRede([])
    abrirForm(USUARIOS.admin, unicoAdmin, [unicoAdmin, operador])
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/Papel/), { target: { value: 'operador' } })
    expect(screen.getByRole('status').textContent).toMatch(/último administrador ativo/)
  })
})

describe('senha temporária: aparece uma vez e não persiste (Etapa 24)', () => {
  it('criar usuário pela página: o modal mostra a senha, Esc não fecha e Concluir a apaga de tudo', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const criado = usuarioAdm({ id: 40, name: 'Nova Pessoa', email: 'nova@x.co', precisa_trocar_senha: true })
    simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { usuario: criado, senha_temporaria: TEMPORARIA }) : undefined), lista(operador)])
    const { cliente } = renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo usuário/ }))
    const d = within(await screen.findByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Nova Pessoa' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'nova@x.co' } })
    fireEvent.click(d.getByRole('button', { name: /Criar e gerar senha temporária/ }))

    const exibida = await screen.findByTestId('senha-temporaria-em-claro')
    expect(exibida.textContent).toBe(TEMPORARIA)
    expect(screen.getByRole('dialog').textContent).toMatch(/não poderá ser consultada novamente/)
    expect(screen.getByRole('dialog').textContent).toMatch(/Crie sua senha pessoal/)
    // O segredo só está no DOM do modal; em nenhum cache, storage ou URL.
    expect(ondeEstaASenha(cliente)).toEqual(['DOM'])

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByTestId('senha-temporaria-em-claro')).toBeTruthy()

    const concluir = screen.getByRole('button', { name: /Concluir e apagar da tela/ })
    expect((concluir as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/Copiei ou anotei a senha temporária/))
    fireEvent.click(concluir)
    await waitFor(() => expect(screen.queryByTestId('senha-temporaria-em-claro')).toBeNull())
    expect(ondeEstaASenha(cliente)).toEqual([])
  })

  it('redefinição administrativa: confirmação, PUT SEM corpo e a NOVA senha temporária exibida uma vez', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([
      (r) => (r.metodo === 'PUT' && r.url === '/api/v1/usuarios/21/senha' ? resposta(200, { usuario: { ...operador, precisa_trocar_senha: true }, senha_temporaria: TEMPORARIA }) : undefined),
      lista(unicoAdmin, operador),
    ])
    const { cliente } = renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Operadora')
    abrirMenu(/Ações de Operadora/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Gerar nova senha temporária/ }))
    const confirmacao = await screen.findByRole('dialog')
    expect(confirmacao.textContent).toMatch(/sessões abertas dessa pessoa são encerradas/)
    expect(vistas.filter((v) => v.metodo === 'PUT')).toHaveLength(0)

    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Gerar senha temporária' }))
    expect((await screen.findByTestId('senha-temporaria-em-claro')).textContent).toBe(TEMPORARIA)
    const put = vistas.find((v) => v.metodo === 'PUT')
    expect(put?.corpo).toBeUndefined() // o admin não escolhe a senha
    expect(screen.getByRole('dialog').textContent).toMatch(/anterior já não funciona/)
    expect(ondeEstaASenha(cliente)).toEqual(['DOM'])

    fireEvent.click(screen.getByLabelText(/Copiei ou anotei a senha temporária/))
    fireEvent.click(screen.getByRole('button', { name: /Concluir e apagar da tela/ }))
    await waitFor(() => expect(screen.queryByTestId('senha-temporaria-em-claro')).toBeNull())
    expect(ondeEstaASenha(cliente)).toEqual([])
  })
})
