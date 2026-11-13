import { cloneElement, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Toaster } from '@/components/ui/sonner'
import { definirTema } from '@/lib/tema'
import { alerta, leitura, lixeiraDetalhe, lixeiraResumo } from '@/test/fabricas'
import { USUARIOS, renderizar } from '@/test/ambiente'
import { comMapaComTamanho, marcadores, redeDoMapa } from '@/features/mapa/ambienteMapa'
import { MapaPage } from '@/features/mapa/MapaPage'
import { htmlDoPino } from '@/features/mapa/marcador'
import { VisualizacaoLixeira } from '@/features/lixeiras/detalhe/componentes/VisualizacaoLixeira'
import GraficoOcupacao from '@/features/lixeiras/historico/GraficoOcupacao'
import { prepararSerie } from '@/features/lixeiras/historico/serie'

/**
 * Etapa 26: componentes especiais (gráfico, esquema 2D, mapa, portais) nos dois temas.
 * O tema é só aparência: nada aqui pode mudar dado, consulta ou estrutura.
 */

// Recharts mede o contêiner (jsdom não tem layout): entrega um tamanho fixo ao gráfico.
vi.mock('recharts', async (original) => {
  const real = await original<typeof import('recharts')>()
  return { ...real, ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children as ReactElement<{ width: number; height: number }>, { width: 640, height: 300 }) }
})

comMapaComTamanho()

const COR_LITERAL = /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\()/i
const raiz = () => document.documentElement

/** Todo atributo de cor de um subárvore SVG: `var(--token)`, `none`, `url(#id)` ou `currentColor`; nunca literal. */
function coresDe(no: Element): { elemento: string; atributo: string; valor: string }[] {
  const saida: { elemento: string; atributo: string; valor: string }[] = []
  for (const el of [no, ...Array.from(no.querySelectorAll('*'))]) {
    for (const atributo of ['fill', 'stroke', 'stop-color', 'color']) {
      const valor = el.getAttribute(atributo)
      if (valor !== null) saida.push({ elemento: el.tagName.toLowerCase(), atributo, valor })
    }
    const estilo = (el as HTMLElement).getAttribute('style') ?? ''
    for (const m of estilo.matchAll(/(?:^|;)\s*(fill|stroke|stop-color|color|background(?:-color)?)\s*:\s*([^;]+)/g)) saida.push({ elemento: el.tagName.toLowerCase(), atributo: m[1]!, valor: m[2]!.trim() })
  }
  return saida
}

