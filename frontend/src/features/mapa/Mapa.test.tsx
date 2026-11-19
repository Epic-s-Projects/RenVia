import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { Alerta, LixeiraResumo, Usuario } from '@/api/tipos'
import { alerta, lixeiraResumo } from '@/test/fabricas'
import { USUARIOS, renderizar } from '@/test/ambiente'
import { comMapaComTamanho, marcadores, redeDoMapa } from './ambienteMapa'
import { MapaPage } from './MapaPage'

/**
 * Página do mapa (Etapa 25), com o Leaflet DE VERDADE no jsdom e a rede simulada. Nenhum teste toca o
 * banco `renvia`: tudo vem de `fetch` simulado (ambienteMapa.tsx).
 */

comMapaComTamanho()

const CAMPUS = { latitude: -22.376, longitude: -47.37 }
const OUTRO = { latitude: -22.4, longitude: -47.3 }
const SEM = { latitude: 0, longitude: 0 }

const resumo = (id: number, extra: Parameters<typeof lixeiraResumo>[0] = {}) => lixeiraResumo({ id, codigo: `REN-${String(id).padStart(3, '0')}`, ...extra })
const aberto = (lixeiraId: number, severidade: 'atencao' | 'critico', abertoEm = '2026-11-02T10:00:00.000Z', extra: Partial<Alerta> = {}): Alerta =>
  alerta({
    id: lixeiraId * 10 + (severidade === 'critico' ? 2 : 1),
    tipo: severidade === 'critico' ? 'nivel_critico' : 'nivel_atencao',
    severidade,
    aberto_em: abertoEm,
    lixeira: { id: lixeiraId, codigo: `REN-${String(lixeiraId).padStart(3, '0')}`, descricao: 'Pátio', origem: 'real' },
    ...extra,
  })

const abrir = (usuario: Usuario = USUARIOS.admin, rota = '/mapa') => renderizar(<MapaPage />, rota, { usuario })
const esperarMapa = () => screen.findByRole('heading', { name: 'Mapa' })
/** O resumo do topo ("2 de 3 localizadas · 1 sem localização · …"): cada número está num <span>, então compara o texto corrido. */
const resumoDoTopo = () => screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent ?? ''

/** Índice do tile (z/x/y) que contém um ponto. */
function tileDe(lat: number, lng: number, z: number) {
  const n = 2 ** z
  const x = Math.floor(((lng + 180) / 360) * n)
  const rad = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n)
  return `/${z}/${x}/${y}.png`
}
const tiles = () => Array.from(document.querySelectorAll<HTMLImageElement>('img.leaflet-tile'))
const zoomsDosTiles = () => new Set(tiles().map((t) => Number(/\/(\d+)\/\d+\/\d+\.png/.exec(t.getAttribute('src') ?? '')?.[1])))
const temTile = (sufixo: string) => tiles().some((t) => t.getAttribute('src')?.endsWith(sufixo))

/** 20 lixeiras, todas em (0, 0): o banco de desenvolvimento antes de as coordenadas serem cadastradas. */
const vinte = () => Array.from({ length: 20 }, (_, i) => resumo(i + 1))
const todasEmZero = () => Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, SEM]))

