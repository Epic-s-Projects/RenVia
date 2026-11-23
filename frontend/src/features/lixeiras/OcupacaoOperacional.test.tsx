import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { leitura, lixeiraDetalhe, lixeiraResumo, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import type { LixeiraDetalhe } from '@/api/tipos'
import { ResumoSelecionada } from '@/features/mapa/ResumoSelecionada'
import { pinosDe } from '@/features/mapa/pontos'
import { htmlDoPino, rotuloDoPino } from '@/features/mapa/marcador'
import { CartaoLixeira } from './componentes/CartaoLixeira'
import { TabelaLixeiras } from './componentes/TabelaLixeiras'
import { DetalheLixeiraPage } from './detalhe/DetalheLixeiraPage'
import { VisualizacaoLixeira } from './detalhe/componentes/VisualizacaoLixeira'

/**
 * Etapa 35 (substitui os testes da Etapa 33): a ocupação OPERACIONAL depois de uma coleta.
 *  - lixeira SIMULADA: 0 % derivado da coleta ("Esvaziada por coleta simulada"), com a última medição ao lado;
 *  - lixeira REAL: "Ocupação aguardando confirmação", sem número, com a última medição ao lado;
 *  - o valor vem do Laravel (`ocupacao_operacional`); nada aqui compara datas, e nada mexe em estado, alertas,
 *    leituras ou coletas (só apresentação).
 * As fixtures derivam `ocupacao_operacional` pela mesma regra do servidor (test/fabricas.ts), só para os testes.
 */

// Os painéis de histórico (Recharts) e de coletas têm testes próprios; aqui não são o assunto.
vi.mock('./historico/PainelHistorico', () => ({ PainelHistorico: () => null }))
vi.mock('@/features/coletas/PainelColetas', () => ({ PainelColetas: () => null }))

// A REN-008: medida em 11/11 às 16h19 (Brasília), coleta em 16/11 às 19h30, 98 %.
const MEDIDO = '2026-11-11T19:19:57.000Z'
const COLETA = '2026-11-16T22:30:25.903Z'
const DEPOIS_DA_COLETA = '2026-11-17T12:00:00.000Z'

type Opcoes = {
  ocupacao?: number
  medidoEm?: string
  coleta?: string | null
  semLeitura?: boolean
  estado?: LixeiraDetalhe['estado']
  conectividade?: 'online' | 'offline'
  tipo?: 'real' | 'simulado'
}

function lixeira({ ocupacao = 98, medidoEm = MEDIDO, coleta = COLETA, semLeitura = false, estado = 'normal', conectividade = 'offline', tipo = 'real' }: Opcoes = {}): LixeiraDetalhe {
  const base = lixeiraDetalhe()
  return lixeiraDetalhe({
    codigo: 'REN-008',
    origem: tipo,
    ultima_leitura: semLeitura ? null : leitura({ ocupacao, medido_em: medidoEm, tipo }),
    ultima_coleta_em: coleta,
    estado,
    instalacao_ativa: {
      ...base.instalacao_ativa!,
      dispositivo: { ...base.instalacao_ativa!.dispositivo, tipo, conectividade, ultimo_contato_em: '2026-11-11T19:20:00.000Z' },
    },
  })
}

function abrirDetalhe(l: LixeiraDetalhe) {
  const vistas = simularRede([
    (r) => (r.metodo === 'GET' && r.url === '/api/v1/lixeiras/1' ? resposta(200, { lixeira: l }) : undefined),
    (r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/alertas') ? paginaUnica('alertas', []) : undefined),
  ])
  renderizar(
    <Routes>
      <Route path="/lixeiras/:id" element={<DetalheLixeiraPage />} />
    </Routes>,
    '/lixeiras/1',
    { usuario: USUARIOS.operador },
  )
  return vistas
}

const medidor = () => within(screen.getByTestId('medidor-ocupacao'))

describe('detalhe: lixeira SIMULADA com coleta posterior à medição (REN-008 simulada)', () => {
  it('mostra 0 % operacional, "Esvaziada por coleta simulada" e a última medição como histórico', async () => {
    abrirDetalhe(lixeira({ tipo: 'simulado' }))
    const nota = await screen.findByTestId('aviso-ocupacao')
    expect(nota.getAttribute('data-base')).toBe('esvaziada')

    expect(screen.getByTestId('medidor-ocupacao').getAttribute('data-base')).toBe('esvaziada')
    expect(screen.getByRole('meter', { name: /Ocupação operacional 0 %, esvaziada por coleta simulada/i }).getAttribute('aria-valuenow')).toBe('0')
    expect(medidor().getByText('0')).toBeTruthy()
    // O 98 % NÃO é a ocupação mostrada: só aparece como informação histórica discreta.
    expect(medidor().queryByText('98')).toBeNull()
    expect(screen.getByTestId('ultima-medicao-historica').textContent).toBe('Última medição antes da coleta: 98%')
    // Identificação SIMULADO preservada.
    expect(screen.getAllByText(/Simulad/i).length).toBeGreaterThan(0)
  })

  it('o aviso diz que o 0 % é derivado da coleta e NÃO uma medição do HC-SR04, com as datas e a última medição', async () => {
    abrirDetalhe(lixeira({ tipo: 'simulado' }))
    const nota = await screen.findByTestId('aviso-ocupacao')
    expect(within(nota).getByText('Esvaziada por coleta simulada')).toBeTruthy()
    expect(nota.textContent).toMatch(/valor operacional derivado da coleta, não uma medição do HC-SR04/)
    expect(nota.textContent).toMatch(/A última medição do sensor \(98%, distância de 140 mm, em 11\/11\/2026/)
    expect(nota.textContent).toMatch(/16\/11\/2026/)
    expect(nota.textContent).toMatch(/Uma nova leitura volta a determinar a ocupação/)
  })

  it('o esquema 2D não desenha enchimento, feixe nem distância: a última distância fica como texto, sem inventar outra', async () => {
    abrirDetalhe(lixeira({ tipo: 'simulado' }))
    await screen.findByTestId('aviso-ocupacao')
    const nota = screen.getByTestId('esquema-depois-da-coleta')
    expect(nota.textContent).toMatch(/Ocupação operacional: 0 %\. Definida pela coleta simulada, não por uma medição/)
    expect(nota.textContent).toMatch(/Última medição do sensor \(distância de 140 mm\): 98 %, antes da coleta/)
    expect(screen.queryByTestId('esquema-material')).toBeNull()
    expect(screen.queryByTestId('esquema-feixe')).toBeNull()
    expect(screen.queryByTestId('esquema-distancia')).toBeNull()
    const dados = within(screen.getByTestId('esquema-dados'))
    expect(dados.getByText('Ocupação operacional')).toBeTruthy()
    expect(dados.getByText('Última distância medida')).toBeTruthy()
    expect(screen.getByTestId('esquema-lixeira').getAttribute('data-ocupacao')).toBe('')
  })

  it('a conectividade segue a comunicação do dispositivo (Offline), independente da coleta', async () => {
    abrirDetalhe(lixeira({ tipo: 'simulado', conectividade: 'offline' }))
    await screen.findByTestId('aviso-ocupacao')
    expect(screen.getAllByText(/Offline/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Online')).toBeNull()
  })
})

describe('detalhe: lixeira REAL com coleta posterior à medição', () => {
  it('mostra "Ocupação aguardando confirmação", sem número, com a última medição como histórico', async () => {
    abrirDetalhe(lixeira({ tipo: 'real' }))
    const nota = await screen.findByTestId('aviso-ocupacao')
    expect(nota.getAttribute('data-base')).toBe('aguardando')

    expect(medidor().getAllByText('Ocupação aguardando confirmação').length).toBeGreaterThan(0)
    expect(screen.getByRole('img', { name: 'Ocupação aguardando confirmação' })).toBeTruthy()
    expect(screen.queryByRole('meter')).toBeNull()
    // Nem 0 % nem o 98 % antigo como ocupação atual.
    expect(medidor().queryByText('0')).toBeNull()
    expect(medidor().queryByText('98')).toBeNull()
    expect(screen.getByTestId('ultima-medicao-historica').textContent).toBe('Última medição antes da coleta: 98%')
    expect(screen.getAllByText(/Real/i).length).toBeGreaterThan(0)
  })

  it('não confunde estado e confirmação: Normal = sem alertas abertos, e o aviso diz que não confirma o esvaziamento', async () => {
    abrirDetalhe(lixeira({ tipo: 'real', estado: 'normal' }))
    const nota = await screen.findByTestId('aviso-ocupacao')
    expect(nota.textContent).toMatch(/O sistema não sabe a ocupação atual e aguarda uma nova leitura do dispositivo: nenhum valor é inventado/)
    expect(nota.textContent).toMatch(/Os alertas foram encerrados pela coleta/)
    expect(nota.textContent).toMatch(/Normal.{1,3} significa apenas que não há alertas abertos, não que o esvaziamento foi confirmado/)
    expect(screen.getByText('Normal significa que não há alertas abertos; a ocupação atual ainda não foi confirmada.')).toBeTruthy()
    expect(screen.getByText('Normal')).toBeTruthy() // o selo continua sendo o estado dos alertas: nada de estado novo
  })

  it('o esquema 2D mostra o estado não confirmado, sem insinuar um nível', async () => {
    abrirDetalhe(lixeira({ tipo: 'real' }))
    await screen.findByTestId('aviso-ocupacao')
    expect(screen.getByTestId('esquema-depois-da-coleta').textContent).toMatch(/Ocupação aguardando confirmação: houve uma coleta depois da última medição/)
    expect(screen.queryByTestId('esquema-material')).toBeNull()
    expect(screen.queryByTestId('esquema-feixe')).toBeNull()
    expect(screen.getByTestId('esquema-depois-da-coleta-desenho').textContent).toMatch(/Aguardando confirmação/)
    expect(within(screen.getByTestId('esquema-dados')).getByText('Aguardando confirmação')).toBeTruthy()
  })

  it('só lê: nenhuma requisição de escrita sai (nada cria alerta, coleta nem leitura)', async () => {
    const vistas = abrirDetalhe(lixeira({ tipo: 'real' }))
    await screen.findByTestId('aviso-ocupacao')
    expect(vistas.filter((v) => v.metodo !== 'GET')).toEqual([])
  })
})

describe('detalhe: quando NÃO há mudança de apresentação', () => {
  it('nova medição DEPOIS da coleta (40 %): volta a valer a medição, sem aviso', async () => {
    abrirDetalhe(lixeira({ ocupacao: 40, medidoEm: DEPOIS_DA_COLETA, tipo: 'simulado' }))
    await screen.findByText('Calculado pelos alertas abertos.')
    expect(screen.queryByTestId('aviso-ocupacao')).toBeNull()
    expect(screen.getByRole('meter', { name: 'Ocupação' }).getAttribute('aria-valuenow')).toBe('40')
    expect(screen.queryByTestId('ultima-medicao-historica')).toBeNull()
    expect(screen.queryByTestId('esquema-depois-da-coleta')).toBeNull()
    expect(screen.getByTestId('esquema-material')).toBeTruthy()
  })

  it.each(['real', 'simulado'] as const)('lixeira %s sem coletas: comportamento de sempre', async (tipo) => {
    abrirDetalhe(lixeira({ coleta: null, tipo }))
    await screen.findByText('Calculado pelos alertas abertos.')
    expect(screen.queryByTestId('aviso-ocupacao')).toBeNull()
    expect(screen.getByRole('meter', { name: 'Ocupação' }).getAttribute('aria-valuenow')).toBe('98')
  })

  it('lixeira sem leituras (mesmo com coleta): "Sem leitura", sem aviso', async () => {
    abrirDetalhe(lixeira({ semLeitura: true }))
    expect((await screen.findAllByText('Sem leitura')).length).toBeGreaterThan(0)
    expect(screen.queryByTestId('aviso-ocupacao')).toBeNull()
    expect(screen.queryByText('Ocupação aguardando confirmação')).toBeNull()
  })

  it('empate de timestamps: coleta no mesmo instante da medição não é "posterior"', async () => {
    abrirDetalhe(lixeira({ coleta: MEDIDO, tipo: 'simulado' }))
    await screen.findByText('Calculado pelos alertas abertos.')
    expect(screen.queryByTestId('aviso-ocupacao')).toBeNull()
  })
})

describe('esquema 2D isolado', () => {
  it('lixeira real/simulada com coleta posterior: nota; sem coleta: sem nota e com enchimento', () => {
    const { unmount } = renderizar(<VisualizacaoLixeira lixeira={lixeira({ tipo: 'simulado' })} />)
    expect(screen.getByTestId('esquema-depois-da-coleta')).toBeTruthy()
    expect(screen.queryByTestId('esquema-material')).toBeNull()
    unmount()
    renderizar(<VisualizacaoLixeira lixeira={lixeira({ coleta: null })} />)
    expect(screen.queryByTestId('esquema-depois-da-coleta')).toBeNull()
    expect(screen.getByTestId('esquema-material')).toBeTruthy()
  })
})

describe('listagem e cartões', () => {
  const resumo = (o: { tipo: 'real' | 'simulado'; coleta: string | null; medido?: string }) =>
    lixeiraResumo({
      codigo: 'REN-008',
      origem: o.tipo,
      ocupacao: 98,
      conectividade: 'offline',
      ultima_coleta_em: o.coleta,
      ultima_leitura: { id: 1, medido_em: o.medido ?? MEDIDO, ocupacao_pct: 98, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: o.tipo } },
    })

  it('tabela, SIMULADA: 0% operacional + "Esvaziada por coleta simulada" + última medição; o 98% não é o valor da linha', () => {
    renderizar(<TabelaLixeiras lixeiras={[resumo({ tipo: 'simulado', coleta: COLETA }), lixeiraResumo({ id: 2, codigo: 'REN-009', ocupacao: 40 })]} mostrarOrganizacao={false} />)
    const linhas = screen.getAllByRole('row')
    const ren8 = linhas.find((l) => l.textContent?.includes('REN-008'))!
    const ren9 = linhas.find((l) => l.textContent?.includes('REN-009'))!
    expect(within(ren8).getByText('0%')).toBeTruthy()
    expect(within(ren8).getByText('Esvaziada por coleta simulada')).toBeTruthy()
    expect(within(ren8).getByText('Última medição antes da coleta: 98%')).toBeTruthy()
    expect(within(ren8).queryByText('98%')).toBeNull()
    expect(within(ren8).getAllByText(/Simulad/i).length).toBeGreaterThan(0)
    // A que não se enquadra segue como sempre.
    expect(within(ren9).getByText('40%')).toBeTruthy()
    expect(within(ren9).queryByTestId('rotulo-ocupacao')).toBeNull()
  })

  it('tabela, REAL: "Ocupação aguardando confirmação", sem número, com a última medição', () => {
    renderizar(<TabelaLixeiras lixeiras={[resumo({ tipo: 'real', coleta: COLETA })]} mostrarOrganizacao={false} />)
    const linha = screen.getAllByRole('row').find((l) => l.textContent?.includes('REN-008'))!
    expect(within(linha).getByTestId('ocupacao-aguardando').textContent).toBe('Ocupação aguardando confirmação')
    expect(within(linha).getByText('Última medição antes da coleta: 98%')).toBeTruthy()
    expect(within(linha).queryByText('98%')).toBeNull()
    expect(within(linha).queryByText('0%')).toBeNull()
  })

  it('cartão, SIMULADA: valor grande 0 e rótulo; REAL: texto de aguardando; sem coleta posterior: nada novo', () => {
    const a = renderizar(<CartaoLixeira lixeira={resumo({ tipo: 'simulado', coleta: COLETA })} mostrarOrganizacao={false} />)
    expect(screen.getByText('0')).toBeTruthy()
    expect(screen.getByText('Esvaziada por coleta simulada')).toBeTruthy()
    expect(screen.getByText('Última medição antes da coleta: 98%')).toBeTruthy()
    expect(screen.queryByText('98')).toBeNull()
    a.unmount()

    const b = renderizar(<CartaoLixeira lixeira={resumo({ tipo: 'real', coleta: COLETA })} mostrarOrganizacao={false} />)
    expect(screen.getByTestId('ocupacao-aguardando').textContent).toBe('Ocupação aguardando confirmação')
    expect(screen.getByText('Última medição antes da coleta: 98%')).toBeTruthy()
    expect(screen.queryByText('98')).toBeNull()
    expect(screen.queryByText('0')).toBeNull()
    expect(screen.getByRole('img', { name: 'Ocupação aguardando confirmação' })).toBeTruthy()
    b.unmount()

    renderizar(<CartaoLixeira lixeira={resumo({ tipo: 'real', coleta: COLETA, medido: DEPOIS_DA_COLETA })} mostrarOrganizacao={false} />)
    expect(screen.getByText('98')).toBeTruthy()
    expect(screen.queryByTestId('rotulo-ocupacao')).toBeNull()
  })

  it('cartão: lixeira sem coletas e lixeira sem leitura não ganham rótulo', () => {
    const { unmount } = renderizar(<CartaoLixeira lixeira={resumo({ tipo: 'real', coleta: null })} mostrarOrganizacao={false} />)
    expect(screen.queryByTestId('rotulo-ocupacao')).toBeNull()
    unmount()
    renderizar(<CartaoLixeira lixeira={lixeiraResumo({ ocupacao: null, ultima_coleta_em: COLETA })} mostrarOrganizacao={false} />)
    expect(screen.queryByTestId('rotulo-ocupacao')).toBeNull()
    expect(screen.getByText('Sem leitura')).toBeTruthy()
  })
})

describe('mapa', () => {
  const coordenadas = (id: number) => new Map([[id, { latitude: -22.35, longitude: -47.38 }]])
  const l = (tipo: 'real' | 'simulado') =>
    lixeiraResumo({
      codigo: 'REN-008',
      origem: tipo,
      ocupacao: 98,
      latitude: -22.35,
      longitude: -47.38,
      ultima_coleta_em: COLETA,
      ultima_leitura: { id: 1, medido_em: MEDIDO, ocupacao_pct: 98, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo } },
    })

  it('pino SIMULADO: ocupação 0, texto "esvaziada por coleta simulada", símbolo 0', () => {
    const [pino] = pinosDe([l('simulado')], coordenadas(1))
    expect(pino!.ocupacao).toBe(0)
    expect(pino!.situacaoOcupacao).toBe('esvaziada')
    expect(rotuloDoPino(pino!)).toContain('0 % (esvaziada por coleta simulada)')
    expect(rotuloDoPino(pino!)).not.toContain('98')
    expect(htmlDoPino({ ...pino!, selecionado: false })).toContain('<span class="pino__valor">0</span>')
  })

  it('pino REAL: sem ocupação (nunca 98 nem 0), texto "aguardando confirmação", símbolo "?"', () => {
    const [pino] = pinosDe([l('real')], coordenadas(1))
    expect(pino!.ocupacao).toBeNull()
    expect(pino!.situacaoOcupacao).toBe('aguardando')
    expect(rotuloDoPino(pino!)).toContain('ocupação aguardando confirmação')
    expect(rotuloDoPino(pino!)).not.toContain('98')
    expect(htmlDoPino({ ...pino!, selecionado: false })).toContain('<span class="pino__valor">?</span>')
  })

  it('sem coleta: o pino e o rótulo são os de sempre (mesma ocupação da listagem)', () => {
    const [pino] = pinosDe([{ ...l('real'), ultima_coleta_em: null, ocupacao_operacional: { valor_pct: 98, base: 'medicao', referencia_em: MEDIDO } }], coordenadas(1))
    expect(pino!.ocupacao).toBe(98)
    expect(pino!.situacaoOcupacao).toBe('medida')
    expect(rotuloDoPino(pino!)).toContain('98 %')
  })

  const props = { coordenadas: { latitude: -22.35, longitude: -47.38 }, situacao: 'localizada' as const, podeEditar: false, aoFechar: () => {}, aoCentralizar: () => {}, aoEditarLocalizacao: () => {} }

  it('resumo selecionado, SIMULADA: 0 + rótulo; REAL: aguardando + nota de que Normal não confirma esvaziamento', () => {
    const a = renderizar(<ResumoSelecionada lixeira={l('simulado')} {...props} />)
    expect(screen.getByText('Esvaziada por coleta simulada')).toBeTruthy()
    expect(screen.getByText('Última medição antes da coleta: 98%')).toBeTruthy()
    expect(screen.queryByTestId('ocupacao-aguardando')).toBeNull()
    a.unmount()

    renderizar(<ResumoSelecionada lixeira={l('real')} {...props} />)
    expect(screen.getByTestId('ocupacao-aguardando').textContent).toBe('Ocupação aguardando confirmação')
    expect(screen.getByText('Normal = sem alertas abertos; o esvaziamento ainda não foi confirmado.')).toBeTruthy()
  })
})