describe('gráfico de ocupação (Recharts)', () => {
  const leituras = [60, 66, 72, 80, 88, 93].map((o, i) => leitura({ id: i + 1, ocupacao: o, medido_em: `2026-11-02T${String(10 + i).padStart(2, '0')}:00:00.000Z` }))
  const serie = prepararSerie(leituras, 3600)
  const de = Date.parse('2026-11-02T09:00:00.000Z')
  const ate = Date.parse('2026-11-02T17:00:00.000Z')
  const lixeira = lixeiraDetalhe()

  const desenhar = () => render(<GraficoOcupacao serie={serie} periodo="24h" de={de} ate={ate} limiares={lixeira.limiares} carregando />)

  it('todas as cores são variáveis de tema (var(--grafico-*)), nenhuma cor literal', () => {
    const { container } = desenhar()
    const svg = container.querySelector('svg.recharts-surface')!
    expect(svg).toBeTruthy()
    const cores = coresDe(svg)
    expect(cores.length).toBeGreaterThan(10)
    const literais = cores.filter((c) => COR_LITERAL.test(c.valor))
    expect(literais).toEqual([])
    const tokens = new Set(cores.map((c) => /var\((--[\w-]+)/.exec(c.valor)?.[1]).filter(Boolean))
    for (const t of ['--grafico-real', '--grafico-grade', '--grafico-texto', '--grafico-atencao', '--grafico-critico']) expect(tokens.has(t), t).toBe(true)
  })

  it('trocar o tema NÃO reconstrói o gráfico: o mesmo SVG e os mesmos valores (a cor muda só por CSS)', () => {
    const { container } = desenhar()
    const svg = container.querySelector('svg.recharts-surface')!
    const antes = JSON.stringify(coresDe(svg))
    const pontos = container.querySelectorAll('path.recharts-area-curve').length
    act(() => definirTema('escuro'))
    expect(container.querySelector('svg.recharts-surface')).toBe(svg)
    expect(JSON.stringify(coresDe(svg))).toBe(antes)
    expect(container.querySelectorAll('path.recharts-area-curve').length).toBe(pontos)
    act(() => definirTema('claro'))
    expect(JSON.stringify(coresDe(svg))).toBe(antes)
  })

  it('dados e limiares não dependem do tema: os mesmos rótulos nos dois', () => {
    const { container } = desenhar()
    const rotulos = () => container.textContent
    const claro = rotulos()
    act(() => definirTema('escuro'))
    expect(rotulos()).toBe(claro)
    expect(claro).toContain('Atenção 70%')
    expect(claro).toContain('Crítico 90%')
  })
})

describe('esquema 2D da lixeira (SVG)', () => {
  const desenhar = () => renderizar(<VisualizacaoLixeira lixeira={lixeiraDetalhe({ estado: 'critico', ultima_leitura: leitura({ ocupacao: 92 }) })} />)
  const dadosDoEsquema = () => {
    const el = screen.getByTestId('esquema-lixeira')
    return Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith('data-')).map((a) => [a.name, a.value]))
  }

  it('todas as cores do desenho são variáveis de tema, inclusive o halo do rótulo da zona morta', () => {
    desenhar()
    const svg = screen.getByTestId('esquema-lixeira')
    const cores = coresDe(svg)
    expect(cores.filter((c) => COR_LITERAL.test(c.valor))).toEqual([])
    const halo = cores.filter((c) => c.elemento === 'text' && c.atributo === 'stroke')
    expect(halo.map((c) => c.valor)).toContain('var(--esquema-halo)')
    const usados = new Set(cores.map((c) => /var\((--[\w-]+)/.exec(c.valor)?.[1]))
    for (const t of ['--esquema-vazio', '--esquema-contorno', '--esquema-feixe', '--esquema-halo', '--esquema-hachura-1', '--barra-critico']) expect(usados.has(t), t).toBe(true)
  })

  it('trocar o tema não altera ocupação, distância, geometria nem os textos (só a aparência)', () => {
    desenhar()
    const antes = { dados: dadosDoEsquema(), texto: screen.getByTestId('esquema-lixeira').textContent, cores: JSON.stringify(coresDe(screen.getByTestId('esquema-lixeira'))) }
    act(() => definirTema('escuro'))
    expect(dadosDoEsquema()).toEqual(antes.dados)
    expect(screen.getByTestId('esquema-lixeira').textContent).toBe(antes.texto)
    expect(JSON.stringify(coresDe(screen.getByTestId('esquema-lixeira')))).toBe(antes.cores)
    expect(antes.dados['data-ocupacao']).toBe('92')
  })

  it('sem leitura continua "Sem leitura" (nunca 0 %) no escuro', () => {
    definirTema('escuro')
    renderizar(<VisualizacaoLixeira lixeira={lixeiraDetalhe({ ultima_leitura: null })} />)
    expect(within(screen.getByTestId('esquema-sem-leitura')).getByText('Sem leitura')).toBeTruthy()
    expect(screen.getByTestId('esquema-lixeira').textContent).not.toMatch(/\b0 %/)
  })
})