describe('estado inicial: nenhuma lixeira com localização (como no banco atual)', () => {
  it('abre com ZERO marcadores e o estado vazio explicando o próximo passo', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir()
    await esperarMapa()
    expect(await screen.findByText('Nenhuma lixeira possui localização cadastrada.')).toBeTruthy()
    expect(screen.getByText(/Defina a localização dos pontos para visualizá-los no mapa/)).toBeTruthy()
    expect(marcadores()).toHaveLength(0)
    // O mapa em si continua disponível (navegação manual).
    expect(document.querySelector('.leaflet-container')).not.toBeNull()
  })

  it('o (0, 0) NUNCA vira marcador, e as 20 aparecem na lista própria "Lixeiras sem localização"', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir()
    const lista = await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(20)
    expect(marcadores()).toHaveLength(0)
    expect(resumoDoTopo()).toContain('0 de 20 localizadas')
  })

  it('o painel já abre em "Sem localização" (é o próximo passo útil), com a contagem', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir()
    await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(screen.getByRole('radio', { name: /Sem localização\s*20/ }).getAttribute('aria-checked')).toBe('true')
  })

  it('Admin: cada lixeira sem localização oferece "Definir localização"', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir(USUARIOS.admin)
    await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(screen.getAllByRole('button', { name: /Definir localização/ })).toHaveLength(20)
  })

  it('Operador: vê a informação, SEM nenhuma ação de localização', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir(USUARIOS.operador)
    await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(screen.queryByRole('button', { name: /Definir localização/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Editar localização/ })).toBeNull()
    expect(screen.getAllByText(/definida por um administrador da organização/).length).toBeGreaterThan(0)
  })

  it('"nenhuma lixeira localizada" não é "nenhuma lixeira cadastrada": sem lixeiras é OUTRO estado, sem mapa', async () => {
    redeDoMapa({ lixeiras: [], coordenadas: {} })
    abrir()
    expect(await screen.findByText('Nenhuma lixeira cadastrada')).toBeTruthy()
    expect(document.querySelector('.leaflet-container')).toBeNull()
  })

  it('sem nenhum ponto, a FHO abre no campus de Araras (zoom 16), e nada é desenhado lá', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir()
    await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    await waitFor(() => expect(temTile(tileDe(-22.3760527, -47.3701092, 16))).toBe(true))
    expect(marcadores()).toHaveLength(0)
  })

  it('OUTRA organização NÃO abre no campus da FHO: abre na vista do Brasil (zoom 4)', async () => {
    redeDoMapa({ lixeiras: vinte(), coordenadas: todasEmZero() })
    abrir({ ...USUARIOS.admin, organizacao: { id: 7, nome: 'Prefeitura de Limeira' } })
    await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    await waitFor(() => expect(zoomsDosTiles()).toEqual(new Set([4])))
    expect(temTile(tileDe(-22.3760527, -47.3701092, 4))).toBe(true) // o Brasil inclui Araras, mas a vista é a do país
    expect(zoomsDosTiles().has(16)).toBe(false)
  })

  it('enquanto a listagem carrega: esqueleto, sem afirmar nada sobre localização', async () => {
    redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS } })
    abrir()
    expect(screen.getByLabelText('Carregando o mapa')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Lixeiras sem localização' })).toBeNull()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
  })
})

