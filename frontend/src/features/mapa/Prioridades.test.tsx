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
  it('mostra UMA mensagem ("Nenhuma lixeira precisa de coleta no momento."), sem inventar nenhum item', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: 99 }), resumo(2)], coordenadas: { 1: CAMPUS, 2: OUTRO }, alertas: [] })
    abrir()
    expect(await screen.findByText('Nenhuma lixeira precisa de coleta no momento.')).toBeTruthy()
    expect(screen.queryByText(/Precisam de (coleta|verificação)/)).toBeNull()
    expect(screen.queryByRole('heading', { name: /Prioridades de coleta —/ })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Fila de prioridades' })).toBeNull()
    expect(screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent).toContain('0 pontos na fila de prioridades')
  })

  it('uma lixeira cheia (99 %) SEM alerta aberto NÃO entra na fila: a fila é de alertas, não de ocupação', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: 99 })], coordenadas: { 1: CAMPUS }, alertas: [] })
    abrir()
    await screen.findByText('Nenhuma lixeira precisa de coleta no momento.')
    expect(screen.queryByText(/REN-001.*prioridade/i)).toBeNull()
  })

  it('o histórico (alertas resolvidos) nunca entra: a consulta pede SÓ os abertos', async () => {
    const vistas = redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS }, alertas: [] })
    abrir()
    await screen.findByText('Nenhuma lixeira precisa de coleta no momento.')
    const consultas = vistas.filter((v) => v.url.startsWith('/api/v1/alertas?'))
    expect(consultas.length).toBeGreaterThan(0)
    for (const c of consultas) expect(new URLSearchParams(c.url.split('?')[1]).get('situacao')).toBe('aberto')
  })
})

describe('ordem e lista única', () => {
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
    // Uma entrada, uma linha de alerta (a do mais grave, "Crítico" no selo); o de atenção não se repete.
    expect(within(ren5).getAllByText(/Alerta há/)).toHaveLength(1)
    expect(within(ren5).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('o contador do topo conta lixeiras, não alertas', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas: [aberto(5, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(5, 'critico', '2026-11-02T10:00:00.000Z')] })
    abrir()
    await fila()
    expect(screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent).toContain('1 ponto na fila de prioridades')
  })

  it('é ordem de leitura: nenhuma rota, ETA ou tempo estimado é inventado', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas: [aberto(5, 'critico', '2026-11-02T10:00:00.000Z')] })
    abrir()
    await fila()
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
    await screen.findByText('Nenhuma lixeira precisa de coleta no momento.')
    const consulta = vistas.find((v) => v.url.startsWith('/api/v1/alertas?'))!
    expect(new URLSearchParams(consulta.url.split('?')[1]).get('por_pagina')).toBe('100')
  })
})

