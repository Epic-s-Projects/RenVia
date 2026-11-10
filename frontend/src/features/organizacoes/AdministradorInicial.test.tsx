import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { Organizacao } from '@/api/tipos'
import { erroApi, organizacao, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { OrganizacoesPage } from './OrganizacoesPage'

/**
 * Administrador INICIAL (Etapa 24), na tela de organizações do superadmin: designar só sem
 * administrador; reemitir a senha e corrigir o e-mail só antes do primeiro acesso; depois da ativação,
 * nada. A senha temporária aparece uma vez e não fica em cache, storage nem URL.
 */

const TEMPORARIA = 'Zp3c-Hn8K-wq2D-Lm6R'

const semAdmin = organizacao({ id: 7, nome: 'Escola Nova', administracao: { situacao: 'sem_administrador', administrador_inicial: null } })
const aguardando = organizacao({
  id: 8,
  nome: 'Escola Pendente',
  administracao: { situacao: 'aguardando_primeiro_acesso', administrador_inicial: { name: 'Diretora', email: 'diretora@escola.co', ativo: true, senha_pendente: true } },
})
const ativa = organizacao({ id: 9, nome: 'FHO' })

const lista = (...o: Organizacao[]) => (r: { metodo: string; url: string }) =>
  r.metodo === 'GET' && r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', o) : undefined

const abrirMenu = (nome: RegExp) => fireEvent.keyDown(screen.getByRole('button', { name: nome }), { key: 'Enter' })

function ondeEstaASenha(cliente: ReturnType<typeof renderizar>['cliente']): string[] {
  const achados: string[] = []
  if (document.body.textContent?.includes(TEMPORARIA)) achados.push('DOM')
  if (JSON.stringify({ ...localStorage, ...sessionStorage }).includes(TEMPORARIA)) achados.push('storage')
  if (window.location.href.includes(TEMPORARIA)) achados.push('URL')
  if (JSON.stringify(cliente.getQueryCache().getAll().map((q) => q.state.data)).includes(TEMPORARIA)) achados.push('cache de consultas')
  if (JSON.stringify(cliente.getMutationCache().getAll().map((m) => m.state)).includes(TEMPORARIA)) achados.push('cache de mutações')
  return achados
}

describe('situação administrativa na lista', () => {
  it('mostra a situação e SÓ nome e e-mail do administrador inicial (nada operacional)', async () => {
    simularRede([lista(semAdmin, aguardando, ativa)])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Nova')
    expect(screen.getByText('Sem administrador')).toBeTruthy()
    expect(screen.getByText('Aguardando primeiro acesso')).toBeTruthy()
    expect(screen.getByText('Administração ativa')).toBeTruthy()
    expect(screen.getByText('Diretora')).toBeTruthy()
    expect(screen.getByText(/diretora@escola\.co/)).toBeTruthy()
    // Nos DADOS de cada organização (as linhas da lista), nada operacional. (O texto explicativo da
    // página cita lixeiras e alertas de propósito, para dizer que eles não ficam visíveis aqui.)
    const linhas = screen.getAllByRole('listitem').map((li) => li.textContent ?? '').join(' ')
    expect(linhas).not.toMatch(/lixeira|dispositivo|alerta|coleta|leitura|ocupa/i)
  })

  it('as ações oferecidas dependem da situação', async () => {
    simularRede([lista(semAdmin, aguardando, ativa)])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Nova')

    abrirMenu(/Ações de Escola Nova/)
    expect(await screen.findByRole('menuitem', { name: /Designar administrador inicial/ })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /Reemitir/ })).toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    abrirMenu(/Ações de Escola Pendente/)
    expect(await screen.findByRole('menuitem', { name: /Reemitir senha temporária/ })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: /Corrigir e-mail do administrador/ })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /Designar/ })).toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    // Depois da ativação: o superadmin não age sobre o administrador.
    abrirMenu(/Ações de FHO/)
    await screen.findByRole('menuitem', { name: /Editar dados/ })
    expect(screen.queryByRole('menuitem', { name: /Designar|Reemitir|Corrigir e-mail/ })).toBeNull()
  })

  it('organização desativada: designar fica indisponível, com o motivo', async () => {
    simularRede([lista({ ...semAdmin, ativo: false })])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Nova')
    abrirMenu(/Ações de Escola Nova/)
    expect((await screen.findByRole('menuitem', { name: /Designar administrador inicial/ })).textContent).toMatch(/Reative a organização/)
  })
})

