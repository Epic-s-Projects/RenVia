import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { dispositivoAdm, erroApi, lixeiraDetalhe, lixeiraResumo, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede, type RequisicaoVista } from '@/test/ambiente'
import { CartaoInstalacao } from '@/features/lixeiras/detalhe/componentes/Cartoes'
import { EncerrarInstalacaoDialogo } from './EncerrarInstalacaoDialogo'
import { FormularioInstalacao } from './FormularioInstalacao'

const semDispositivo = lixeiraResumo({ id: 1, codigo: 'REN-001', dispositivo: null, origem: 'sem_dispositivo' })
const ocupada = lixeiraResumo({ id: 2, codigo: 'REN-002' }) // já tem ESP32-001
const desativada = lixeiraResumo({ id: 3, codigo: 'REN-003', ativo: false, dispositivo: null, origem: 'sem_dispositivo' })
const livre = dispositivoAdm({ id: 10, codigo: 'ESP32-010' })
const instalado = dispositivoAdm({ id: 11, codigo: 'ESP32-011', instalacao_ativa: { id: 5, lixeira: { id: 2, codigo: 'REN-002' } } })
const inativo = dispositivoAdm({ id: 12, codigo: 'ESP32-012', ativo: false })
const deOutraOrg = dispositivoAdm({ id: 13, codigo: 'ESP32-013', organizacao: { id: 9, nome: 'Outra' } })

const rotas = (extras: Parameters<typeof simularRede>[0] = []) =>
  simularRede([
    ...extras,
    (r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', [semDispositivo, ocupada, desativada]) : undefined),
    (r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/dispositivos') ? paginaUnica('dispositivos', [livre, instalado, inativo, deOutraOrg]) : undefined),
  ])

const opcoes = (rotulo: RegExp) => within(screen.getByLabelText(rotulo)).getAllByRole('option') as HTMLOptionElement[]

async function abrir(props: { lixeiraId?: number; dispositivoId?: number } = {}) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  renderizar(<FormularioInstalacao aberto aoFechar={() => {}} {...props} />, '/', { usuario: USUARIOS.admin })
  await screen.findByLabelText(/^Lixeira/)
}

describe('instalar a partir da lixeira ou do dispositivo', () => {
  it('a partir da LIXEIRA: ela vem escolhida e travada; os dispositivos indisponíveis ficam esmaecidos com o motivo', async () => {
    rotas()
    await abrir({ lixeiraId: 1 })
    expect((screen.getByLabelText(/^Lixeira/) as HTMLSelectElement).disabled).toBe(true)
    expect((screen.getByLabelText(/^Lixeira/) as HTMLSelectElement).value).toBe('1')
    const d = opcoes(/^Dispositivo/)
    expect(d.find((o) => o.textContent?.includes('ESP32-010'))?.disabled).toBe(false)
    expect(d.find((o) => o.textContent?.includes('ESP32-011'))?.textContent).toMatch(/já instalado em REN-002/)
    expect(d.find((o) => o.textContent?.includes('ESP32-011'))?.disabled).toBe(true)
    expect(d.find((o) => o.textContent?.includes('ESP32-012'))?.textContent).toMatch(/dispositivo desativado/)
    expect(d.find((o) => o.textContent?.includes('ESP32-012'))?.disabled).toBe(true)
  })

  it('só aparecem dispositivos da MESMA organização (o de outra organização nem entra na lista)', async () => {
    rotas()
    await abrir({ lixeiraId: 1 })
    expect(opcoes(/^Dispositivo/).some((o) => o.textContent?.includes('ESP32-013'))).toBe(false)
  })

  it('a partir do DISPOSITIVO: ele vem escolhido e travado; lixeira ocupada ou desativada fica indisponível com o motivo', async () => {
    rotas()
    await abrir({ dispositivoId: 10 })
    expect((screen.getByLabelText(/^Dispositivo/) as HTMLSelectElement).disabled).toBe(true)
    const l = opcoes(/^Lixeira/)
    expect(l.find((o) => o.textContent?.includes('REN-001'))?.disabled).toBe(false)
    expect(l.find((o) => o.textContent?.includes('REN-002'))?.textContent).toMatch(/já tem ESP32-001 instalado/)
    expect(l.find((o) => o.textContent?.includes('REN-002'))?.disabled).toBe(true)
    expect(l.find((o) => o.textContent?.includes('REN-003'))?.textContent).toMatch(/lixeira desativada/)
    expect(l.find((o) => o.textContent?.includes('REN-003'))?.disabled).toBe(true)
  })

  it('os dois caminhos levam ao MESMO POST /instalacoes, com ids como número', async () => {
    const vistas = rotas([(r) => (r.metodo === 'POST' ? resposta(201, { instalacao: { id: 1 } }) : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Instalar agora/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    const post = vistas.find((v) => v.metodo === 'POST')!
    expect(post.url).toBe('/api/v1/instalacoes')
    expect(post.corpo).toEqual({ dispositivo_id: 10, lixeira_id: 1 }) // sem iniciada_em: é sempre agora, definido pelo servidor
  })

  it('409 dispositivo já instalado: explica QUAL é o conflito', async () => {
    rotas([(r) => (r.metodo === 'POST' ? erroApi(409, 'dispositivo_com_instalacao_ativa', 'conflict') : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Instalar agora/ }))
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/dispositivo já está instalado em outra lixeira/)
  })

  it('409 lixeira já com dispositivo: outro conflito, outra mensagem', async () => {
    rotas([(r) => (r.metodo === 'POST' ? erroApi(409, 'lixeira_com_instalacao_ativa', 'conflict') : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Instalar agora/ }))
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/lixeira já tem um dispositivo instalado/)
  })

  it('422 de id do corpo (de outra organização) é IGUAL ao de id inexistente: a tela mostra o texto do servidor, sem insinuar a diferença', async () => {
    rotas([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'x', { dispositivo_id: ['O dispositivo informado não existe.'] }) : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Instalar agora/ }))
    expect(await within(screen.getByRole('dialog')).findByText('O dispositivo informado não existe.')).toBeTruthy()
  })

  it('403 (operador): só a mensagem de permissão, sem erros de campo', async () => {
    rotas([(r) => (r.metodo === 'POST' ? erroApi(403, 'acesso_negado', 'x', { dispositivo_id: ['não deveria aparecer'] }) : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Instalar agora/ }))
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/Seu papel não permite esta ação/)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/não deveria aparecer/)
  })
})

