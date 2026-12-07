import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { dispositivoAdm, erroApi, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { DispositivosPage } from './DispositivosPage'
import { ModalToken } from './ModalToken'

const SEGREDO = '7.Qm9hX2RlbW9uc3RyYWNhb19maWN0aWNpYV8xMjM0NTY3OA'

const lista = (...d: ReturnType<typeof dispositivoAdm>[]) => (r: { metodo: string; url: string }) =>
  r.metodo === 'GET' && r.url.startsWith('/api/v1/dispositivos') ? paginaUnica('dispositivos', d) : undefined

const abrirMenu = (nome: RegExp) => {
  const gatilho = screen.getByRole('button', { name: nome })
  fireEvent.keyDown(gatilho, { key: 'Enter' })
}

/** Procura o segredo em TUDO que poderia guardá-lo: DOM, storages, URL, cache de consultas e de mutações. */
function ondeEstaOSegredo(cliente: ReturnType<typeof renderizar>['cliente']): string[] {
  const achados: string[] = []
  if (document.body.textContent?.includes(SEGREDO)) achados.push('DOM')
  if (JSON.stringify({ ...localStorage }).includes(SEGREDO)) achados.push('localStorage')
  if (JSON.stringify({ ...sessionStorage }).includes(SEGREDO)) achados.push('sessionStorage')
  if (window.location.href.includes(SEGREDO)) achados.push('URL')
  if (JSON.stringify(cliente.getQueryCache().getAll().map((q) => q.state.data)).includes(SEGREDO)) achados.push('cache de consultas')
  if (JSON.stringify(cliente.getMutationCache().getAll().map((m) => m.state)).includes(SEGREDO)) achados.push('cache de mutações')
  return achados
}

describe('ModalToken: o segredo aparece uma vez e não persiste', () => {
  it('mostra o token, avisa que não será mostrado de novo e que o caminho em caso de perda é rotacionar', () => {
    renderizar(<ModalToken emissao={{ codigo: 'ESP32-002', token: SEGREDO, motivo: 'criado' }} aoConcluir={() => {}} />)
    expect(screen.getByTestId('token-em-claro').textContent).toBe(SEGREDO)
    expect(screen.getByText(/não será mostrado de novo/)).toBeTruthy()
    expect(screen.getByText(/rotacionar/)).toBeTruthy()
    expect(screen.getByText(/secrets\.h/)).toBeTruthy()
  })

  it('Esc e clique fora NÃO fecham (um clique errado não pode queimar o único exemplo do segredo)', () => {
    const concluir = vi.fn()
    renderizar(<ModalToken emissao={{ codigo: 'ESP32-002', token: SEGREDO, motivo: 'criado' }} aoConcluir={concluir} />)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByTestId('token-em-claro')).toBeTruthy()
    expect(concluir).not.toHaveBeenCalled()
  })

  it('só conclui depois de copiar ou de confirmar que guardou', async () => {
    const copiar = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: copiar }, configurable: true })
    const concluir = vi.fn()
    renderizar(<ModalToken emissao={{ codigo: 'ESP32-002', token: SEGREDO, motivo: 'criado' }} aoConcluir={concluir} />)
    const botao = screen.getByRole('button', { name: /Concluir e apagar da tela/ }) as HTMLButtonElement
    expect(botao.disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /Copiar token/ }))
    await waitFor(() => expect(botao.disabled).toBe(false))
    expect(copiar).toHaveBeenCalledWith(SEGREDO)
    fireEvent.click(botao)
    expect(concluir).toHaveBeenCalledTimes(1)
  })

  it('se copiar falhar, orienta a copiar à mão e libera pela confirmação manual', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('negado')) }, configurable: true })
    renderizar(<ModalToken emissao={{ codigo: 'ESP32-002', token: SEGREDO, motivo: 'criado' }} aoConcluir={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Copiar token/ }))
    expect(await screen.findByText(/Selecione o texto acima e copie à mão/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox'))
    expect((screen.getByRole('button', { name: /Concluir e apagar da tela/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('rotação lembra que o token ANTERIOR já não funciona', () => {
    renderizar(<ModalToken emissao={{ codigo: 'ESP32-001', token: SEGREDO, motivo: 'rotacionado' }} aoConcluir={() => {}} />)
    expect(screen.getByText(/já não funciona/)).toBeTruthy()
  })

  it('sem emissão, nada do token existe no DOM', () => {
    renderizar(<ModalToken emissao={null} aoConcluir={() => {}} />)
    expect(document.body.textContent).not.toContain(SEGREDO)
  })
})

describe('criar dispositivo: o token não vaza para estado global, storage nem URL', () => {
  it('fluxo completo: cria, mostra o token uma vez, conclui — e o segredo não está em lugar nenhum', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true })
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const novo = dispositivoAdm({ id: 7, codigo: 'ESP32-002' })
    const vistas = simularRede([
      (r) => (r.metodo === 'POST' && r.url === '/api/v1/dispositivos' ? resposta(201, { dispositivo: novo, token: SEGREDO }, { 'Cache-Control': 'no-store' }) : undefined),
      lista(dispositivoAdm()),
    ])
    const { cliente } = renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })

    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'ESP32-002' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'real' } })
    fireEvent.click(within(formulario).getByRole('button', { name: /Criar e emitir token/ }))

    // O token aparece num modal dedicado…
    expect((await screen.findByTestId('token-em-claro')).textContent).toBe(SEGREDO)
    // …o admin NÃO envia organizacao_id (a organização vem da sessão)…
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toEqual({ codigo: 'ESP32-002', tipo: 'real' })
    // …e enquanto o modal está aberto o segredo está SÓ no DOM do modal: nunca em cache, storage ou URL.
    expect(ondeEstaOSegredo(cliente)).toEqual(['DOM'])

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Concluir e apagar da tela/ }))
    await waitFor(() => expect(screen.queryByTestId('token-em-claro')).toBeNull())

    // Depois de concluir, o segredo não existe mais em lugar nenhum.
    expect(ondeEstaOSegredo(cliente)).toEqual([])
  })

  it('a lista (GET) nunca traz token nem token_hash: o que sai da API é só o cadastro', async () => {
    simularRede([lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    await screen.findByText('ESP32-001')
    expect(document.body.textContent).not.toMatch(/\d+\.[A-Za-z0-9_-]{20,}/) // formato do token: <id>.<segredo>
    expect(document.body.textContent).not.toMatch(/token_hash/)
  })

  it('403 na criação (papel) mostra só "seu papel não permite", SEM erros de campo (o corpo nem foi validado)', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(403, 'acesso_negado', 'Acesso negado.', { codigo: ['campo obrigatório'] }) : undefined), lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'X' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'simulado' } })
    fireEvent.click(within(formulario).getByRole('button', { name: /Criar dispositivo/ }))
    const aviso = await within(formulario).findByRole('alert')
    expect(aviso.textContent).toMatch(/Seu papel não permite esta ação/)
    expect(formulario.textContent).not.toMatch(/campo obrigatório/)
    expect(screen.queryByTestId('token-em-claro')).toBeNull()
  })

  it('422 mostra o erro junto ao campo e NÃO abre o modal de token', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'inválido', { codigo: ['O código já está em uso.'] }) : undefined), lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'ESP32-001' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'real' } })
    fireEvent.click(within(formulario).getByRole('button', { name: /Criar e emitir token/ }))
    expect(await within(formulario).findByText('O código já está em uso.')).toBeTruthy()
    expect(screen.queryByTestId('token-em-claro')).toBeNull()
  })

  // Etapa 24 (invertido): antes o superadmin escolhia a organização. Agora só o admin cria, na
  // organização dele: o corpo nunca leva organizacao_id e /organizacoes nunca é consultado.
  it('admin: o corpo NÃO leva organizacao_id e não há seletor de organização', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([
      (r) => (r.metodo === 'POST' ? resposta(201, { dispositivo: dispositivoAdm({ id: 8, codigo: 'SIM-1', tipo: 'simulado' }) }) : undefined),
      lista(),
    ])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    expect(within(formulario).queryByLabelText(/Organização/)).toBeNull()
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'SIM-1' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'simulado' } })
    fireEvent.click(within(formulario).getByRole('button', { name: /Criar dispositivo/ }))
    await screen.findByText('Dispositivo criado')
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toEqual({ codigo: 'SIM-1', tipo: 'simulado' })
    expect(vistas.some((v) => v.url.includes('/organizacoes'))).toBe(false)
  })
})