describe('conectividade ≠ atualidade da leitura ≠ prioridade', () => {
  it('dispositivo OFFLINE com alerta crítico: o alerta CONTINUA na lista, só com a conectividade discreta (sem caixa de aviso)', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { estado: 'critico', ocupacao: 96, conectividade: 'offline' })],
      coordenadas: { 1: CAMPUS },
      alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z')],
    })
    abrir()
    const item = entradas(await fila())[0]!
    expect(item.getAttribute('data-prioridade')).toBe('critico')
    expect(within(item).getByText('96%')).toBeTruthy()
    expect(within(item).getByText('Offline')).toBeTruthy()
    // O aviso de offline saiu desta área: nem "Dispositivo offline — sem comunicação…" nem "pode estar desatualizada".
    expect(within(item).queryByText(/Dispositivo offline/)).toBeNull()
    expect(within(item).queryByText(/sem comunicação/)).toBeNull()
    expect(within(item).queryByText(/desatualizada/)).toBeNull()
    expect(within(item).queryByRole('alert')).toBeNull()
  })

  it('offline: o valor é a ocupação (nunca "Última ocupação registrada") e a idade da leitura e do alerta aparecem', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { estado: 'critico', ocupacao: 96, conectividade: 'offline' })], coordenadas: { 1: CAMPUS }, alertas: [aberto(1, 'critico', '2026-11-02T08:00:00.000Z')] })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).getByText('96%')).toBeTruthy()
    expect(within(item).queryByText('Última ocupação registrada')).toBeNull()
    expect(within(item).getByText(/Leitura há \d+ (dias?|h|min)/)).toBeTruthy()
    expect(within(item).getByText(/Alerta há \d+ (dias?|h|min)/)).toBeTruthy()
  })

  it('o cartão é enxuto: sem a repetição "Crítico aberto em …" nem rótulos de campo "Ocupação"/"Conectividade"', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { estado: 'critico', ocupacao: 96 })],
      coordenadas: { 1: CAMPUS },
      alertas: [aberto(1, 'atencao', '2026-11-02T07:00:00.000Z'), aberto(1, 'critico', '2026-11-02T08:00:00.000Z')],
    })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).queryByText(/aberto em/)).toBeNull()
    expect(within(item).queryByText('Ocupação')).toBeNull()
    expect(within(item).queryByText('Conectividade')).toBeNull()
    expect(within(item).getAllByText(/Alerta há/)).toHaveLength(1) // uma entrada por lixeira, uma linha de alerta
    expect(item.getAttribute('data-prioridade')).toBe('critico')
  })

  it('dispositivo ONLINE com leitura ANTIGA: sem aviso de desatualizada, e a idade da medição é a do medido_em', async () => {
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
    expect(within(item).queryByText(/desatualizada/)).toBeNull()
    expect(within(item).getByText('Online')).toBeTruthy()
    expect(within(item).getByText('88%')).toBeTruthy()
    expect(within(item).getAllByText(/há \d+ dias/).length).toBeGreaterThan(0)
  })

  it('nunca comunicou e sem dispositivo: só a conectividade discreta, sem aviso', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { conectividade: 'nunca_comunicou', estado: 'atencao' }), resumo(2, { dispositivo: null, origem: 'sem_dispositivo', estado: 'atencao' })],
      coordenadas: { 1: CAMPUS, 2: OUTRO },
      alertas: [aberto(1, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T09:00:00.000Z')],
    })
    abrir()
    const itens = entradas(await fila())
    expect(itens).toHaveLength(2)
    expect(within(itens[0]!).getAllByText(/Nunca comunicou|Sem dispositivo/).length).toBeGreaterThan(0)
    expect(within(itens[1]!).getAllByText(/Nunca comunicou|Sem dispositivo/).length).toBeGreaterThan(0)
    for (const item of itens) {
      expect(within(item).queryByText(/desatualizada/)).toBeNull()
      expect(within(item).queryByText(/nunca se comunicou|Sem dispositivo instalado/)).toBeNull()
    }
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
  it('a fila marca o dado simulado pelo selo (a frase explicativa saiu do cartão)', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { origem: 'real', estado: 'atencao' }), resumo(2, { origem: 'simulado', estado: 'atencao' })],
      coordenadas: { 1: CAMPUS, 2: OUTRO },
      alertas: [aberto(1, 'atencao', '2026-11-02T08:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T09:00:00.000Z')],
    })
    abrir()
    const [real, simulada] = entradas(await fila())
    expect(within(real!).getByText('Real')).toBeTruthy()
    expect(within(real!).queryByText('Simulado')).toBeNull()
    expect(within(simulada!).getByText('Simulado')).toBeTruthy()
    expect(within(simulada!).queryByText(/Dados simulados/)).toBeNull()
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
    expect(screen.queryByText('Nenhuma lixeira precisa de coleta no momento.')).toBeNull()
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