describe('marcadores', () => {
  const dois = () => [resumo(1, { estado: 'critico', ocupacao: 95 }), resumo(2, { origem: 'simulado', conectividade: 'offline', ocupacao: 20 }), resumo(3)]

  it('só as lixeiras com localização viram marcador', async () => {
    redeDoMapa({ lixeiras: dois(), coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    expect(resumoDoTopo()).toContain('2 de 3 localizadas')
    expect(resumoDoTopo()).toContain('1 sem localização')
  })

  it('eixo zero com o outro diferente é uma localização válida (não é a sentinela)', async () => {
    redeDoMapa({ lixeiras: [resumo(1), resumo(2)], coordenadas: { 1: { latitude: 0, longitude: -47.4 }, 2: { latitude: -22.4, longitude: 0 } } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
  })

  it('o marcador diz as TRÊS dimensões, separadas: estado, conectividade e origem', async () => {
    redeDoMapa({ lixeiras: dois(), coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    const [critico, simulado] = marcadores()
    expect(critico!.title).toBe('REN-001 · Crítico · 95 % · Online · Real')
    expect(simulado!.title).toBe('REN-002 · Normal · 20 % · Offline · Simulado')
    const pino = (m: HTMLElement) => m.querySelector<HTMLElement>('.pino')!
    expect(pino(critico!).dataset).toMatchObject({ estado: 'critico', origem: 'real', conectividade: 'online' })
    expect(pino(simulado!).dataset).toMatchObject({ estado: 'normal', origem: 'simulado', conectividade: 'offline' })
  })

  it('sem leitura mostra "–" (nunca 0 %)', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: null })], coordenadas: { 1: CAMPUS } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    expect(marcadores()[0]!.querySelector('.pino__valor')!.textContent).toBe('–')
    expect(marcadores()[0]!.title).toMatch(/sem leitura/)
  })

  it('é acessível por teclado: focável e com nome', async () => {
    redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    expect(marcadores()[0]!.getAttribute('tabindex')).toBe('0')
    expect(marcadores()[0]!.getAttribute('role')).toBe('button')
  })

  it('UM marcador: o mapa o centraliza com zoom de rua', async () => {
    redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    await waitFor(() => expect(temTile(tileDe(CAMPUS.latitude, CAMPUS.longitude, 17))).toBe(true))
    // Centralizado no contêiner de 800 × 600.
    expect(marcadores()[0]!.style.left).toBe('400px')
    expect(marcadores()[0]!.style.top).toBe('300px')
  })

  it('VÁRIOS marcadores: o mapa os enquadra todos, com margem', async () => {
    redeDoMapa({ lixeiras: [resumo(1), resumo(2), resumo(3)], coordenadas: { 1: CAMPUS, 2: OUTRO, 3: { latitude: -22.35, longitude: -47.33 } } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(3))
    for (const m of marcadores()) {
      const x = parseFloat(m.style.left)
      const y = parseFloat(m.style.top)
      expect(x, m.title).toBeGreaterThan(0)
      expect(x, m.title).toBeLessThan(800)
      expect(y, m.title).toBeGreaterThan(0)
      expect(y, m.title).toBeLessThan(600)
    }
    // Pontos a ~10 km um do outro: zoom de bairro/cidade, nunca o zoom de rua do ponto único.
    const [zoom] = [...zoomsDosTiles()]
    expect(zoom).toBeLessThan(17)
    expect(zoom).toBeGreaterThan(9)
  })

  it('o (0, 0) no meio de pontos reais não estica o enquadramento até a África', async () => {
    redeDoMapa({ lixeiras: [resumo(1), resumo(2), resumo(3)], coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    expect(Math.min(...zoomsDosTiles())).toBeGreaterThan(9) // enquadrar o Golfo da Guiné exigiria zoom ~4
  })

  it('"Enquadrar pontos" reenquadra depois de o usuário mexer no mapa', async () => {
    redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: /Enquadrar pontos/ }))
    expect(marcadores()[0]!.style.left).toBe('400px')
  })
})

describe('seleção de um marcador', () => {
  const cenario = () => ({
    lixeiras: [resumo(1, { estado: 'critico', ocupacao: 95, descricao: 'Pátio central' }), resumo(2, { origem: 'simulado', conectividade: 'offline', ocupacao: 20 })],
    coordenadas: { 1: CAMPUS, 2: OUTRO },
  })

  it('o clique abre o resumo com SÓ dados existentes e o link para o detalhe', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    fireEvent.click(marcadores()[0]!)

    const resumoCard = await screen.findByRole('region', { name: 'Resumo de REN-001' })
    const r = within(resumoCard)
    expect(r.getByText('REN-001')).toBeTruthy()
    expect(r.getByText('Real')).toBeTruthy()
    expect(r.getByText('Crítico')).toBeTruthy()
    expect(r.getByText('95')).toBeTruthy()
    expect(r.getByText('Online')).toBeTruthy()
    expect(r.getByRole('link', { name: /Abrir detalhe/ }).getAttribute('href')).toBe('/lixeiras/1')
    expect(r.getByText(/-22,376000, -47,370000/)).toBeTruthy()
  })

  it('o marcador selecionado fica destacado', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    fireEvent.click(marcadores()[0]!)
    await screen.findByRole('region', { name: 'Resumo de REN-001' })
    await waitFor(() => expect(marcadores().filter((m) => m.querySelector('.pino--selecionado')).map((m) => m.title)).toEqual([expect.stringContaining('REN-001')]))
  })

  it('o resumo de um ponto simulado e offline diz isso, sem misturar as dimensões', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    fireEvent.click(marcadores()[1]!)
    const r = within(await screen.findByRole('region', { name: 'Resumo de REN-002' }))
    expect(r.getByText('Simulado')).toBeTruthy()
    expect(r.getByText('Offline')).toBeTruthy()
    expect(r.getByText('Normal')).toBeTruthy()
  })

  it('sem leitura: "Sem leitura" e "Nenhuma leitura", nunca 0 %', async () => {
    redeDoMapa({ lixeiras: [resumo(1, { ocupacao: null })], coordenadas: { 1: CAMPUS } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    fireEvent.click(marcadores()[0]!)
    const r = within(await screen.findByRole('region', { name: 'Resumo de REN-001' }))
    expect(r.getByText('Sem leitura')).toBeTruthy()
    expect(r.getByText('Nenhuma leitura')).toBeTruthy()
    expect(r.queryByText('0')).toBeNull()
  })

  it('fechar o resumo remove o destaque', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    fireEvent.click(marcadores()[0]!)
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar resumo' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Resumo de REN-001' })).toBeNull())
    expect(marcadores().some((m) => m.querySelector('.pino--selecionado'))).toBe(false)
  })

  it('um link com ?lixeira=ID (como o "Ver no mapa" do detalhe) já abre selecionada', async () => {
    redeDoMapa(cenario())
    abrir(USUARIOS.admin, '/mapa?lixeira=2')
    expect(await screen.findByRole('region', { name: 'Resumo de REN-002' })).toBeTruthy()
    await waitFor(() => expect(marcadores().some((m) => m.title.startsWith('REN-002') && m.querySelector('.pino--selecionado'))).toBe(true))
  })

  it('Admin vê "Editar localização" no resumo; Operador NÃO', async () => {
    redeDoMapa(cenario())
    const { unmount } = abrir(USUARIOS.admin)
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    fireEvent.click(marcadores()[0]!)
    expect(await screen.findByRole('button', { name: /Editar localização/ })).toBeTruthy()
    unmount()

    redeDoMapa(cenario())
    abrir(USUARIOS.operador)
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    fireEvent.click(marcadores()[0]!)
    await screen.findByRole('region', { name: 'Resumo de REN-001' })
    expect(screen.queryByRole('button', { name: /Editar localização|Definir localização/ })).toBeNull()
  })
})