describe('rotacionar token: confirmação explícita, nomeando o dispositivo', () => {
  const instalado = dispositivoAdm({ id: 1, codigo: 'ESP32-001', instalacao_ativa: { id: 4, lixeira: { id: 1, codigo: 'REN-001' } } })

  it('pede confirmação, avisa que o token atual deixa de valer na hora e NÃO rotaciona antes de confirmar', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([lista(instalado)])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    await screen.findByText('ESP32-001')
    abrirMenu(/Ações de ESP32-001/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Rotacionar token/ }))

    const dialogo = await screen.findByRole('dialog')
    expect(dialogo.textContent).toMatch(/Rotacionar o token de ESP32-001/)
    expect(dialogo.textContent).toMatch(/deixa de valer na hora/)
    expect(dialogo.textContent).toMatch(/instalado em REN-001/)
    expect(within(dialogo).getByRole('button', { name: /Rotacionar token de ESP32-001/ })).toBeTruthy()
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)
  })

  it('confirmado: mostra o NOVO token uma vez, e depois de concluir ele não está em lugar nenhum', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' && r.url === '/api/v1/dispositivos/1/token' ? resposta(200, { dispositivo: instalado, token: SEGREDO }) : undefined), lista(instalado)])
    const { cliente } = renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    await screen.findByText('ESP32-001')
    abrirMenu(/Ações de ESP32-001/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Rotacionar token/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Rotacionar token de ESP32-001/ }))

    expect((await screen.findByTestId('token-em-claro')).textContent).toBe(SEGREDO)
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(1)
    expect(ondeEstaOSegredo(cliente)).toEqual(['DOM'])

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Concluir e apagar da tela/ }))
    await waitFor(() => expect(screen.queryByTestId('token-em-claro')).toBeNull())
    expect(ondeEstaOSegredo(cliente)).toEqual([])
  })

  it('falha na rotação (404) explica, e não abre o modal', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(404, 'recurso_nao_encontrado') : undefined), lista(instalado)])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    await screen.findByText('ESP32-001')
    abrirMenu(/Ações de ESP32-001/)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Rotacionar token/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Rotacionar token de ESP32-001/ }))
    expect((await within(await screen.findByRole('dialog')).findByRole('alert')).textContent).toMatch(/não existe ou não pertence à sua organização/)
    expect(screen.queryByTestId('token-em-claro')).toBeNull()
  })
})

