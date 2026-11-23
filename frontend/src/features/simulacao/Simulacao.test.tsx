import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { LixeiraSimulavel, LixeiraSimulavelDetalhe, ResultadoDoEnvio, SituacaoAlertas, SituacaoNivel } from '@/api/tipos'
import { USUARIOS, renderizar, simularRede, type RequisicaoVista } from '@/test/ambiente'
import { erroApi, resposta } from '@/test/fabricas'
import { SimulacaoPage } from './SimulacaoPage'

/**
 * Simulador manual (Etapa 30). `fetch` SIMULADO: estes testes provam a tela e o contrato do corpo, não a
 * gravação no banco (o backend tem a suíte própria, em renvia_test).
 */

const nivel = (abre: number, fecha: number, extra: Partial<SituacaoNivel> = {}): SituacaoNivel => ({ aberto: false, limiar_abre: abre, limiar_fecha: fecha, ...extra })
const situacao = (extra: Partial<SituacaoAlertas> = {}): SituacaoAlertas => ({
  estado: 'normal', nivel_atencao: nivel(70, 65), nivel_critico: nivel(90, 85), ...extra,
})

const item = (extra: Partial<LixeiraSimulavel> = {}): LixeiraSimulavel => ({
  id: 21,
  codigo: 'REN-021',
  descricao: 'Lixeira de demonstração',
  ativo: true,
  geometria: { altura_util_mm: 260, zona_morta_mm: 20, volume_util_l: 10 },
  resolucao_pct: 0.42,
  limiares: { atencao: 70, critico: 90, histerese_pct: 5 },
  intervalo_envio_s: 900,
  dispositivo: { id: 22, codigo: 'SIM-022', tipo: 'simulado' },
  ultima_leitura: null,
  ocupacao_operacional: { valor_pct: null, base: 'sem_leitura', referencia_em: null },
  historico: { total_leituras: 0, primeira_leitura_em: null },
  ...extra,
})
const detalhe = (extra: Partial<LixeiraSimulavelDetalhe> = {}): LixeiraSimulavelDetalhe => ({ ...item(), alertas: situacao(), ...extra })

const enviado = (extra: Partial<ResultadoDoEnvio['leitura']> = {}, alertas: SituacaoAlertas = situacao()): ResultadoDoEnvio => ({
  leitura: { id: 900, boot_count: 2_000_000_000, sequencia: 0, medido_em: '2026-11-16T18:00:00.123Z', distancia_mm: 32, ocupacao_pedida: 95, ocupacao_gravada: 95, exata: true, ...extra },
  alertas,
})

interface Cenario {
  lista?: LixeiraSimulavel[]
  detalhes?: Record<number, LixeiraSimulavelDetalhe>
  aoEnviar?: (req: RequisicaoVista) => Response | Promise<Response> | undefined
}

function rede({ lista = [item()], detalhes = {}, aoEnviar }: Cenario = {}) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  return simularRede([
    (r) => (r.metodo === 'GET' && r.url === '/api/v1/simulacao/lixeiras' ? resposta(200, { lixeiras: lista }) : undefined),
    (r) => {
      const m = r.metodo === 'GET' && /^\/api\/v1\/simulacao\/lixeiras\/(\d+)$/.exec(r.url)
      if (!m) return undefined
      const d = detalhes[Number(m[1])] ?? { ...(lista.find((l) => l.id === Number(m[1])) ?? item()), alertas: situacao() }
      return resposta(200, { lixeira: d })
    },
    (r) => (r.metodo === 'POST' && /\/leituras$/.test(r.url) ? (aoEnviar?.(r) ?? resposta(201, enviado())) : undefined),
  ])
}

const abrir = (usuario = USUARIOS.admin) => renderizar(<SimulacaoPage />, '/simulacao', { usuario })
const posts = (v: RequisicaoVista[]) => v.filter((x) => x.metodo === 'POST')
const seletor = () => screen.getByRole('combobox') as HTMLSelectElement
const campo = () => screen.getByRole('textbox', { name: /Ocupação desejada/ }) as HTMLInputElement
const botaoEnviar = () => screen.getByRole('button', { name: /Enviar leitura|Enviando/ }) as HTMLButtonElement