describe('filtros', () => {
  const lixeiras: LixeiraResumo[] = [
    resumo(1, { estado: 'critico', ocupacao: 95 }),
    resumo(2, { origem: 'simulado', conectividade: 'offline', ocupacao: 20 }),
    resumo(3, { origem: 'simulado', estado: 'atencao', ocupacao: 75 }),
    resumo(4),
  ]
  const coordenadas = { 1: CAMPUS, 2: OUTRO, 3: { latitude: -22.35, longitude: -47.33 }, 4: SEM }
  const titulos = () => marcadores().map((m) => m.title.split(' · ')[0])

  it('busca por código', async () => {
    redeDoMapa({ lixeiras, coordenadas })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(3))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar lixeiras' }), { target: { value: 'ren-002' } })
    await waitFor(() => expect(titulos()).toEqual(['REN-002']))
    expect(screen.getByText(/Mostrando/).textContent).toBe('Mostrando 1 de 4 lixeiras.')
  })

  it('estado, conectividade e origem (os mesmos da listagem)', async () => {
    redeDoMapa({ lixeiras, coordenadas })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(3))
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por estado' }), { target: { value: 'critico' } })
    await waitFor(() => expect(titulos()).toEqual(['REN-001']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por estado' }), { target: { value: '' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por conectividade' }), { target: { value: 'offline' } })
    await waitFor(() => expect(titulos()).toEqual(['REN-002']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por conectividade' }), { target: { value: '' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por origem dos dados' }), { target: { value: 'simulado' } })
    await waitFor(() => expect(titulos().sort()).toEqual(['REN-002', 'REN-003']))
  })

  it('"com localização" e "sem localização" separam os dois grupos', async () => {
    redeDoMapa({ lixeiras, coordenadas })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(3))
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por localização' }), { target: { value: 'sem' } })
    await waitFor(() => expect(marcadores()).toHaveLength(0))
    const lista = await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por localização' }), { target: { value: 'com' } })
    await waitFor(() => expect(marcadores()).toHaveLength(3))
  })

  it('"Limpar filtros" volta ao conjunto inteiro; filtro sem resultado explica', async () => {
    redeDoMapa({ lixeiras, coordenadas })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(3))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar lixeiras' }), { target: { value: 'nada-assim' } })
    await waitFor(() => expect(marcadores()).toHaveLength(0))
    expect(await screen.findByText('Nenhum ponto localizado corresponde aos filtros.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }))
    await waitFor(() => expect(marcadores()).toHaveLength(3))
  })
})

