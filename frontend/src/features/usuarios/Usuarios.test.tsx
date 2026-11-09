import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { erroApi, paginaUnica, resposta, usuarioAdm } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { FormularioUsuario } from './FormularioUsuario'
import { UsuariosPage } from './UsuariosPage'

const lista = (...u: ReturnType<typeof usuarioAdm>[]) => (r: { metodo: string; url: string }) =>
  r.metodo === 'GET' && r.url.startsWith('/api/v1/usuarios') ? paginaUnica('usuarios', u) : undefined

const abrirMenu = (nome: RegExp) => fireEvent.keyDown(screen.getByRole('button', { name: nome }), { key: 'Enter' })

const unicoAdmin = usuarioAdm({ id: 20, name: 'Gestora', email: 'g@x', papel: 'admin' })
const operador = usuarioAdm({ id: 21, name: 'Operadora', email: 'o@x', papel: 'operador' })

describe('regra do último admin no aviso', () => {
  it('marca o único admin ativo da organização com "Último admin"', async () => {
    simularRede([lista(unicoAdmin, operador)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.superadmin })
    await screen.findByText('Gestora')
    expect(screen.getAllByText('Último admin')).toHaveLength(1)
  })

  it('antes de oferecer desativar, explica: item desabilitado com o motivo, e nenhuma requisição sai', async () => {
    const vistas = simularRede([lista(unicoAdmin, operador)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.superadmin })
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
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.superadmin })
    await screen.findByText('Gestora')
    expect(screen.queryByText('Último admin')).toBeNull()
    abrirMenu(/Ações de Gestora/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Desativar usuário/ }))
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Desativar Gestora/)
  })

  it('se o servidor mesmo assim recusar (409 ultimo_admin), a mensagem explica no diálogo', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(409, 'ultimo_admin', 'last admin') : undefined), lista(unicoAdmin, usuarioAdm({ id: 22, name: 'Segunda', papel: 'admin' }))])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.superadmin })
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
    expect(screen.getByRole('menuitem', { name: /Redefinir senha/ }).textContent).toMatch(/sua conta/)
  })

  it('superadmin visível na lista não é administrável por aqui', async () => {
    const outro = usuarioAdm({ id: 60, name: 'Outro Super', papel: 'superadmin', organizacao: null })
    simularRede([lista(outro)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.superadmin })
    await screen.findByText('Outro Super')
    abrirMenu(/Ações de Outro Super/)
    expect((await screen.findByRole('menuitem', { name: /Editar dados e papel/ })).textContent).toMatch(/Superadmins não são administrados/)
    expect(screen.getByRole('menuitem', { name: /Redefinir senha/ }).textContent).toMatch(/superadmin/)
  })
})

describe('permissões da tela', () => {
  it('operador que digita a URL vê "sem acesso" e NENHUMA consulta de usuários sai', () => {
    const vistas = simularRede([])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.operador })
    expect(screen.getByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas).toHaveLength(0)
  })

  it('tag_rfid_uid e senha não aparecem na lista (a API nem os envia)', async () => {
    simularRede([lista(operador)])
    renderizar(<UsuariosPage />, '/usuarios', { usuario: USUARIOS.admin })
    await screen.findByText('Operadora')
    expect(document.body.textContent).not.toMatch(/tag_rfid_uid|password/i)
  })
})

describe('formulário de usuário', () => {
  const abrirForm = (usuario = USUARIOS.admin, edicao?: ReturnType<typeof usuarioAdm>, todos: ReturnType<typeof usuarioAdm>[] = []) => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    return renderizar(<FormularioUsuario aberto aoFechar={() => {}} usuario={edicao} todos={todos} />, '/', { usuario })
  }
  const papeis = () => within(within(screen.getByRole('dialog')).getByLabelText(/Papel/)).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)

  it('NÃO oferece superadmin como papel (admin criando)', () => {
    simularRede([])
    abrirForm(USUARIOS.admin)
    expect(papeis()).toEqual(['admin', 'operador'])
  })

  it('NÃO oferece superadmin nem para o próprio superadmin criando', () => {
    simularRede([(r) => (r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', []) : undefined)])
    abrirForm(USUARIOS.superadmin)
    expect(papeis()).toEqual(['admin', 'operador'])
    expect(screen.getByRole('dialog').textContent).not.toMatch(/Superadmin/)
  })

  it('admin: o corpo NÃO leva organizacao_id (vem da sessão)', async () => {
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { usuario: operador }) : undefined)])
    abrirForm(USUARIOS.admin)
    const d = within(screen.getByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Nova Pessoa' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'nova@x.co' } })
    fireEvent.change(d.getByLabelText(/^Senha inicial/), { target: { value: '12345678' } })
    fireEvent.change(d.getByLabelText(/^Confirmar senha/), { target: { value: '12345678' } })
    fireEvent.click(d.getByRole('button', { name: /Criar usuário/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    const corpo = vistas.find((v) => v.metodo === 'POST')?.corpo as Record<string, unknown>
    expect(corpo).toEqual({ name: 'Nova Pessoa', email: 'nova@x.co', password: '12345678', password_confirmation: '12345678', papel: 'operador' })
    expect(corpo).not.toHaveProperty('organizacao_id')
  })

  it('e-mail repetido (422): mensagem compreensível, sem revelar onde ele existe', async () => {
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'x', { email: ['The email has already been taken.'] }) : undefined)])
    abrirForm(USUARIOS.admin)
    const d = within(screen.getByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Nova' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'existe@x.co' } })
    fireEvent.change(d.getByLabelText(/^Senha inicial/), { target: { value: '12345678' } })
    fireEvent.change(d.getByLabelText(/^Confirmar senha/), { target: { value: '12345678' } })
    fireEvent.click(d.getByRole('button', { name: /Criar usuário/ }))
    expect(await d.findByText(/Este e-mail não pode ser usado/)).toBeTruthy()
    expect(screen.getByRole('dialog').textContent).not.toMatch(/already been taken|outra organização/)
  })

  it('403 (papel) na criação: sem erros de campo', async () => {
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(403, 'acesso_negado', 'x', { email: ['inválido'] }) : undefined)])
    abrirForm(USUARIOS.admin)
    const d = within(screen.getByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Nova' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'a@x.co' } })
    fireEvent.change(d.getByLabelText(/^Senha inicial/), { target: { value: '12345678' } })
    fireEvent.change(d.getByLabelText(/^Confirmar senha/), { target: { value: '12345678' } })
    fireEvent.click(d.getByRole('button', { name: /Criar usuário/ }))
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
    abrirForm(USUARIOS.superadmin, unicoAdmin, [unicoAdmin, operador])
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/Papel/), { target: { value: 'operador' } })
    expect(screen.getByRole('status').textContent).toMatch(/último administrador ativo/)
  })
})