describe('designar o administrador inicial', () => {
  it('nome e e-mail (sem senha), e a senha temporária aparece UMA vez e some ao concluir', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const designada = { ...aguardando, id: 7, nome: 'Escola Nova' }
    const vistas = simularRede([
      (r) => (r.metodo === 'POST' && r.url === '/api/v1/organizacoes/7/administrador-inicial' ? resposta(201, { organizacao: designada, senha_temporaria: TEMPORARIA }) : undefined),
      lista(semAdmin),
    ])
    const { cliente } = renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Nova')
    abrirMenu(/Ações de Escola Nova/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Designar administrador inicial/ }))

    const d = within(await screen.findByRole('dialog'))
    expect(d.queryByLabelText(/senha/i)).toBeNull()
    expect(screen.getByRole('dialog').textContent).toMatch(/não poderá editá-lo, desativá-lo nem redefinir a senha dele/)
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Diretora' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'diretora@escola.co' } })
    fireEvent.click(d.getByRole('button', { name: /Designar e gerar senha/ }))

    expect((await screen.findByTestId('senha-temporaria-em-claro')).textContent).toBe(TEMPORARIA)
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toEqual({ name: 'Diretora', email: 'diretora@escola.co' })
    expect(ondeEstaASenha(cliente)).toEqual(['DOM'])

    fireEvent.click(screen.getByLabelText(/Copiei ou anotei a senha temporária/))
    fireEvent.click(screen.getByRole('button', { name: /Concluir e apagar da tela/ }))
    await waitFor(() => expect(screen.queryByTestId('senha-temporaria-em-claro')).toBeNull())
    expect(ondeEstaASenha(cliente)).toEqual([])
  })

  it('409 administrador_ja_designado: explica que a gestão passou à organização', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(409, 'administrador_ja_designado', 'x') : undefined), lista(semAdmin)])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Nova')
    abrirMenu(/Ações de Escola Nova/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Designar administrador inicial/ }))
    const d = within(await screen.findByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Nome/), { target: { value: 'Diretora' } })
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'diretora@escola.co' } })
    fireEvent.click(d.getByRole('button', { name: /Designar e gerar senha/ }))
    expect((await d.findByRole('alert')).textContent).toMatch(/já recebeu um administrador/)
    expect(screen.queryByTestId('senha-temporaria-em-claro')).toBeNull()
  })
})

describe('antes do primeiro acesso: reemitir e corrigir', () => {
  it('reemitir: confirmação nomeando o administrador, e a nova senha aparece uma vez', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([
      (r) => (r.metodo === 'POST' && r.url === '/api/v1/organizacoes/8/administrador-inicial/senha' ? resposta(200, { organizacao: aguardando, senha_temporaria: TEMPORARIA }) : undefined),
      lista(aguardando),
    ])
    const { cliente } = renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Pendente')
    abrirMenu(/Ações de Escola Pendente/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Reemitir senha temporária/ }))
    const confirmacao = await screen.findByRole('dialog')
    expect(confirmacao.textContent).toMatch(/Diretora/)
    expect(confirmacao.textContent).toMatch(/anterior deixa de valer/)
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)

    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Gerar nova senha temporária' }))
    expect((await screen.findByTestId('senha-temporaria-em-claro')).textContent).toBe(TEMPORARIA)
    expect(ondeEstaASenha(cliente)).toEqual(['DOM'])
  })

  it('reemitir depois que o administrador ativou (409 administracao_ativada): explica, sem senha', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(409, 'administracao_ativada', 'x') : undefined), lista(aguardando)])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Pendente')
    abrirMenu(/Ações de Escola Pendente/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Reemitir senha temporária/ }))
    const confirmacao = await screen.findByRole('dialog')
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Gerar nova senha temporária' }))
    expect((await within(confirmacao).findByRole('alert')).textContent).toMatch(/já ativou a conta/)
    expect(screen.queryByTestId('senha-temporaria-em-claro')).toBeNull()
  })

  it('corrigir e-mail: PATCH só com o e-mail; nenhuma senha na resposta nem na tela', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([
      (r) => (r.metodo === 'PATCH' && r.url === '/api/v1/organizacoes/8/administrador-inicial' ? resposta(200, { organizacao: aguardando }) : undefined),
      lista(aguardando),
    ])
    renderizar(<OrganizacoesPage />, '/organizacoes', { usuario: USUARIOS.superadmin })
    await screen.findByText('Escola Pendente')
    abrirMenu(/Ações de Escola Pendente/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Corrigir e-mail do administrador/ }))
    const d = within(await screen.findByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^E-mail/), { target: { value: 'diretora@escola-certa.co' } })
    fireEvent.click(d.getByRole('button', { name: /Salvar e-mail/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'PATCH')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'PATCH')?.corpo).toEqual({ email: 'diretora@escola-certa.co' })
    expect(screen.queryByTestId('senha-temporaria-em-claro')).toBeNull()
  })
})