async function abrirEEscolher(cenario: Cenario = {}) {
  const vistas = rede(cenario)
  const r = abrir()
  await screen.findByText('REN-021 — Lixeira de demonstração')
  fireEvent.change(seletor(), { target: { value: '21' } })
  await screen.findByRole('region', { name: 'Lixeira escolhida' })
  return { vistas, ...r }
}

afterEach(() => document.documentElement.classList.remove('dark'))

describe('quem vê o simulador', () => {
  it('operador vê "sem acesso" e NENHUMA consulta de simulação sai', () => {
    const vistas = rede()
    abrir(USUARIOS.operador)
    expect(screen.getByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas).toHaveLength(0)
  })

  it('superadmin também não (a tela não é montada)', () => {
    const vistas = rede()
    abrir(USUARIOS.superadmin)
    expect(screen.getByText('Você não tem acesso a esta tela')).toBeTruthy()
    expect(vistas).toHaveLength(0)
  })
})

describe('estados da página', () => {
  it('sem lixeiras elegíveis: orienta a cadastrar e instalar um dispositivo simulado', async () => {
    rede({ lista: [] })
    abrir()
    // A mensagem EXATA pedida, sem nenhuma instrução de configuração ou de servidor.
    expect(await screen.findByText('Não há lixeiras com dispositivos simulados ativos. Cadastre um dispositivo simulado e instale-o em uma lixeira para começar.')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\.env(?![a-z])|SIMULACAO|habilitad|protegid|variável|configuração do servidor/i)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: /Enviar leitura/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Ir para Dispositivos' }).getAttribute('href')).toBe('/dispositivos')
  })

  it('com várias lixeiras, nada vem escolhido (nenhum envio acidental); com uma só, ela vem escolhida', async () => {
    rede({ lista: [item(), item({ id: 22, codigo: 'REN-022' })] })
    abrir()
    await screen.findByText('REN-021 — Lixeira de demonstração')
    expect(seletor().value).toBe('')
    expect(screen.queryByRole('button', { name: /Enviar leitura/ })).toBeNull()
  })

  it('uma só lixeira elegível vem escolhida', async () => {
    rede({ lista: [item()] })
    abrir()
    expect(await screen.findByRole('region', { name: 'Lixeira escolhida' })).toBeTruthy()
    expect(seletor().value).toBe('21')
  })
})