describe('formulário simples: Lixeira → Dispositivo → Observação → Instalar (sem peso)', () => {
  const botaoInstalar = () => screen.getByRole('button', { name: /Instalar agora/ })
  const posts = (v: RequisicaoVista[]) => v.filter((x) => x.metodo === 'POST')
  const corpoDoPost = (v: RequisicaoVista[]) => posts(v)[0]?.corpo as Record<string, unknown>

  it('tem Lixeira, Dispositivo e Observação, nessa ordem, e só esses três controles', async () => {
    rotas()
    await abrir({ lixeiraId: 1 })
    const lixeira = screen.getByLabelText(/^Lixeira/)
    const dispositivo = screen.getByLabelText(/^Dispositivo/)
    const observacao = screen.getByLabelText(/^Observação/)
    const antes = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(antes(lixeira, dispositivo)).toBe(true)
    expect(antes(dispositivo, observacao)).toBe(true)
    // O formulário ficou curto: dois seletores e um campo de texto, nada mais.
    const controles = Array.from(screen.getByRole('dialog').querySelectorAll('input, select, textarea'))
    expect(controles.map((c) => c.tagName)).toEqual(['SELECT', 'SELECT', 'INPUT'])
  })

  it('NÃO existe seção de peso, checkbox de balança, Zero da balança, Fator de calibração, Offset, Escala nem ajuda de calibração', async () => {
    rotas()
    await abrir({ lixeiraId: 1 })
    const dialogo = screen.getByRole('dialog')
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('group')).toBeNull() // o fieldset "Peso (opcional)"
    expect(screen.queryByLabelText(/Zero da balança|Fator de calibração|Offset|Escala/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /^Ajuda/ })).toBeNull()
    expect(dialogo.textContent).not.toMatch(/balança|peso|offset|escala|calibra|recalibrar|HX711/i)
    // Não é CSS: os elementos nem existem no DOM.
    expect(dialogo.querySelector('fieldset, input[type=checkbox]')).toBeNull()
  })

  it('o texto introdutório é curto e sem jargão, e a observação tem o placeholder sugerido', async () => {
    rotas()
    await abrir({ lixeiraId: 1 })
    expect(screen.getByText('Escolha a lixeira e o dispositivo que deseja conectar. Depois da instalação, ele poderá enviar leituras para essa lixeira.')).toBeTruthy()
    expect((screen.getByLabelText(/^Observação/) as HTMLInputElement).placeholder).toBe('Ex.: Instalação inicial ou motivo da troca do dispositivo.')
  })

  it('a observação é OPCIONAL: sem ela o corpo leva só os dois ids, e nunca peso_offset nem peso_escala', async () => {
    const vistas = rotas([(r) => (r.metodo === 'POST' ? resposta(201, { instalacao: { id: 1 } }) : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(botaoInstalar())
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    const corpo = corpoDoPost(vistas)
    expect(corpo).toEqual({ dispositivo_id: 10, lixeira_id: 1 })
    expect('peso_offset' in corpo).toBe(false)
    expect('peso_escala' in corpo).toBe(false)
  })

  it('com observação: vai aparada no corpo, ainda sem nenhum parâmetro de peso', async () => {
    const vistas = rotas([(r) => (r.metodo === 'POST' ? resposta(201, { instalacao: { id: 1 } }) : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText(/^Observação/), { target: { value: '  troca do sensor  ' } })
    fireEvent.click(botaoInstalar())
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(corpoDoPost(vistas)).toEqual({ dispositivo_id: 10, lixeira_id: 1, observacao: 'troca do sensor' })
    expect(JSON.stringify(posts(vistas)[0]?.corpo)).not.toMatch(/peso/)
  })

  it('observação só de espaços não vai no corpo, e o limite de 2000 caracteres continua no campo', async () => {
    const vistas = rotas([(r) => (r.metodo === 'POST' ? resposta(201, { instalacao: { id: 1 } }) : undefined)])
    await abrir({ lixeiraId: 1 })
    expect((screen.getByLabelText(/^Observação/) as HTMLInputElement).maxLength).toBe(2000)
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText(/^Observação/), { target: { value: '   ' } })
    fireEvent.click(botaoInstalar())
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(corpoDoPost(vistas)).toEqual({ dispositivo_id: 10, lixeira_id: 1 })
  })

  it('lixeira e dispositivo continuam obrigatórios (nada é enviado sem eles)', async () => {
    const vistas = rotas()
    await abrir()
    fireEvent.click(botaoInstalar())
    expect(await screen.findByText('Escolha a lixeira.')).toBeTruthy()
    expect(screen.getByText('Escolha o dispositivo.')).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
  })

  it('cada dispositivo continua identificado como (real) ou (simulado), e os indisponíveis mantêm o motivo', async () => {
    simularRede([
      (r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', [semDispositivo]) : undefined),
      (r) =>
        r.metodo === 'GET' && r.url.startsWith('/api/v1/dispositivos')
          ? paginaUnica('dispositivos', [livre, dispositivoAdm({ id: 20, codigo: 'SIM-020', tipo: 'simulado' }), dispositivoAdm({ id: 21, codigo: 'SIM-021', tipo: 'simulado', ativo: false }), instalado])
          : undefined,
    ])
    await abrir({ lixeiraId: 1 })
    const d = opcoes(/^Dispositivo/).map((o) => o.textContent)
    expect(d).toContain('ESP32-010 (real)')
    expect(d).toContain('SIM-020 (simulado)')
    expect(d.find((t) => t?.startsWith('SIM-021'))).toBe('SIM-021 (simulado) — dispositivo desativado')
    expect(d.find((t) => t?.startsWith('ESP32-011'))).toBe('ESP32-011 (real) — já instalado em REN-002')
  })

  it('o erro 422 de um campo do corpo ainda aparece (inclusive um peso_*, que a tela não pede mais, não some em silêncio)', async () => {
    rotas([(r) => (r.metodo === 'POST' ? erroApi(422, 'validacao_falhou', 'x', { peso_offset: ['Informe peso_offset e peso_escala juntos (calibração de peso).'] }) : undefined)])
    await abrir({ lixeiraId: 1 })
    fireEvent.change(screen.getByLabelText(/^Dispositivo/), { target: { value: '10' } })
    fireEvent.click(botaoInstalar())
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/peso_offset/)
  })

  it('cancelar fecha sem enviar nada', async () => {
    const vistas = rotas()
    const fechou = vi.fn()
    document.cookie = 'XSRF-TOKEN=t; path=/'
    renderizar(<FormularioInstalacao aberto aoFechar={fechou} lixeiraId={1} />, '/', { usuario: USUARIOS.admin })
    await screen.findByLabelText(/^Lixeira/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(fechou).toHaveBeenCalledTimes(1)
    expect(posts(vistas)).toHaveLength(0)
  })

  it.each([['claro', false], ['escuro', true]])('tema %s: sem cor fixa', async (_, escuro) => {
    if (escuro) document.documentElement.classList.add('dark')
    rotas()
    await abrir({ lixeiraId: 1 })
    expect(screen.getByRole('dialog').innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|bg-white|text-black/)
    document.documentElement.classList.remove('dark')
  })

  it('layout de celular: uma coluna só, sem grade de calibração e sem largura fixa grande', async () => {
    rotas()
    await abrir({ lixeiraId: 1 })
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.querySelector('.grid')).toBeNull()
    expect(dialogo.innerHTML).not.toMatch(/w-\[\d{3,}px\]|min-w-\[\d{3,}px\]/)
  })
})

describe('encerrar instalação', () => {
  const alvo = { id: 5, codigoLixeira: 'REN-002', codigoDispositivo: 'ESP32-001' }

  it('nomeia dispositivo e lixeira, avisa do 409 do dispositivo e do histórico preservado, e não envia antes de confirmar', () => {
    const vistas = simularRede([])
    renderizar(<EncerrarInstalacaoDialogo instalacao={alvo} aoFechar={() => {}} />, '/', { usuario: USUARIOS.admin })
    const d = screen.getByRole('dialog')
    expect(d.textContent).toMatch(/Encerrar a instalação de ESP32-001/)
    expect(d.textContent).toMatch(/REN-002/)
    expect(d.textContent).toMatch(/encerre depois que ele descarregar a fila/)
    expect(d.textContent).toMatch(/O histórico não é apagado/)
    expect(vistas.filter((v) => v.metodo === 'POST')).toHaveLength(0)
  })

  it('409 periodo_invalido (encerrar no mesmo instante do início) vira orientação clara', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(409, 'periodo_invalido', 'x') : undefined)])
    renderizar(<EncerrarInstalacaoDialogo instalacao={alvo} aoFechar={() => {}} />, '/', { usuario: USUARIOS.admin })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar instalação' }))
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/mesmo instante em que a instalação começou/)
  })

  it('409 instalacao_encerrada (já encerrada por outra pessoa)', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([(r) => (r.metodo === 'POST' ? erroApi(409, 'instalacao_encerrada', 'x') : undefined)])
    renderizar(<EncerrarInstalacaoDialogo instalacao={alvo} aoFechar={() => {}} />, '/', { usuario: USUARIOS.admin })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar instalação' }))
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/já foi encerrada/)
  })

  it('confirmado: POST em /instalacoes/{id}/encerrar', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(200, { instalacao: { id: 5 } }) : undefined)])
    renderizar(<EncerrarInstalacaoDialogo instalacao={alvo} aoFechar={() => {}} />, '/', { usuario: USUARIOS.admin })
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar instalação' }))
    await waitFor(() => expect(vistas.some((v) => v.url === '/api/v1/instalacoes/5/encerrar')).toBe(true))
  })
})

describe('cartão de instalação no detalhe da lixeira', () => {
  it('operador (sem `acoes`) só lê: nenhum botão de instalar ou encerrar', () => {
    renderizar(<CartaoInstalacao lixeira={lixeiraDetalhe()} />)
    expect(screen.queryByRole('button', { name: /Instalar dispositivo|Encerrar instalação/ })).toBeNull()
  })

  it('admin: com instalação ativa oferece encerrar; sem ela, instalar', () => {
    const acoes = { aoInstalar: () => {}, aoEncerrar: () => {} }
    const { unmount } = renderizar(<CartaoInstalacao lixeira={lixeiraDetalhe()} acoes={acoes} />)
    expect(screen.getByRole('button', { name: 'Encerrar instalação' })).toBeTruthy()
    unmount()
    renderizar(<CartaoInstalacao lixeira={lixeiraDetalhe({ instalacao_ativa: null })} acoes={acoes} />)
    expect(screen.getByRole('button', { name: 'Instalar dispositivo' })).toBeTruthy()
  })
})
