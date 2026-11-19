import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { Alerta, Usuario } from '@/api/tipos'
import { alerta, erroApi, lixeiraResumo } from '@/test/fabricas'
import { USUARIOS, renderizar } from '@/test/ambiente'
import { comMapaComTamanho, marcadores, redeDoMapa } from './ambienteMapa'
import { MapaPage } from './MapaPage'

/** Fila de prioridades de coleta na página do mapa. Rede simulada; nenhum teste toca o `renvia`. */

comMapaComTamanho()

const CAMPUS = { latitude: -22.376, longitude: -47.37 }
const OUTRO = { latitude: -22.4, longitude: -47.3 }
const SEM = { latitude: 0, longitude: 0 }

const codigo = (id: number) => `REN-${String(id).padStart(3, '0')}`
const resumo = (id: number, extra: Parameters<typeof lixeiraResumo>[0] = {}) => lixeiraResumo({ id, codigo: codigo(id), ...extra })
let seq = 100
const aberto = (lixeiraId: number, severidade: 'atencao' | 'critico', abertoEm: string, extra: Partial<Alerta> = {}): Alerta =>
  alerta({
    id: ++seq,
    tipo: severidade === 'critico' ? 'nivel_critico' : 'nivel_atencao',
    severidade,
    aberto_em: abertoEm,
    lixeira: { id: lixeiraId, codigo: codigo(lixeiraId), descricao: 'Pátio', origem: 'real' },
    ...extra,
  })

const abrir = (usuario: Usuario = USUARIOS.admin) => renderizar(<MapaPage />, '/mapa', { usuario })
const fila = () => screen.findByRole('group', { name: 'Fila de prioridades' })
const entradas = (lista: HTMLElement) => within(lista).getAllByRole('listitem').filter((li) => li.hasAttribute('data-prioridade'))
const codigosDaFila = (lista: HTMLElement) => entradas(lista).map((li) => /REN-\d+/.exec(li.textContent ?? '')?.[0])

describe('fila vazia (sem alerta aberto)', () => {
  it('diz que nenhum alerta exige atenção, sem inventar nenhum item', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: 99 }), resumo(2)], coordenadas: { 1: CAMPUS, 2: OUTRO }, alertas: [] })
    abrir()
    expect(await screen.findByText('Nenhum alerta aberto exige atenção no momento')).toBeTruthy()
    expect(screen.getByText(/continuará exibindo aqui as novas ocorrências quando forem registradas/)).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Fila de prioridades' })).toBeNull()
    expect(screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent).toContain('0 pontos na fila de prioridades')
  })

  it('uma lixeira cheia (99 %) SEM alerta aberto NÃO entra na fila: a fila é de alertas, não de ocupação', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: 99 })], coordenadas: { 1: CAMPUS }, alertas: [] })
    abrir()
    await screen.findByText('Nenhum alerta aberto exige atenção no momento')
    expect(screen.queryByText(/REN-001.*prioridade/i)).toBeNull()
  })

  it('o histórico (alertas resolvidos) nunca entra: a consulta pede SÓ os abertos', async () => {
    const vistas = redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS }, alertas: [] })
    abrir()
    await screen.findByText('Nenhum alerta aberto exige atenção no momento')
    const consultas = vistas.filter((v) => v.url.startsWith('/api/v1/alertas?'))
    expect(consultas.length).toBeGreaterThan(0)
    for (const c of consultas) expect(new URLSearchParams(c.url.split('?')[1]).get('situacao')).toBe('aberto')
  })
})

