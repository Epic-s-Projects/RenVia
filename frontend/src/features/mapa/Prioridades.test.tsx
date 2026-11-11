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
const fila = () => screen.findByRole('list', { name: 'Fila de prioridades de coleta' })
const entradas = (lista: HTMLElement) => within(lista).getAllByRole('listitem').filter((li) => li.hasAttribute('data-prioridade'))
const codigosDaFila = (lista: HTMLElement) => entradas(lista).map((li) => /REN-\d+/.exec(li.textContent ?? '')?.[0])

describe('fila vazia (sem alerta aberto)', () => {
  it('diz que nenhum alerta exige atenção, sem inventar nenhum item', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: 99 }), resumo(2)], coordenadas: { 1: CAMPUS, 2: OUTRO }, alertas: [] })
    abrir()
    expect(await screen.findByText('Nenhum alerta aberto exige atenção no momento')).toBeTruthy()
    expect(screen.getByText(/continuará exibindo aqui as novas ocorrências quando forem registradas/)).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Fila de prioridades de coleta' })).toBeNull()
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

  it('crítico antes de atenção; mesma severidade: o mais antigo primeiro', async () => {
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
    const lixeiras = [resumo(1), resumo(2), resumo(3)]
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
    // E o crítico da página 2 sobe para o topo, mesmo vindo depois.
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
    expect(within(item).getByText(/Sem telemetria recente: o alerta continua aberto e o ponto precisa de verificação/)).toBeTruthy()
    expect(within(item).getByText(/não uma medição atual/)).toBeTruthy()
    expect(within(item).getByText('Offline')).toBeTruthy()
  })

  it('a ocupação é rotulada como "Última medição", nunca como ocupação atual, e traz a idade', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { estado: 'critico', ocupacao: 96, conectividade: 'offline' })], coordenadas: { 1: CAMPUS }, alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z')] })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).getByText('Última medição')).toBeTruthy()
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
    expect(within(item).queryByText(/Sem telemetria recente/)).toBeNull()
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
    for (const item of itens) expect(within(item).getByText(/Sem telemetria recente/)).toBeTruthy()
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
    await waitFor(() => expect(codigosDaFila(screen.getByRole('list', { name: 'Fila de prioridades de coleta' }))).toEqual(['REN-002']))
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