describe('mapa: marcadores e fila iguais nos dois temas', () => {
  const resumo = (id: number, extra: Parameters<typeof lixeiraResumo>[0] = {}) => lixeiraResumo({ id, codigo: `REN-${String(id).padStart(3, '0')}`, ...extra })
  const aberto = (id: number, severidade: 'atencao' | 'critico') =>
    alerta({
      id: id * 10,
      tipo: severidade === 'critico' ? 'nivel_critico' : 'nivel_atencao',
      severidade,
      aberto_em: '2026-11-02T10:00:00.000Z',
      lixeira: { id, codigo: `REN-${String(id).padStart(3, '0')}`, descricao: 'Pátio', origem: 'real' },
    })
  const cenario = () =>
    redeDoMapa({
      lixeiras: [resumo(1), resumo(2), resumo(3), resumo(4)],
      coordenadas: { 1: { latitude: -22.376, longitude: -47.37 }, 2: { latitude: -22.3765, longitude: -47.3705 }, 3: { latitude: -22.377, longitude: -47.371 }, 4: { latitude: 0, longitude: 0 } },
      alertas: [aberto(1, 'critico'), aberto(2, 'atencao')],
    })

  async function fotografia() {
    const { unmount } = renderizar(<MapaPage />, '/mapa', { usuario: USUARIOS.admin })
    await screen.findByRole('heading', { name: 'Mapa' })
    await waitFor(() => expect(marcadores()).toHaveLength(3))
    const dados = {
      marcadores: marcadores().map((m) => m.textContent),
      classes: marcadores().map((m) => m.querySelector('.pino')?.className),
      resumo: screen.getByRole('list', { name: 'Resumo dos pontos' }).textContent,
      fila: screen.getAllByText(/^REN-00[12]$/).map((e) => e.textContent),
    }
    unmount()
    return dados
  }

  it('o escuro mostra exatamente os mesmos pontos, estados e fila (e a mesma sentinela (0, 0))', async () => {
    cenario()
    const claro = await fotografia()
    act(() => definirTema('escuro'))
    cenario()
    const escuro = await fotografia()
    expect(escuro).toEqual(claro)
    expect(claro.marcadores).toHaveLength(3)
    expect(claro.resumo).toMatch(/3 de 4 localizadas/)
    expect(claro.resumo).toMatch(/1 sem localização/)
  })

  it('o HTML do marcador não depende do tema: sem cor inline (estado = forma, origem = anel, conectividade = selo)', () => {
    const base = { codigo: 'REN-001', estado: 'critico', conectividade: 'offline', origem: 'simulado', ocupacao: 95, selecionado: false } as const
    const claro = htmlDoPino(base)
    definirTema('escuro')
    expect(htmlDoPino(base)).toBe(claro)
    expect(claro).not.toMatch(/style=|#[0-9a-f]{3,6}\b|rgb/i)
    expect(claro).toContain('pino--critico')
    expect(claro).toContain('pino--simulado')
    expect(claro).toContain('pino--offline')
  })
})

describe('componentes com portal herdam o tema', () => {
  it('o diálogo é renderizado em <body>, fora do app, mas dentro do <html class="dark">', () => {
    definirTema('escuro')
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Descrição</DialogDescription>
          corpo
        </DialogContent>
      </Dialog>,
    )
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.closest('body')).toBe(document.body)
    expect(dialogo.closest('.dark')).toBe(raiz())
    // Usa os tokens (variáveis do tema), não cor própria.
    expect(dialogo.className).toMatch(/\bbg-popover\b/)
    expect(dialogo.className).toMatch(/\btext-popover-foreground\b/)
    const veu = document.querySelector('[data-slot="dialog-overlay"]')!
    expect(veu.className).toMatch(/\bbg-overlay\b/)
  })

  it('a troca de tema com o diálogo aberto vale na hora (a classe do <html> é o que o CSS lê)', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>T</DialogTitle>
          <DialogDescription>D</DialogDescription>
        </DialogContent>
      </Dialog>,
    )
    const dialogo = screen.getByRole('dialog')
    expect(dialogo.closest('.dark')).toBeNull()
    act(() => definirTema('escuro'))
    expect(dialogo.closest('.dark')).toBe(raiz())
  })

  it('os avisos (toasts) seguem o tema do RenVia', async () => {
    render(<Toaster />)
    act(() => {
      toast('Olá')
    })
    const toaster = () => document.querySelector('[data-sonner-toaster]')
    await waitFor(() => expect(toaster()).toBeTruthy())
    expect(toaster()?.getAttribute('data-sonner-theme')).toBe('light')
    act(() => definirTema('escuro'))
    await waitFor(() => expect(toaster()?.getAttribute('data-sonner-theme')).toBe('dark'))
  })
})