describe('operador: sem acesso à tela de Dispositivos', () => {
  it('vê "sem acesso", não a lista, e nenhuma consulta de dispositivos sai', async () => {
    const vistas = simularRede([lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.operador })
    expect(await screen.findByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(screen.queryByText('ESP32-001')).toBeNull()
    expect(screen.queryByRole('button', { name: /Novo dispositivo/ })).toBeNull()
    await new Promise((r) => setTimeout(r, 50))
    expect(vistas.some((v) => v.url.startsWith('/api/v1/dispositivos'))).toBe(false)
  })
})

describe('admin: estados da lista', () => {
  it('dispositivo sem instalação e nunca comunicou: estados explícitos', async () => {
    simularRede([lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    expect(await screen.findByText('Sem instalação')).toBeTruthy()
    expect(screen.getByText('Nunca comunicou')).toBeTruthy()
  })

  it('RSSI −127 (medido sem Wi-Fi) aparece como "Sem Wi-Fi na medição", e um RSSI válido continua em dBm', async () => {
    simularRede([lista(dispositivoAdm({ rssi: -127 }), dispositivoAdm({ id: 2, codigo: 'ESP32-002', rssi: -55 }))])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    expect(await screen.findByText('Sem Wi-Fi na medição')).toBeTruthy()
    expect(screen.getByText('-55 dBm')).toBeTruthy()
    expect(screen.queryByText('-127 dBm')).toBeNull()
  })
})

describe('criar dispositivo SIMULADO: sem token, sem confirmação de armazenamento', () => {
  const simulado = dispositivoAdm({ id: 9, codigo: 'SIM-009', tipo: 'simulado' })

  async function criarSimulado(extra: Parameters<typeof simularRede>[0] = []) {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' && r.url === '/api/v1/dispositivos' ? resposta(201, { dispositivo: simulado }) : undefined), lista(dispositivoAdm()), ...extra])
    const r = renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'SIM-009' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'simulado' } })
    return { vistas, formulario, ...r }
  }

  it('o formulário diz que nenhum token é mostrado e o botão é "Criar dispositivo"', async () => {
    const { formulario } = await criarSimulado()
    expect(within(formulario).getByRole('button', { name: 'Criar dispositivo' })).toBeTruthy()
    expect(within(formulario).queryByRole('button', { name: /emitir token/ })).toBeNull()
    expect(formulario.textContent).toMatch(/Nenhum token é mostrado/)
  })

  it('mostra uma confirmação simples e orienta: instalar em uma lixeira e abrir o Simulador manual', async () => {
    const { formulario, cliente } = await criarSimulado()
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar dispositivo' }))

    const dialogo = within(await screen.findByRole('dialog', { name: /Dispositivo criado/ }))
    expect(dialogo.getByText('Dispositivo criado')).toBeTruthy()
    expect(dialogo.getByText(/Instale-o em uma lixeira/)).toBeTruthy()
    expect(dialogo.getByText('Simulador manual')).toBeTruthy()
    expect(dialogo.getByRole('link', { name: 'Abrir o Simulador' }).getAttribute('href')).toBe('/simulacao')
    // NADA de token: nem modal, nem checkbox de armazenamento, nem texto de "guardei".
    expect(screen.queryByTestId('token-em-claro')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Guardei o token|Concluir e apagar da tela|não será mostrado de novo/)
    expect(ondeEstaOSegredo(cliente)).toEqual([])
  })

  it('a confirmação fecha livremente (Esc), porque não há segredo a proteger', async () => {
    const { formulario } = await criarSimulado()
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar dispositivo' }))
    const dialogo = await screen.findByRole('dialog', { name: /Dispositivo criado/ })
    fireEvent.keyDown(dialogo, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Dispositivo criado')).toBeNull())
  })

  it('"Instalar em uma lixeira" abre o formulário de instalação já com o dispositivo', async () => {
    const { formulario } = await criarSimulado([(r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', []) : undefined)])
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar dispositivo' }))
    const dialogo = within(await screen.findByRole('dialog', { name: /Dispositivo criado/ }))
    fireEvent.click(dialogo.getByRole('button', { name: 'Instalar em uma lixeira' }))
    await waitFor(() => expect(screen.queryByText('Dispositivo criado')).toBeNull())
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Instalar|instalação/i)
  })

  it('defesa: se a API trouxesse um token (ex.: servidor antigo), ele NUNCA é descartado: vai para o modal seguro', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { dispositivo: simulado, token: SEGREDO }) : undefined), lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'SIM-009' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'simulado' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar dispositivo' }))
    expect((await screen.findByTestId('token-em-claro')).textContent).toBe(SEGREDO)
  })

  it('dispositivo REAL: o fluxo do token (modal + confirmação de armazenamento) continua igual', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true })
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { dispositivo: dispositivoAdm({ id: 7, codigo: 'ESP32-002' }), token: SEGREDO }) : undefined), lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'ESP32-002' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'real' } })
    expect(within(formulario).getByRole('button', { name: 'Criar e emitir token' })).toBeTruthy()
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar e emitir token' }))

    expect((await screen.findByTestId('token-em-claro')).textContent).toBe(SEGREDO)
    expect(screen.getByText(/secrets\.h/)).toBeTruthy()
    expect(screen.getByRole('checkbox')).toBeTruthy()
    expect(screen.getByText(/Guardei o token/)).toBeTruthy()
  })
})