describe('falha do mapa base (tiles)', () => {
  const cenario = () => ({
    lixeiras: [resumo(1, { estado: 'critico', ocupacao: 95 }), resumo(2, { origem: 'simulado' }), resumo(3)],
    coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM },
    alertas: [aberto(1, 'critico')],
  })
  const falharTiles = (n: number) => tiles().slice(0, n).forEach((t) => fireEvent.error(t))

  it('4 erros reais de tile seguidos: aviso claro, e NADA mais quebra', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(4))
    falharTiles(4)

    const aviso = await screen.findByText('Mapa base indisponível.')
    expect(aviso.closest('[role="status"]')).not.toBeNull()
    // Os pontos, a lista e a fila continuam funcionando.
    expect(marcadores()).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'Mapa' })).toBeTruthy()
    expect(await screen.findByRole('group', { name: 'Fila de prioridades' })).toBeTruthy()
    fireEvent.click(marcadores()[0]!)
    const resumoCard = await screen.findByRole('region', { name: 'Resumo de REN-001' })
    expect(within(resumoCard).getByRole('link', { name: /Abrir detalhe/ })).toBeTruthy()
  })

  it('a lista de lixeiras sem localização e os filtros seguem utilizáveis', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(4))
    falharTiles(4)
    await screen.findByText('Mapa base indisponível.')
    fireEvent.click(screen.getByRole('radio', { name: /Sem localização/ }))
    const lista = await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar lixeiras' }), { target: { value: 'REN-001' } })
    await waitFor(() => expect(marcadores()).toHaveLength(1))
  })

  it('um carregamento LENTO (sem nenhum erro) não é falha', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(4))
    await new Promise((r) => setTimeout(r, 300))
    expect(screen.queryByText('Mapa base indisponível.')).toBeNull()
  })

  it('poucos erros isolados (menos de 4) não disparam o aviso', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(4))
    falharTiles(3)
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.queryByText('Mapa base indisponível.')).toBeNull()
  })

  it('um tile carregado zera a contagem: os erros precisam ser SEGUIDOS', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(5))
    const t = tiles()
    fireEvent.error(t[0]!)
    fireEvent.error(t[1]!)
    fireEvent.error(t[2]!)
    fireEvent.load(t[3]!)
    fireEvent.error(t[4]!)
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.queryByText('Mapa base indisponível.')).toBeNull()
  })

  it('recupera: "Tentar novamente" recarrega o mapa base e o aviso some', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(4))
    falharTiles(4)
    fireEvent.click(await screen.findByRole('button', { name: /Tentar novamente/ }))
    await waitFor(() => expect(screen.queryByText('Mapa base indisponível.')).toBeNull())
    // Os marcadores sobreviveram ao recarregamento da camada.
    expect(marcadores()).toHaveLength(2)
  })

  it('recupera sozinho quando um tile volta a carregar', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(5))
    falharTiles(4)
    await screen.findByText('Mapa base indisponível.')
    fireEvent.load(tiles()[4]!)
    await waitFor(() => expect(screen.queryByText('Mapa base indisponível.')).toBeNull())
  })

  it('quando a rede volta (evento "online"), tenta de novo sem o usuário fazer nada', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThanOrEqual(4))
    falharTiles(4)
    await screen.findByText('Mapa base indisponível.')
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(screen.queryByText('Mapa base indisponível.')).toBeNull())
  })

  it('a atribuição do OpenStreetMap está visível', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(document.querySelector('.leaflet-control-attribution')).not.toBeNull())
    const atribuicao = document.querySelector('.leaflet-control-attribution')!
    expect(atribuicao.textContent).toMatch(/OpenStreetMap/)
    const osm = within(atribuicao as HTMLElement).getByRole('link', { name: 'OpenStreetMap' })
    expect(osm.getAttribute('href')).toBe('https://www.openstreetmap.org/copyright')
  })

  it('os tiles vêm do servidor oficial do OpenStreetMap, sem chave', async () => {
    redeDoMapa(cenario())
    abrir()
    await waitFor(() => expect(tiles().length).toBeGreaterThan(0))
    for (const t of tiles()) expect(t.getAttribute('src')).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/)
  })
})

