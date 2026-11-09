import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { erroApi, leitura, lixeiraDetalhe, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { FormularioLixeira } from './FormularioLixeira'

const comLeituras = () => lixeiraDetalhe({ ultima_leitura: leitura({ ocupacao: 50 }) })
const semLeituras = () => lixeiraDetalhe({ ultima_leitura: null })

const campo = (rotulo: RegExp) => within(screen.getByRole('dialog')).getByLabelText(rotulo) as HTMLInputElement

function abrir(lixeira = comLeituras(), usuario = USUARIOS.admin) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  return renderizar(<FormularioLixeira aberto aoFechar={() => {}} lixeira={lixeira} />, '/', { usuario })
}

describe('geometria travada: desabilitada COM explicação, não habilitada esperando o 409', () => {
  it('lixeira com leituras: altura útil e zona morta desabilitadas', () => {
    simularRede([])
    abrir(comLeituras())
    expect(campo(/Altura útil/).disabled).toBe(true)
    expect(campo(/Zona morta/).disabled).toBe(true)
  })

  it('explica POR QUÊ (a ocupação histórica foi calculada com essa geometria) e o caminho (leituras de teste fora do sistema)', () => {
    simularRede([])
    abrir(comLeituras())
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.textContent).toMatch(/Altura útil e zona morta estão travadas/)
    expect(dialogo.textContent).toMatch(/ocupação gravada em cada uma foi calculada com esta geometria/)
    expect(dialogo.textContent).toMatch(/leituras de teste precisam ser removidas do banco de dados/)
    expect(dialogo.textContent).toMatch(/não tem tela nem rota para apagar leituras/)
  })

  it('os outros campos continuam editáveis (limiares, histerese, intervalo, volume)', () => {
    simularRede([])
    abrir(comLeituras())
    for (const rotulo of [/Atenção abre em/, /Crítico abre em/, /Histerese/, /Intervalo de envio/, /Volume útil/, /Descrição/]) expect(campo(rotulo).disabled).toBe(false)
  })

  it('lixeira SEM leituras (ex.: recém-criada): geometria editável e sem aviso de trava', () => {
    simularRede([])
    abrir(semLeituras())
    expect(campo(/Altura útil/).disabled).toBe(false)
    expect(campo(/Zona morta/).disabled).toBe(false)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/estão travadas/)
  })

  it('o PATCH nunca leva a geometria travada, só o que mudou', async () => {
    const vistas = simularRede([(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira: comLeituras() }) : undefined)])
    abrir(comLeituras())
    fireEvent.change(campo(/Atenção abre em/), { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'PATCH')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'PATCH')?.corpo).toEqual({ limiar_atencao: 60 })
  })

  it('se o 409 vier mesmo assim, é informação clara (não erro cru) e o formulário continua aberto', async () => {
    simularRede([(r) => (r.metodo === 'PATCH' ? erroApi(409, 'geometria_com_leituras', 'Geometry cannot change when readings exist') : undefined)])
    abrir(semLeituras()) // a tela achou que não havia leituras (dado velho): o servidor é a garantia
    fireEvent.change(campo(/Altura útil/), { target: { value: '300' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações/ }))
    const aviso = await within(screen.getByRole('dialog')).findByRole('alert')
    expect(aviso.textContent).toMatch(/não podem mudar numa lixeira que já tem leituras/)
    expect(aviso.textContent).not.toMatch(/Geometry cannot change/)
  })
})