describe('ordem e agrupamento', () => {
  const lixeiras = [resumo(3, { estado: 'atencao', ocupacao: 75 }), resumo(5, { estado: 'critico', ocupacao: 93 }), resumo(7, { estado: 'atencao', ocupacao: 82 })]
  const coordenadas = { 3: CAMPUS, 5: OUTRO, 7: { latitude: -22.35, longitude: -47.33 } }

  it('a MAIOR ocupação vem primeiro (Etapa 31): 93 % (crítico), 82 %, 75 %, mesmo com alertas em horários diferentes', async () => {
    redeDoMapa({
      lixeiras,
      coordenadas,
      alertas: [aberto(3, 'atencao', '2026-11-02T09:00:00.000Z'), aberto(7, 'atencao', '2026-11-02T07:00:00.000Z'), aberto(5, 'critico', '2026-11-02T11:00:00.000Z')],
    })
    abrir()
    expect(codigosDaFila(await fila())).toEqual(['REN-005', 'REN-007', 'REN-003'])
  })

  it('UMA entrada por lixeira: atenção + crítico abertos aparecem como UMA entrada, com prioridade CRÍTICO', async () => {
    redeDoMapa({
      lixeiras,
      coordenadas,
      alertas: [aberto(5, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(5, 'critico', '2026-11-02T10:00:00.000Z'), aberto(3, 'atencao', '2026-11-02T09:00:00.000Z')],
    })
    abrir()
    const lista = await fila()
    expect(codigosDaFila(lista)).toEqual(['REN-005', 'REN-003'])
    const ren5 = entradas(lista)[0]!
    expect(ren5.getAttribute('data-prioridade')).toBe('critico')
    // Os dois alertas ficam como contexto da MESMA entrada, o crítico primeiro.
    const linhasDeAlerta = within(ren5).getAllByRole('listitem')
    expect(linhasDeAlerta.map((li) => /Crítico|Atenção/.exec(li.textContent ?? '')?.[0])).toEqual(['Crítico', 'Atenção'])
  })

  it('o contador do topo conta lixeiras, não alertas', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas: [aberto(5, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(5, 'critico', '2026-11-02T10:00:00.000Z')] })
    abrir()
    await fila()
    expect(screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent).toContain('1 ponto na fila de prioridades')
  })

  it('"Posição na fila" é ordem de leitura, não rota: nenhuma rota, ETA ou distância é inventada', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas: [aberto(5, 'critico', '2026-11-02T10:00:00.000Z')] })
    abrir()
    await fila()
    expect(screen.getByText(/É uma ordem de leitura, não uma rota de coleta/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\b(ETA|rota otimizada|rota inteligente|km\b|tempo estimado)/i)
  })
})

describe('paginação dos alertas', () => {
  it('lê TODAS as páginas de alertas abertos: um alerta da página 2 não é omitido', async () => {
    const lixeiras = [resumo(1), resumo(2, { ocupacao: 95 }), resumo(3)]
    const vistas = redeDoMapa({
      lixeiras,
      coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM },
      paginasDeAlertas: [[aberto(1, 'atencao', '2026-11-02T08:00:00.000Z')], [aberto(2, 'critico', '2026-11-02T09:00:00.000Z')], [aberto(3, 'atencao', '2026-11-02T10:00:00.000Z')]],
    })
    abrir()
    const lista = await fila()
    await waitFor(() => expect(codigosDaFila(lista).sort()).toEqual(['REN-001', 'REN-002', 'REN-003']))
    const paginas = vistas.filter((v) => v.url.startsWith('/api/v1/alertas?')).map((v) => new URLSearchParams(v.url.split('?')[1]).get('pagina'))
    expect(paginas).toEqual(expect.arrayContaining(['1', '2', '3']))
    // E a lixeira mais cheia (95 %), que veio na página 2, sobe para o topo.
    expect(codigosDaFila(lista)[0]).toBe('REN-002')
  })

  it('pede o máximo de alertas por página (100), como o contrato permite', async () => {
    const vistas = redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS }, alertas: [] })
    abrir()
    await screen.findByText('Nenhum alerta aberto exige atenção no momento')
    const consulta = vistas.find((v) => v.url.startsWith('/api/v1/alertas?'))!
    expect(new URLSearchParams(consulta.url.split('?')[1]).get('por_pagina')).toBe('100')
  })
})