describe('UMA lista na tela: "Prioridades de coleta" (Etapa 36)', () => {
  const lixeiras = [
    resumo(1, { estado: 'critico', ocupacao: 98, conectividade: 'offline' }), // offline, a mais cheia de todas
    resumo(2, { estado: 'critico', ocupacao: 94 }),
    resumo(3, { estado: 'atencao', ocupacao: 90 }),
    resumo(4, { estado: 'atencao', ocupacao: 85 }),
    resumo(5, { estado: 'atencao', ocupacao: 75 }),
    resumo(6, { estado: 'atencao', ocupacao: 60, conectividade: 'nunca_comunicou' }),
    resumo(7, { estado: 'normal', ocupacao: 30 }), // sem alerta: fora da lista
  ]
  const coordenadas = { 1: CAMPUS, 2: OUTRO, 3: CAMPUS, 4: OUTRO, 5: CAMPUS, 6: SEM, 7: OUTRO }
  const t = '2026-11-02T08:00:00.000Z'
  const alertas = [1, 2, 3, 4, 5, 6].map((id) => aberto(id, id <= 2 ? 'critico' : 'atencao', t))

  it('um título só, com a contagem de lixeiras, e a explicação curta', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(screen.getByRole('heading', { name: 'Prioridades de coleta — 6 lixeiras' })).toBeTruthy()
    expect(screen.getByText('Da maior para a menor ocupação.')).toBeTruthy()
    expect(screen.queryByText(/Dispositivos offline podem ter níveis desatualizados/)).toBeNull()
  })

  it('NÃO há mais as seções "Precisam de coleta" e "Precisam de verificação"', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(screen.queryByText(/Precisam de coleta/)).toBeNull()
    expect(screen.queryByText(/Precisam de verificação/)).toBeNull()
    expect(screen.queryByText(/Nenhum ponto com comunicação recente/)).toBeNull()
    expect(screen.queryByText(/Estar online indica/)).toBeNull()
    expect(document.querySelectorAll('[data-grupo]')).toHaveLength(0)
  })

  it('singular: "Prioridades de coleta — 1 lixeira"', async () => {
    redeDoMapa({ lixeiras: [lixeiras[1]!], coordenadas: { 2: OUTRO }, alertas: [alertas[1]!] })
    abrir()
    await fila()
    expect(screen.getByRole('heading', { name: 'Prioridades de coleta — 1 lixeira' })).toBeTruthy()
  })

  it('online e offline na MESMA lista, da maior ocupação para a menor: 98 (offline), 94, 90, 85, 75, 60 (nunca comunicou)', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    expect(codigosDaFila(await fila())).toEqual(['REN-001', 'REN-002', 'REN-003', 'REN-004', 'REN-005', 'REN-006'])
  })

  it('a lixeira Normal (REN-007, 30 %) fica fora, e o contador acompanha a lista', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(codigosDaFila(await fila())).not.toContain('REN-007')
    expect(screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent).toContain('6 pontos na fila de prioridades')
  })

  it('a conectividade aparece em CADA cartão, discreta; nenhum cartão traz aviso de ocupação desatualizada', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    const itens = entradas(await fila())
    const por = (cod: string) => itens.find((li) => li.textContent?.includes(cod))!
    expect(within(por('REN-001')).getByText('Offline')).toBeTruthy()
    expect(within(por('REN-002')).getByText('Online')).toBeTruthy()
    expect(within(por('REN-006')).getByText('Nunca comunicou')).toBeTruthy()
    for (const item of itens) expect(within(item).queryByText(/desatualizada|nunca se comunicou/)).toBeNull()
  })

  it('ocupação NÃO confirmada (coleta real posterior): fica na lista, depois das conhecidas, escrita como "aguardando confirmação" e sem 0 %', async () => {
    const naoConfirmada = resumo(1, {
      estado: 'atencao',
      ocupacao: 99,
      ocupacao_operacional: { valor_pct: null, base: 'anterior_a_coleta', referencia_em: '2026-11-03T10:00:00.000Z' },
    })
    redeDoMapa({ lixeiras: [naoConfirmada, resumo(2, { estado: 'atencao', ocupacao: 10 })], coordenadas: { 1: CAMPUS, 2: OUTRO }, alertas: [aberto(1, 'atencao', t), aberto(2, 'atencao', t)] })
    abrir()
    const lista = await fila()
    expect(codigosDaFila(lista)).toEqual(['REN-002', 'REN-001'])
    const item = entradas(lista)[1]!
    expect(within(item).getByText('Ocupação aguardando confirmação')).toBeTruthy()
    expect(item.textContent).not.toMatch(/\b0%/)
  })

  it('ordem estável em empate: o alerta mais antigo primeiro', async () => {
    redeDoMapa({
      lixeiras: [resumo(1, { estado: 'atencao', ocupacao: 90 }), resumo(2, { estado: 'atencao', ocupacao: 90 })],
      coordenadas: { 1: CAMPUS, 2: OUTRO },
      alertas: [aberto(1, 'atencao', '2026-11-02T10:00:00.000Z'), aberto(2, 'atencao', '2026-11-02T08:00:00.000Z')],
    })
    abrir()
    expect(codigosDaFila(await fila())).toEqual(['REN-002', 'REN-001'])
  })

  it('"Traçar ligação" tem o mesmo rótulo para online e offline (não há mais "para verificação")', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    const itens = entradas(await fila())
    const por = (cod: string) => itens.find((li) => li.textContent?.includes(cod))!
    expect(within(por('REN-002')).getByRole('button', { name: 'Traçar ligação até REN-002' })).toBeTruthy()
    await waitFor(() => expect(within(por('REN-001')).getByRole('button', { name: 'Traçar ligação até REN-001' })).toBeTruthy())
    expect(screen.queryByRole('button', { name: /para verificação/ })).toBeNull()
  })

  it('a mais prioritária da ligação é a primeira da lista, mesmo offline', async () => {
    redeDoMapa({ lixeiras, coordenadas, alertas })
    abrir()
    await fila()
    expect(await screen.findByText(/Mais prioritária agora:/)).toBeTruthy()
    const painel = screen.getByRole('region', { name: 'Ligação até a lixeira' })
    expect(painel.textContent).toContain('REN-001')
    expect(painel.textContent).toContain('98% de ocupação')
    // Sem a menção a dispositivo sem comunicação (saiu junto com o aviso dos cartões).
    expect(painel.textContent).not.toContain('sem comunicação')
  })

  it('simulado: o selo Simulado marca o cartão na lista única', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { origem: 'simulado', estado: 'atencao', conectividade: 'offline' })], coordenadas: { 1: CAMPUS }, alertas: [aberto(1, 'atencao', t)] })
    abrir()
    const item = entradas(await fila())[0]!
    expect(within(item).getByText('Simulado')).toBeTruthy()
    expect(within(item).queryByText(/Dados simulados/)).toBeNull()
  })
})