describe('formulário de lixeira: erros na ordem do backend', () => {
  it('403 (operador que chegou aqui): só "seu papel não permite", sem erros de campo', async () => {
    simularRede([(r) => (r.metodo === 'PATCH' ? erroApi(403, 'acesso_negado', 'Acesso negado', { descricao: ['inválida'] }) : undefined)])
    abrir(semLeituras())
    fireEvent.change(campo(/Descrição/), { target: { value: 'Outra' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações/ }))
    const dialogo = screen.getByRole('dialog')
    expect((await within(dialogo).findByRole('alert')).textContent).toMatch(/Seu papel não permite esta ação/)
    expect(dialogo.textContent).not.toMatch(/inválida/)
  })

  it('422 mostra o erro no campo', async () => {
    simularRede([(r) => (r.metodo === 'PATCH' ? erroApi(422, 'validacao_falhou', 'x', { codigo: ['O código já existe nesta organização.'] }) : undefined)])
    abrir(semLeituras())
    fireEvent.change(campo(/Código/), { target: { value: 'REN-002' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações/ }))
    expect(await within(screen.getByRole('dialog')).findByText('O código já existe nesta organização.')).toBeTruthy()
  })

  it('404 (lixeira de outra organização ou inexistente): mensagem única', async () => {
    simularRede([(r) => (r.metodo === 'PATCH' ? erroApi(404, 'recurso_nao_encontrado') : undefined)])
    abrir(semLeituras())
    fireEvent.change(campo(/Descrição/), { target: { value: 'Outra' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações/ }))
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/não existe ou não pertence à sua organização/)
  })

  it('validação de cortesia impede o envio de zona morta >= altura (nenhuma requisição sai)', () => {
    const vistas = simularRede([])
    abrir(semLeituras())
    fireEvent.change(campo(/Zona morta/), { target: { value: '260' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações/ }))
    expect(screen.getByText(/menor que a altura útil/)).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'PATCH')).toHaveLength(0)
  })
})

describe('criar lixeira', () => {
  it('admin: não envia organizacao_id; números vão como número JSON', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { lixeira: semLeituras() }) : undefined)])
    renderizar(<FormularioLixeira aberto aoFechar={() => {}} />, '/', { usuario: USUARIOS.admin })
    fireEvent.change(campo(/Código/), { target: { value: 'REN-021' } })
    fireEvent.change(campo(/Descrição/), { target: { value: 'Pátio' } })
    fireEvent.change(campo(/Altura útil/), { target: { value: '260' } })
    fireEvent.change(campo(/Volume útil/), { target: { value: '10,5' } })
    fireEvent.click(screen.getByRole('button', { name: /Criar lixeira/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    const corpo = vistas.find((v) => v.metodo === 'POST')?.corpo as Record<string, unknown>
    expect(corpo).toMatchObject({ codigo: 'REN-021', altura_util_mm: 260, volume_util_l: 10.5, zona_morta_mm: 20, limiar_atencao: 70, latitude: 0 })
    expect(corpo).not.toHaveProperty('organizacao_id')
  })

  it('superadmin: escolhe a organização (obrigatória) e ela vai no corpo', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([
      (r) => (r.metodo === 'POST' ? resposta(201, { lixeira: semLeituras() }) : undefined),
      (r) => (r.url.startsWith('/api/v1/organizacoes') ? paginaUnica('organizacoes', [{ id: 5, nome: 'Org Cinco', ativo: true }, { id: 6, nome: 'Inativa', ativo: false }]) : undefined),
    ])
    renderizar(<FormularioLixeira aberto aoFechar={() => {}} />, '/', { usuario: USUARIOS.superadmin })
    await within(screen.getByRole('dialog')).findByRole('option', { name: 'Org Cinco' })
    expect(within(screen.getByRole('dialog')).queryByRole('option', { name: 'Inativa' })).toBeNull() // organização desativada não recebe cadastro novo
    fireEvent.change(campo(/Código/), { target: { value: 'REN-030' } })
    fireEvent.change(campo(/Descrição/), { target: { value: 'X' } })
    fireEvent.change(campo(/Altura útil/), { target: { value: '300' } })
    fireEvent.change(campo(/Volume útil/), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /Criar lixeira/ }))
    expect(await screen.findByText('Escolha a organização.')).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/Organização/), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /Criar lixeira/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toMatchObject({ organizacao_id: 5, codigo: 'REN-030' })
  })
})