describe('conectividade ≠ atualidade da leitura ≠ prioridade', () => {
  it('dispositivo OFFLINE com alerta crítico: o alerta CONTINUA na fila, com aviso de verificação', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { estado: 'critico', ocupacao: 96, conectividade: 'offline' })],
      coordenadas: { 1: CAMPUS },
      alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z')],
    })
    abrir()
    const item = entradas(await fila())[0]!
    expect(item.getAttribute('data-prioridade')).toBe('critico')
    expect(within(item).getByText(/Última ocupação registrada: 96%/)).toBeTruthy()
    expect(within(item).getByText(/Dispositivo offline/)).toBeTruthy()
    expect(within(item).getByText(/É necessário verificar a situação no local/)).toBeTruthy()
    expect(within(item).getByText(/este valor não é uma medição atual/)).toBeTruthy()
    expect(within(item).getByText('Offline')).toBeTruthy()
  })

  it('offline: a ocupação é rotulada como "Última ocupação registrada", nunca como ocupação atual, e traz a idade', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { estado: 'critico', ocupacao: 96, conectividade: 'offline' })], coordenadas: { 1: CAMPUS }, alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z')] })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).getByText('Última ocupação registrada')).toBeTruthy()
    expect(within(item).queryByText('Última medição')).toBeNull()
    expect(within(item).getByText('96%')).toBeTruthy()
    expect(within(item).getAllByText(/há \d+ (dias?|h|min)/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/ocupação atual/i)).toBeNull()
  })

  it('dispositivo ONLINE com leitura ANTIGA: sem aviso de silêncio, e a idade da medição é a do medido_em', async () => {
    const antiga = lixeiraResumo({
      id: 1,
      codigo: 'REN-001',
      estado: 'atencao',
      conectividade: 'online',
      ultima_leitura: { id: 9, medido_em: '2026-10-20T10:00:00.000Z', ocupacao_pct: 88, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real' } },
    })
    redeDoMapa({ lixeiras: [antiga], coordenadas: { 1: CAMPUS }, alertas: [aberto(1, 'atencao', '2026-10-20T10:00:00.000Z')] })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).queryByText(/É necessário verificar/)).toBeNull()
    expect(within(item).getByText('Última medição')).toBeTruthy()
    expect(within(item).getByText('Online')).toBeTruthy()
    expect(within(item).getByText('88%')).toBeTruthy()
    // A idade mostrada vem do medido_em (semanas atrás), mesmo com o dispositivo online agora.
    expect(within(item).getAllByText(/há \d+ dias/).length).toBeGreaterThan(0)
  })

  it('nunca comunicou e sem dispositivo também sinalizam verificação', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { conectividade: 'nunca_comunicou', estado: 'atencao' }), resumo(2, { dispositivo: null, origem: 'sem_dispositivo', estado: 'atencao' })],
      coordenadas: { 1: CAMPUS, 2: OUTRO },
      alertas: [aberto(1, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T09:00:00.000Z')],
    })
    abrir()
    const itens = entradas(await fila())
    expect(itens).toHaveLength(2)
    for (const item of itens) expect(within(item).getByText(/É necessário verificar a situação no local/)).toBeTruthy()
  })

  it('sem leitura: "Sem leitura", nunca 0 %', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: null, estado: 'atencao' })], coordenadas: { 1: CAMPUS }, alertas: [aberto(1, 'atencao', '2026-11-02T08:00:00.000Z')] })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).getByText('Sem leitura')).toBeTruthy()
    expect(within(item).queryByText('0%')).toBeNull()
  })
})

describe('REAL × SIMULADO', () => {
  it('a fila marca o dado simulado e NÃO o apresenta como demanda física confirmada', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { origem: 'real', estado: 'atencao' }), resumo(2, { origem: 'simulado', estado: 'atencao' })],
      coordenadas: { 1: CAMPUS, 2: OUTRO },
      alertas: [aberto(1, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T09:00:00.000Z')],
    })
    abrir()
    const [real, simulada] = entradas(await fila())
    expect(within(real!).getByText('Real')).toBeTruthy()
    expect(within(real!).queryByText(/Dados simulados/)).toBeNull()
    expect(within(simulada!).getByText('Simulado')).toBeTruthy()
    expect(within(simulada!).getByText(/Dados simulados: não é uma demanda física confirmada/)).toBeTruthy()
  })
})