describe('a lixeira escolhida', () => {
  it('mostra o dispositivo SIMULADO, a geometria, a última leitura e a situação inicial dos alertas', async () => {
    await abrirEEscolher({ detalhes: { 21: detalhe({ ultima_leitura: { ocupacao_pct: 40, distancia_mm: 164, medido_em: '2026-11-16T17:00:00.000Z' }, historico: { total_leituras: 12, primeira_leitura_em: '2026-11-16T10:00:00.000Z' } }) } })
    const regiao = within(screen.getByRole('region', { name: 'Lixeira escolhida' }))
    expect(regiao.getByText('REN-021')).toBeTruthy()
    expect(regiao.getByText('Simulado')).toBeTruthy()
    expect(regiao.getByText('dispositivo SIM-022')).toBeTruthy()
    expect(regiao.getByText('260 mm')).toBeTruthy()
    expect(regiao.getByText('20 mm')).toBeTruthy()
    expect(regiao.getByText('0,42 pt/mm')).toBeTruthy()
    expect(regiao.getByText(/^40 %/)).toBeTruthy()
    expect(regiao.getByText('12 leituras')).toBeTruthy()
    expect(screen.getByText('Dados simulados.')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Situação dos alertas' })).toBeTruthy()
  })

  it('mostra a ocupação OPERACIONAL ao lado da última leitura: 0 % depois de coleta simulada, sem apagar a medição', async () => {
    await abrirEEscolher({
      detalhes: {
        21: detalhe({
          ultima_leitura: { ocupacao_pct: 95, distancia_mm: 32, medido_em: '2026-11-16T17:00:00.000Z' },
          ocupacao_operacional: { valor_pct: 0, base: 'coleta_simulada', referencia_em: '2026-11-16T17:10:00.000Z' },
        }),
      },
    })
    const regiao = within(screen.getByRole('region', { name: 'Lixeira escolhida' }))
    expect(regiao.getByText('0 % · esvaziada por coleta simulada')).toBeTruthy()
    expect(regiao.getByText(/^95 %/)).toBeTruthy() // a última leitura continua sendo a medição
  })

  it.each([
    [{ valor_pct: 40, base: 'medicao' as const, referencia_em: '2026-11-16T17:00:00.000Z' }, '40 %'],
    [{ valor_pct: null, base: 'sem_leitura' as const, referencia_em: null }, 'sem leitura'],
  ])('ocupação operacional fora de coleta: %o', async (operacional, texto) => {
    await abrirEEscolher({ detalhes: { 21: detalhe({ ocupacao_operacional: operacional }) } })
    const regiao = within(screen.getByRole('region', { name: 'Lixeira escolhida' }))
    expect(regiao.getByText('Ocupação operacional').nextElementSibling?.textContent).toBe(texto)
  })

  it('oferece o caminho existente para registrar a coleta (a tela da lixeira), sem criar outro fluxo', async () => {
    await abrirEEscolher()
    const link = screen.getByRole('link', { name: 'Registrar coleta desta lixeira' })
    expect(link.getAttribute('href')).toBe('/lixeiras/21')
    expect(screen.queryByRole('button', { name: /coleta/i })).toBeNull()
  })

  it('o histórico respeita o singular ("1 leitura") e o plural', async () => {
    await abrirEEscolher({ detalhes: { 21: detalhe({ historico: { total_leituras: 1, primeira_leitura_em: '2026-11-16T10:00:00.000Z' } }) } })
    expect(within(screen.getByRole('region', { name: 'Lixeira escolhida' })).getByText('1 leitura')).toBeTruthy()
  })

  it('trocar de lixeira zera o resultado do envio anterior', async () => {
    rede({ lista: [item(), item({ id: 22, codigo: 'REN-022' })] })
    abrir()
    await screen.findByText('REN-021 — Lixeira de demonstração')
    fireEvent.change(seletor(), { target: { value: '21' } })
    await screen.findByRole('region', { name: 'Lixeira escolhida' })
    fireEvent.click(botaoEnviar())
    await screen.findByRole('region', { name: 'Resultado do envio' })

    fireEvent.change(seletor(), { target: { value: '22' } })
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Lixeira escolhida' })).getByText('REN-022')).toBeTruthy())
    expect(screen.queryByRole('region', { name: 'Resultado do envio' })).toBeNull()
  })
})

describe('enviar uma leitura', () => {
  it('o corpo leva SÓ a ocupação: nenhum identificador, horário, dispositivo ou origem', async () => {
    const { vistas } = await abrirEEscolher()
    fireEvent.change(campo(), { target: { value: '95' } })
    fireEvent.click(botaoEnviar())

    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.url).toBe('/api/v1/simulacao/lixeiras/21/leituras')
    expect(posts(vistas)[0]?.corpo).toEqual({ ocupacao_pct: 95 })
  })

  it('mostra a pedida, a gravada, a distância e o link para o dashboard', async () => {
    const { vistas } = await abrirEEscolher()
    fireEvent.click(botaoEnviar())
    const resultado = within(await screen.findByRole('region', { name: 'Resultado do envio' }))

    expect(resultado.getByText('Pedida').nextSibling?.textContent).toBe('95 %')
    expect(resultado.getByText('Gravada').nextSibling?.textContent).toBe('95 %')
    expect(resultado.getByText('32 mm')).toBeTruthy()
    expect(resultado.getByText(/simulada/)).toBeTruthy()
    expect(resultado.queryByText('Ocupação aproximada.')).toBeNull()
    expect(resultado.getByRole('link', { name: /Ver REN-021 no dashboard/ }).getAttribute('href')).toBe('/lixeiras/21')
    expect(posts(vistas)).toHaveLength(1)
  })

  it('ocupação aproximada: avisa que a geometria não permite o percentual pedido', async () => {
    await abrirEEscolher({ aoEnviar: () => resposta(201, enviado({ ocupacao_pedida: 50, ocupacao_gravada: 49, distancia_mm: 70, exata: false })) })
    fireEvent.change(campo(), { target: { value: '50' } })
    fireEvent.click(botaoEnviar())
    const resultado = within(await screen.findByRole('region', { name: 'Resultado do envio' }))

    expect(resultado.getByText('Ocupação aproximada.')).toBeTruthy()
    expect(resultado.getByText(/não permite exatamente 50 %/)).toBeTruthy()
    expect(resultado.getByText(/gravou 49 %/)).toBeTruthy()
  })

  it('explica estados e limites: uma leitura abre ou fecha na hora, com histerese (sem "faltam N leituras")', async () => {
    await abrirEEscolher()

    const painel = within(screen.getByRole('region', { name: 'Situação dos alertas' }))
    // Limites de abertura e de fechamento de cada nível, vindos da configuração da lixeira.
    expect(painel.getAllByText('a partir de 90 %').length).toBe(1)
    expect(painel.getAllByText('abaixo de 85 %').length).toBe(1)
    expect(painel.getAllByText('a partir de 70 %').length).toBe(1)
    expect(painel.getAllByText('abaixo de 65 %').length).toBe(1)
    expect(painel.getByText(/Normal:/)).toBeTruthy()
    expect(painel.getByText(/Uma única leitura válida já pode abrir ou fechar um alerta/)).toBeTruthy()
    expect(painel.getByText(/Histerese: depois de aberto/)).toBeTruthy()
    // O vocabulário do debounce acabou.
    expect(document.body.textContent).not.toMatch(/faltam|falta [0-9]|leituras seguidas|debounce|[0-9] de 3/i)
  })

  it('o ESTADO e o Aberto/Fechado são os do Laravel, nunca a ocupação pedida', async () => {
    // Pediu 100 %, mas o Laravel respondeu estado normal (nenhum alerta aberto): a tela mostra o que veio.
    await abrirEEscolher({ aoEnviar: () => resposta(201, enviado({}, situacao({ estado: 'normal' }))) })
    fireEvent.change(campo(), { target: { value: '100' } })
    fireEvent.click(botaoEnviar())

    const painel = within(await screen.findByRole('region', { name: 'Situação dos alertas' }))
    await waitFor(() => expect(painel.getAllByText('Fechado').length).toBe(2))
    expect(painel.getByText('Normal', { selector: 'span.inline-flex' })).toBeTruthy()
    expect(painel.queryByText('Aberto')).toBeNull()
  })

  it('alerta aberto: a resposta do envio mostra o estado e os níveis abertos na hora', async () => {
    const alertas = situacao({ estado: 'critico', nivel_critico: nivel(90, 85, { aberto: true }), nivel_atencao: nivel(70, 65, { aberto: true }) })
    await abrirEEscolher({ aoEnviar: () => resposta(201, enviado({}, alertas)) })
    fireEvent.click(botaoEnviar())

    const painel = within(await screen.findByRole('region', { name: 'Situação dos alertas' }))
    await waitFor(() => expect(painel.getAllByText('Aberto').length).toBe(2))
    expect(painel.getByText('Crítico', { selector: 'span.inline-flex' })).toBeTruthy()
  })

  it('a faixa de histerese: o nível aberto continua Aberto e o fechado continua Fechado (o Laravel decide)', async () => {
    // Depois de 95 → 87: crítico segue aberto (87 >= 85). A tela mostra o que o servidor devolveu.
    const alertas = situacao({ estado: 'critico', nivel_critico: nivel(90, 85, { aberto: true }), nivel_atencao: nivel(70, 65, { aberto: true }) })
    await abrirEEscolher({ aoEnviar: () => resposta(201, enviado({ ocupacao_pedida: 87, ocupacao_gravada: 87 }, alertas)) })
    fireEvent.change(campo(), { target: { value: '87' } })
    fireEvent.click(botaoEnviar())

    const painel = within(await screen.findByRole('region', { name: 'Situação dos alertas' }))
    await waitFor(() => expect(painel.getAllByText('Aberto').length).toBe(2))
  })

  it('o envio invalida o dashboard (lixeiras e alertas) para a leitura aparecer lá', async () => {
    const { cliente } = await abrirEEscolher()
    cliente.setQueryData(['lixeiras'], [])
    cliente.setQueryData(['alertas', 'abertos'], [])

    fireEvent.click(botaoEnviar())
    await screen.findByRole('region', { name: 'Resultado do envio' })

    await waitFor(() => expect(cliente.getQueryState(['lixeiras'])?.isInvalidated).toBe(true))
    expect(cliente.getQueryState(['alertas', 'abertos'])?.isInvalidated).toBe(true)
  })

  it('um clique duplo manda UMA requisição (o botão fica desabilitado enquanto envia)', async () => {
    let liberar: (r: Response) => void = () => {}
    const demorada = new Promise<Response>((resolver) => {
      liberar = resolver
    })
    const { vistas } = await abrirEEscolher({ aoEnviar: () => demorada })

    fireEvent.click(botaoEnviar())
    await waitFor(() => expect(botaoEnviar().disabled).toBe(true))
    expect(botaoEnviar().textContent).toMatch(/Enviando/)
    fireEvent.click(botaoEnviar())
    fireEvent.click(botaoEnviar())
    expect(posts(vistas)).toHaveLength(1)

    liberar(resposta(201, enviado()))
    await screen.findByRole('region', { name: 'Resultado do envio' })
    expect(posts(vistas)).toHaveLength(1)
    expect(botaoEnviar().disabled).toBe(false)
  })

  it('valor inválido desabilita o envio e nada sai (vazio, texto, 101, decimal)', async () => {
    const { vistas } = await abrirEEscolher()
    for (const texto of ['', 'abc', '101', '50,5']) {
      fireEvent.change(campo(), { target: { value: texto } })
      expect(botaoEnviar().disabled).toBe(true)
      expect(screen.getByText('Informe um número inteiro de 0 a 100.')).toBeTruthy()
    }
    expect(posts(vistas)).toHaveLength(0)
  })

  it('os atalhos usam os limiares DA LIXEIRA, e o deslizante acompanha o campo', async () => {
    await abrirEEscolher({ detalhes: { 21: detalhe({ limiares: { atencao: 60, critico: 80, histerese_pct: 5 } }) } })
    fireEvent.click(screen.getByRole('button', { name: 'Crítico · 80 %' }))
    expect(campo().value).toBe('80')
    expect((screen.getByRole('slider', { name: /Ocupação desejada/ }) as HTMLInputElement).value).toBe('80')
    fireEvent.change(screen.getByRole('slider', { name: /Ocupação desejada/ }), { target: { value: '33' } })
    expect(campo().value).toBe('33')
    expect(screen.getByRole('button', { name: 'Atenção · 60 %' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Vazia · 0 %' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cheia · 100 %' })).toBeTruthy()
  })

  it('a tela diz que a ocupação é a PEDIDA, não o estado', async () => {
    await abrirEEscolher()
    expect(screen.getByText(/não o estado da lixeira/)).toBeTruthy()
  })
})