describe('coordenadas: vêm da listagem, sem consulta de detalhe', () => {
  const urlDeDetalhe = (u: string) => /^\/api\/v1\/lixeiras\/\d+$/.test(u)

  it('com 20 lixeiras: UMA listagem e UMA de alertas (2 requisições), ZERO de detalhe (eram 22)', async () => {
    const lixeiras = vinte()
    const coordenadas = Object.fromEntries(lixeiras.map((l, i) => [l.id, { latitude: CAMPUS.latitude + i * 0.0005, longitude: CAMPUS.longitude }]))
    const vistas = redeDoMapa({ lixeiras, coordenadas })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(20))
    await new Promise((r) => setTimeout(r, 300)) // dá tempo a qualquer requisição extra aparecer

    expect(vistas.filter((v) => urlDeDetalhe(v.url))).toEqual([])
    expect(vistas.filter((v) => v.url.startsWith('/api/v1/lixeiras?'))).toHaveLength(1)
    expect(vistas.filter((v) => v.url.startsWith('/api/v1/alertas?'))).toHaveLength(1)
    expect(vistas).toHaveLength(2)
  })

  it('o ponto de cada marcador é o da listagem, e o (0, 0) da listagem continua sendo "sem localização"', async () => {
    redeDoMapa({ lixeiras: [resumo(1), resumo(2), resumo(3)], coordenadas: { 1: CAMPUS, 2: OUTRO, 3: SEM } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    expect(resumoDoTopo()).toContain('2 de 3 localizadas')
    expect(resumoDoTopo()).toContain('1 sem localização')
    expect(marcadores().map((m) => m.title.split(' · ')[0]).sort()).toEqual(['REN-001', 'REN-002'])
  })

  it('não há "Verificando localizações…": o mapa já nasce com o que sabe', async () => {
    redeDoMapa({ lixeiras: [resumo(1)], coordenadas: { 1: CAMPUS } })
    abrir()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    expect(resumoDoTopo()).not.toContain('Verificando')
  })

  it('um item da listagem SEM coordenadas é "localização desconhecida": avisa, e não vira "sem localização"', async () => {
    redeDoMapa({ lixeiras: [resumo(1), resumo(2)], coordenadas: { 1: CAMPUS } }) // o item 2 vem sem latitude/longitude
    abrir()
    expect(await screen.findByText(/Não foi possível obter a localização de/)).toBeTruthy()
    await waitFor(() => expect(marcadores()).toHaveLength(1))
    fireEvent.click(screen.getByRole('radio', { name: /Sem localização/ }))
    expect(await screen.findByText('Todas as lixeiras têm localização')).toBeTruthy() // a 2 NÃO foi afirmada como "sem localização"
  })

  it('"Tentar novamente" refaz a listagem (e só ela), sem pedir detalhes', async () => {
    const vistas = redeDoMapa({ lixeiras: [resumo(1), resumo(2)], coordenadas: { 1: CAMPUS } })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: /Tentar novamente/ }))
    await waitFor(() => expect(vistas.filter((v) => v.url.startsWith('/api/v1/lixeiras?'))).toHaveLength(2))
    expect(vistas.filter((v) => urlDeDetalhe(v.url))).toEqual([])
  })
})