describe('localização e integração com o mapa', () => {
  const cenario = () => ({
    lixeiras: [resumo(1, { estado: 'critico', ocupacao: 95 }), resumo(2, { estado: 'atencao', ocupacao: 75 })],
    coordenadas: { 1: CAMPUS, 2: SEM },
    alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T09:00:00.000Z')],
  })

  it('lixeira prioritária SEM localização: continua na fila, diz "Localização não cadastrada" e não oferece centralizar', async () => {
    redeDoMapa(cenario())
    abrir()
    const lista = await fila()
    await waitFor(() => expect(within(entradas(lista)[1]!).getByText('Localização não cadastrada')).toBeTruthy())
    const semLoc = entradas(lista)[1]!
    expect(semLoc.textContent).toContain('REN-002')
    expect(within(semLoc).queryByRole('button', { name: /Centralizar no mapa/ })).toBeNull()
    // E não inventou coordenadas nem marcador: só a REN-001 está no mapa.
    expect(marcadores()).toHaveLength(1)
  })

  it('Admin pode definir a localização direto da fila; Operador não', async () => {
    redeDoMapa(cenario())
    const { unmount } = abrir(USUARIOS.admin)
    const comoAdmin = entradas(await fila())[1]!
    await waitFor(() => expect(within(comoAdmin).getByRole('button', { name: /Definir localização/ })).toBeTruthy())
    unmount()

    redeDoMapa(cenario())
    abrir(USUARIOS.operador)
    const comoOperador = entradas(await fila())[1]!
    await waitFor(() => expect(within(comoOperador).getByText('Localização não cadastrada')).toBeTruthy())
    expect(within(comoOperador).queryByRole('button', { name: /Definir localização/ })).toBeNull()
  })

  it('lixeira prioritária COM localização: "Centralizar no mapa" e link para o detalhe', async () => {
    redeDoMapa(cenario())
    abrir()
    const lista = await fila()
    const ren1 = entradas(lista)[0]!
    await waitFor(() => expect(within(ren1).getByRole('button', { name: /Centralizar no mapa/ })).toBeTruthy())
    expect(within(ren1).getByRole('link', { name: /Abrir detalhe/ }).getAttribute('href')).toBe('/lixeiras/1')
  })

  it('selecionar um item da fila destaca o marcador e abre o resumo', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    const lista = await fila()
    fireEvent.click(within(entradas(lista)[0]!).getByRole('button', { name: 'Selecionar REN-001 no mapa' }))
    expect(await screen.findByRole('region', { name: 'Resumo de REN-001' })).toBeTruthy()
    await waitFor(() => expect(marcadores()[0]!.querySelector('.pino--selecionado')).not.toBeNull())
    expect(entradas(lista)[0]!.getAttribute('aria-current')).toBe('true')
  })

  it('"Centralizar no mapa" leva o mapa ao ponto (o marcador volta ao centro)', async () => {
    redeDoMapa({ ...cenario(), lixeiras: [resumo(1, { estado: 'critico' }), resumo(2, { estado: 'atencao' }), resumo(3)], coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    const ren2 = entradas(await fila()).find((li) => li.textContent?.includes('REN-002'))!
    fireEvent.click(await within(ren2).findByRole('button', { name: /Centralizar no mapa/ }))
    await waitFor(() => {
      const m = marcadores().find((x) => x.title.startsWith('REN-002'))!
      expect(m.style.left).toBe('400px')
      expect(m.style.top).toBe('300px')
    })
  })
})

describe('filtros e falhas', () => {
  it('os filtros valem também para a fila, e "vazio por filtro" é diferente de "sem alertas"', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { estado: 'critico' }), resumo(2, { estado: 'atencao' })],
      coordenadas: { 1: CAMPUS, 2: OUTRO },
      alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T09:00:00.000Z')],
    })
    abrir()
    const lista = await fila()
    expect(codigosDaFila(lista)).toEqual(['REN-001', 'REN-002'])
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por estado' }), { target: { value: 'atencao' } })
    await waitFor(() => expect(codigosDaFila(screen.getByRole('group', { name: 'Fila de prioridades' }))).toEqual(['REN-002']))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar lixeiras' }), { target: { value: 'nada-assim' } })
    expect(await screen.findByText('Nenhum item corresponde aos filtros')).toBeTruthy()
    expect(screen.queryByText('Nenhum alerta aberto exige atenção no momento')).toBeNull()
  })

  it('se os alertas não carregam, a fila avisa e o MAPA continua funcionando', async () => {
    redeDoMapa({
      lixeiras: [resumo(1)],
      coordenadas: { 1: CAMPUS },
      extras: [(r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/alertas?') ? erroApi(500, 'erro_interno', 'x') : undefined)],
    })
    abrir()
    expect(await screen.findByText('Não foi possível carregar os alertas')).toBeTruthy()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy()
  })
})