describe('recusas do servidor (por código, em português, sem perder o que foi digitado)', () => {
  it.each([
    ['lixeira_nao_simulada', 409, /nunca envia leituras por dispositivos reais/],
    ['sem_instalacao_ativa', 409, /não tem dispositivo instalado/],
    ['dispositivo_inativo', 409, /dispositivo simulado desta lixeira está desativado/],
    ['leitura_anterior_a_mais_recente', 409, /relógio do servidor está atrás/],
    ['colisao_de_idempotencia', 409, /colidiu com outra já gravada/],
  ])('%s', async (codigo, status, mensagem) => {
    await abrirEEscolher({ aoEnviar: () => erroApi(status, codigo, 'texto do servidor') })
    fireEvent.change(campo(), { target: { value: '88' } })
    fireEvent.click(botaoEnviar())

    expect((await screen.findByRole('alert')).textContent).toMatch(mensagem)
    expect(screen.queryByRole('region', { name: 'Resultado do envio' })).toBeNull()
    expect(campo().value).toBe('88') // o valor continua ali
    expect(botaoEnviar().disabled).toBe(false)
  })

  it('429: o limite de envios por minuto vira mensagem com o tempo de espera', async () => {
    await abrirEEscolher({ aoEnviar: () => new Response(JSON.stringify({ erro: { codigo: 'limite_excedido', mensagem: 'x', detalhes: {} } }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' } }) })
    fireEvent.click(botaoEnviar())
    expect((await screen.findByRole('alert')).textContent).toMatch(/Muitas requisições. Tente de novo em 30 s/)
  })

  it('422 (ocupação inválida no servidor): a mensagem do servidor aparece', async () => {
    await abrirEEscolher({ aoEnviar: () => erroApi(422, 'validacao_falhou', 'x', { ocupacao_pct: ['A ocupação deve estar entre 0 e 100.'] }) })
    fireEvent.click(botaoEnviar())
    expect((await screen.findByRole('alert')).textContent).toMatch(/Confira os campos destacados/)
  })
})

describe('histórico longo: nada muda (não há confirmação, aviso nem bloqueio)', () => {
  const longo = { historico: { total_leituras: 2863, primeira_leitura_em: '2026-10-03T18:59:57.000Z' } }

  it('uma lixeira com milhares de leituras mostra o histórico e envia DIRETO, sem diálogo', async () => {
    const { vistas } = await abrirEEscolher({ detalhes: { 21: detalhe(longo) } })
    expect(within(screen.getByRole('region', { name: 'Lixeira escolhida' })).getByText('2.863 leituras')).toBeTruthy()

    fireEvent.change(campo(), { target: { value: '70' } })
    fireEvent.click(botaoEnviar())

    await screen.findByRole('region', { name: 'Resultado do envio' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts(vistas)).toHaveLength(1)
    expect(posts(vistas)[0]?.corpo).toEqual({ ocupacao_pct: 70 })
  })

  it('a tela afirma que as leituras existentes não são alteradas, e nunca fala em proteção ou ambiente', async () => {
    await abrirEEscolher({ detalhes: { 21: detalhe(longo) } })
    expect(screen.getByText(/Nenhuma leitura existente é alterada/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/protegid|desabilitad|\.env(?![a-z])|SIMULACAO_/i)
  })

  it('várias lixeiras (REN-002 a REN-020) aparecem todas, cada uma com o seu histórico', async () => {
    const lista = Array.from({ length: 19 }, (_, i) => item({ id: i + 2, codigo: `REN-${String(i + 2).padStart(3, '0')}`, descricao: `Demonstração ${i + 2}`, historico: { total_leituras: 2863, primeira_leitura_em: '2026-10-03T18:59:57.000Z' } }))
    rede({ lista })
    abrir()
    await screen.findByText('REN-002 — Demonstração 2')
    expect(Array.from(seletor().options).filter((o) => o.value !== '')).toHaveLength(19)
    expect(screen.getByText('REN-020 — Demonstração 20')).toBeTruthy()
  })
})

describe('temas e telas pequenas', () => {
  it.each([['claro', false], ['escuro', true]])('tema %s: mesmo comportamento e sem cor fixa', async (_, escuro) => {
    if (escuro) document.documentElement.classList.add('dark')
    await abrirEEscolher()
    fireEvent.click(botaoEnviar())
    await screen.findByRole('region', { name: 'Resultado do envio' })
    expect(document.body.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|bg-white|text-black/)
  })

  it('uma coluna no celular (a grade de duas colunas só a partir de lg) e nada com largura fixa grande', async () => {
    await abrirEEscolher()
    const grade = screen.getByRole('region', { name: 'Enviar leitura' }).closest('.grid') as HTMLElement
    expect(grade.className).toMatch(/lg:grid-cols-/)
    expect(grade.className).not.toMatch(/(^|\s)grid-cols-/)
    expect(document.body.innerHTML).not.toMatch(/w-\[\d{3,}px\]|min-w-\[\d{3,}px\]/)
  })

  it('o campo numérico e o deslizante têm nome acessível e o resultado é uma região viva', async () => {
    await abrirEEscolher()
    expect(campo()).toBeTruthy()
    expect(screen.getByRole('slider', { name: /Ocupação desejada/ })).toBeTruthy()
    fireEvent.click(botaoEnviar())
    expect((await screen.findByRole('region', { name: 'Resultado do envio' })).getAttribute('aria-live')).toBe('polite')
  })

  it('nunca mostra token nem campos de dispositivo além do código', async () => {
    await abrirEEscolher()
    fireEvent.click(botaoEnviar())
    await screen.findByRole('region', { name: 'Resultado do envio' })
    expect(document.body.textContent).not.toMatch(/token|boot_count|sequencia/i)
  })
})