describe('Novo dispositivo: texto e estado do botão de criação conforme o tipo', () => {
  async function abrirFormulario() {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { dispositivo: dispositivoAdm({ id: 7, codigo: 'ESP32-002' }), token: SEGREDO }) : undefined), lista(dispositivoAdm())])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    const botao = () => within(formulario).getByRole('button', { name: /^Criar/ }) as HTMLButtonElement
    const escolherTipo = (valor: string) => fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: valor } })
    const preencherCodigo = (valor: string) => fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: valor } })
    return { vistas, formulario, botao, escolherTipo, preencherCodigo }
  }
  const posts = (vistas: { metodo: string }[]) => vistas.filter((v) => v.metodo === 'POST')

  it('sem tipo: "Criar dispositivo", desabilitado, e a descrição não promete token', async () => {
    const { formulario, botao } = await abrirFormulario()
    expect(botao().textContent).toBe('Criar dispositivo')
    expect(botao().disabled).toBe(true)
    expect(formulario.textContent).not.toMatch(/emite o token|emitir token/)
  })

  it('tipo Real: "Criar e emitir token" habilitado; tipo Simulado: "Criar dispositivo" habilitado', async () => {
    const { botao, escolherTipo } = await abrirFormulario()
    escolherTipo('real')
    expect(botao().textContent).toBe('Criar e emitir token')
    expect(botao().disabled).toBe(false)
    escolherTipo('simulado')
    expect(botao().textContent).toBe('Criar dispositivo')
    expect(botao().disabled).toBe(false)
  })

  it('trocar o tipo atualiza o botão na hora, nos dois sentidos, inclusive voltando a "Selecione…"', async () => {
    const { botao, escolherTipo } = await abrirFormulario()
    escolherTipo('real')
    expect(botao().textContent).toBe('Criar e emitir token')
    escolherTipo('simulado')
    expect(botao().textContent).toBe('Criar dispositivo')
    escolherTipo('real')
    expect(botao().textContent).toBe('Criar e emitir token')
    escolherTipo('')
    expect(botao().textContent).toBe('Criar dispositivo')
    expect(botao().disabled).toBe(true)
  })

  it('sem tipo, nenhum envio acontece (nem pelo botão, nem pelo submit do formulário) e o erro do tipo aparece', async () => {
    const { vistas, formulario, botao, preencherCodigo } = await abrirFormulario()
    preencherCodigo('ESP32-002')
    fireEvent.click(botao())
    fireEvent.submit(formulario.querySelector('form')!)
    expect(await within(formulario).findByText('Escolha o tipo.')).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
    expect(screen.queryByTestId('token-em-claro')).toBeNull()
  })

  it('o código continua obrigatório: com tipo e sem código, nada é enviado', async () => {
    const { vistas, formulario, botao, escolherTipo } = await abrirFormulario()
    escolherTipo('real')
    fireEvent.click(botao())
    expect(await within(formulario).findByText('Informe o código.')).toBeTruthy()
    escolherTipo('simulado')
    fireEvent.click(botao())
    expect(within(formulario).getByText('Informe o código.')).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
  })

  it('durante o envio o botão fica desabilitado ("Salvando…") e dois cliques geram uma única criação', async () => {
    const { vistas, botao, escolherTipo, preencherCodigo } = await abrirFormulario()
    preencherCodigo('ESP32-002')
    escolherTipo('real')
    const criar = botao()
    fireEvent.click(criar)
    fireEvent.click(criar)
    expect(criar.textContent).toBe('Salvando…')
    expect(criar.disabled).toBe(true)
    expect((await screen.findByTestId('token-em-claro')).textContent).toBe(SEGREDO)
    expect(posts(vistas)).toHaveLength(1)
  })
})