describe('dois grupos na tela: coleta e verificação (Etapa 31)', () => {
  const lixeiras = [
    resumo(1, { estado: 'critico', ocupacao: 98, conectividade: 'offline' }), // verificação, a mais cheia de todas
    resumo(2, { estado: 'critico', ocupacao: 94 }),
    resumo(3, { estado: 'atencao', ocupacao: 90 }),
    resumo(4, { estado: 'atencao', ocupacao: 85 }),
    resumo(5, { estado: 'atencao', ocupacao: 75 }),
    resumo(6, { estado: 'atencao', ocupacao: 60, conectividade: 'nunca_comunicou' }),
    resumo(7, { estado: 'normal', ocupacao: 30 }), // sem alerta: fora da fila
  ]
  const coordenadas = { 1: CAMPUS, 2: OUTRO, 3: CAMPUS, 4: OUTRO, 5: CAMPUS, 6: SEM, 7: OUTRO }
  const t = '2026-11-02T08:00:00.000Z'
  const alertas = [1, 2, 3, 4, 5, 6].map((id) => aberto(id, id <= 2 ? 'critico' : 'atencao', t))
  const secao = (nome: string) => screen.getByRole('region', { name: nome })
  const codigosDe = (nome: string) => within(secao(nome)).getAllByRole('listitem').filter((li) => li.hasAttribute('data-prioridade')).map((li) => /REN-\d+/.exec(li.textContent ?? '')?.[0])

  it('duas seções com a contagem de pontos de cada uma', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(within(secao('Precisam de coleta')).getByRole('heading', { name: /Precisam de coleta/ }).textContent).toContain('4')
    expect(within(secao('Precisam de verificação')).getByRole('heading', { name: /Precisam de verificação/ }).textContent).toContain('2')
  })

  it('coleta: 94, 90, 85 e 75 % nesta ordem; verificação: 98 e 60 % (a última ocupação conhecida, também da maior para a menor)', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(codigosDe('Precisam de coleta')).toEqual(['REN-002', 'REN-003', 'REN-004', 'REN-005'])
    expect(codigosDe('Precisam de verificação')).toEqual(['REN-001', 'REN-006'])
  })

  it('a verificação mais cheia (98 %) NÃO passa à frente da coleta: o grupo vem primeiro', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    expect(codigosDaFila(await fila())).toEqual(['REN-002', 'REN-003', 'REN-004', 'REN-005', 'REN-001', 'REN-006'])
  })

  it('verificação: "Última ocupação registrada: 98%", dispositivo offline, e o aviso de que não é medição atual', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    const ren1 = within(secao('Precisam de verificação')).getAllByRole('listitem').find((li) => li.textContent?.includes('REN-001') && li.hasAttribute('data-prioridade'))!
    expect(within(ren1).getByText(/Última ocupação registrada: 98%\./)).toBeTruthy()
    expect(within(ren1).getByText(/Dispositivo offline/)).toBeTruthy()
    expect(within(ren1).getByText(/este valor não é uma medição atual/)).toBeTruthy()
    expect(within(ren1).getByRole('button', { name: 'Traçar ligação até REN-001 (verificação)' })).toBeTruthy()
  })

  it('verificação sem leitura: "Sem ocupação registrada", nunca 0 %', async () => {
    redeDoMapa({ lixeiras: [resumo(6, { estado: 'atencao', ocupacao: null, conectividade: 'nunca_comunicou' })], coordenadas: { 6: CAMPUS }, alertas: [aberto(6, 'atencao', t)] })
    abrir()
    await fila()
    const item = within(secao('Precisam de verificação')).getAllByRole('listitem').find((li) => li.hasAttribute('data-prioridade'))!
    expect(within(item).getByText(/Sem ocupação registrada/)).toBeTruthy()
    expect(within(item).getByText(/O dispositivo ainda nunca se comunicou/)).toBeTruthy()
    expect(item.textContent).not.toMatch(/\b0%/)
  })

  it('coleta: sem aviso de verificação, "Última medição" e a ação "Traçar ligação"', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    const ren2 = within(secao('Precisam de coleta')).getAllByRole('listitem').find((li) => li.textContent?.includes('REN-002') && li.hasAttribute('data-prioridade'))!
    expect(within(ren2).getByText('Última medição')).toBeTruthy()
    expect(within(ren2).queryByText(/É necessário verificar/)).toBeNull()
    expect(within(ren2).getByRole('button', { name: 'Traçar ligação até REN-002' })).toBeTruthy()
    expect(within(ren2).getByRole('button', { name: /Centralizar no mapa/ })).toBeTruthy()
    expect(within(ren2).getByRole('link', { name: /Abrir detalhe/ })).toBeTruthy()
  })

  describe('online ≠ medição recente (Etapa 31: nenhum critério de frescor foi inventado)', () => {
    const FRASE = 'Estar online indica comunicação recente do dispositivo, mas não garante que a última medição seja recente.'
    const ANTIGA = { id: 9, medido_em: '2026-10-20T10:00:00.000Z', ocupacao_pct: 88, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real' as const } }

    it('a descrição de "Precisam de coleta" traz a frase de ressalva, e a de verificação não a repete', async () => {
      redeDoMapa({ lixeiras, coordenadas, alertas })
      abrir()
      await fila()
      expect(within(secao('Precisam de coleta')).getByText(new RegExp(FRASE.replace(/\./g, '\\.')))).toBeTruthy()
      expect(within(secao('Precisam de coleta')).queryByText(/a ocupação é uma medição atual/)).toBeNull()
      expect(within(secao('Precisam de verificação')).queryByText(/Estar online indica/)).toBeNull()
    })

    it('online com leitura ANTIGA fica em "coleta" (regra por conectividade mantida) e a idade da medição aparece no item', async () => {
      redeDoMapa({ lixeiras: [resumo(2, { estado: 'atencao', ultima_leitura: ANTIGA })], coordenadas: { 2: CAMPUS }, alertas: [aberto(2, 'atencao', ANTIGA.medido_em)] })
      abrir()
      await fila()
      expect(codigosDe('Precisam de coleta')).toEqual(['REN-002'])
      const item = within(secao('Precisam de coleta')).getAllByRole('listitem').find((li) => li.hasAttribute('data-prioridade'))!
      expect(within(item).getByText('Última medição')).toBeTruthy()
      expect(within(item).getByText('88%')).toBeTruthy()
      // A idade da medição (medido_em) é exibida, não o instante de contato: <time dateTime="medido_em">.
      const tempos = Array.from(item.querySelectorAll('time')).map((t) => t.getAttribute('datetime'))
      expect(tempos).toContain(ANTIGA.medido_em)
      // Nenhuma nova classificação: sem aviso de verificação.
      expect(within(item).queryByText(/É necessário verificar/)).toBeNull()
    })
  })

  it('grupo vazio diz isso em vez de sumir: só verificação → "Nenhum ponto com comunicação recente precisa de coleta agora."', async () => {
    redeDoMapa({ lixeiras: [lixeiras[0]!], coordenadas: { 1: CAMPUS }, alertas: [alertas[0]!] })
    abrir()
    await fila()
    expect(within(secao('Precisam de coleta')).getByText('Nenhum ponto com comunicação recente precisa de coleta agora.')).toBeTruthy()
    expect(codigosDe('Precisam de verificação')).toEqual(['REN-001'])
  })

  it('o painel explica a regra em linguagem simples, sem prometer rota', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(screen.getByText(/da maior ocupação para a menor, separados entre os que têm comunicação recente \(coleta\) e os que precisam de verificação no local/)).toBeTruthy()
    expect(screen.getByText(/É uma ordem de leitura, não uma rota de coleta/)).toBeTruthy()
  })
})