describe('dispositivo simulado: sem fluxo de token no dashboard', () => {
  const simulado = dispositivoAdm({ id: 9, codigo: 'SIM-009', tipo: 'simulado' })

  it('o menu de um simulado NÃO oferece token algum; o de um real continua oferecendo "Rotacionar token…"', async () => {
    simularRede([lista(simulado, dispositivoAdm({ id: 1, codigo: 'ESP32-001' }))])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    await screen.findByText('SIM-009')
    abrirMenu(/Ações de SIM-009/)
    expect(await screen.findByRole('menuitem', { name: /Renomear/ })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /token/i })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    abrirMenu(/Ações de ESP32-001/)
    expect(await screen.findByRole('menuitem', { name: /Rotacionar token/ })).toBeTruthy()
  })

  it('nenhum texto da tela de dispositivos cita o simulador Python', async () => {
    simularRede([lista(simulado)])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    await screen.findByText('SIM-009')
    abrirMenu(/Ações de SIM-009/)
    await screen.findByRole('menuitem', { name: /Renomear/ })
    expect(document.body.textContent).not.toMatch(/Python/i)
  })

  it.each([['claro', false], ['escuro', true]])('tema %s: a confirmação do simulado não usa cor fixa', async (_, escuro) => {
    if (escuro) document.documentElement.classList.add('dark')
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' && r.url === '/api/v1/dispositivos' ? resposta(201, { dispositivo: simulado }) : r.metodo === 'POST' ? resposta(200, { dispositivo: simulado, token: SEGREDO }) : undefined), lista(simulado)])
    renderizar(<DispositivosPage />, '/dispositivos', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Novo dispositivo/ }))
    const formulario = await screen.findByRole('dialog')
    fireEvent.change(within(formulario).getByLabelText(/Código/), { target: { value: 'SIM-009' } })
    fireEvent.change(within(formulario).getByLabelText(/Tipo/), { target: { value: 'simulado' } })
    fireEvent.click(within(formulario).getByRole('button', { name: 'Criar dispositivo' }))
    const confirmacao = await screen.findByRole('dialog', { name: /Dispositivo criado/ })
    expect(confirmacao.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|bg-white|text-black/)
    document.documentElement.classList.remove('dark')
  })
})
