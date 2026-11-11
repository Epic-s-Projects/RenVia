import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import { screen, waitFor, within } from '@testing-library/react'
import { leitura, lixeiraDetalhe } from '@/test/fabricas'
import { renderizar } from '@/test/ambiente'
import { TooltipProvider } from '@/components/ui/tooltip'
import { VisualizacaoLixeira } from './VisualizacaoLixeira'

/** Esquema 2D da lixeira (Etapa 25): representa o `ocupacao_pct` da API e mostra o dado bruto como veio. */

const esquema = () => screen.getByTestId('esquema-lixeira')
const dados = () => within(screen.getByTestId('esquema-dados'))

function desenhar(sobrescrever: Parameters<typeof lixeiraDetalhe>[0] = {}) {
  const l = lixeiraDetalhe(sobrescrever)
  return renderizar(<VisualizacaoLixeira lixeira={l} />)
}

describe('com leitura', () => {
  it('mostra a ocupação calculada pelo servidor e a distância bruta, exatamente como vieram', () => {
    desenhar({
      estado: 'atencao',
      ultima_leitura: leitura({ ocupacao: 87, bruto: { distancia_mm: 73, distancia_desvio_mm: 1, leituras_rejeitadas: 0, peso_raw: null, temperatura_c: 24, rssi: -60 } }),
    })
    expect(esquema().getAttribute('data-ocupacao')).toBe('87')
    expect(esquema().getAttribute('data-distancia-mm')).toBe('73')
    expect(screen.getByTestId('esquema-ocupacao').textContent).toContain('87 %')
    expect(screen.getByTestId('esquema-distancia').textContent).toContain('73 mm')
    expect(dados().getByText('87 %')).toBeTruthy()
    expect(dados().getByText('73')).toBeTruthy()
  })

  it('tem título e descrição acessíveis com a ocupação e a distância', () => {
    desenhar({ ultima_leitura: leitura({ ocupacao: 38 }) })
    const svg = esquema()
    expect(svg.getAttribute('role')).toBe('img')
    const titulo = document.getElementById(svg.getAttribute('aria-labelledby')!)!
    const descricao = document.getElementById(svg.getAttribute('aria-describedby')!)!
    expect(titulo.textContent).toMatch(/REN-001.*38 %.*140 mm/)
    expect(descricao.textContent).toMatch(/Altura útil de 260 mm e zona morta de 20 mm/)
    expect(descricao.textContent).toMatch(/ocupação calculada pelo servidor é 38 %/)
  })

  it('a superfície acompanha o ocupacao_pct, NÃO a distância (mesma ocupação, outra distância, mesma posição)', () => {
    const a = desenhar({ ultima_leitura: leitura({ ocupacao: 40, bruto: { distancia_mm: 100, distancia_desvio_mm: 0, leituras_rejeitadas: 0, peso_raw: null, temperatura_c: null, rssi: null } }) })
    const ya = esquema().getAttribute('data-y-superficie')
    a.unmount()
    desenhar({ ultima_leitura: leitura({ ocupacao: 40, bruto: { distancia_mm: 240, distancia_desvio_mm: 0, leituras_rejeitadas: 0, peso_raw: null, temperatura_c: null, rssi: null } }) })
    expect(esquema().getAttribute('data-y-superficie')).toBe(ya)
  })

  it('ocupações maiores põem a superfície mais alto (y menor)', () => {
    const baixa = desenhar({ ultima_leitura: leitura({ ocupacao: 10 }) })
    const yBaixa = Number(esquema().getAttribute('data-y-superficie'))
    baixa.unmount()
    desenhar({ ultima_leitura: leitura({ ocupacao: 90 }) })
    expect(Number(esquema().getAttribute('data-y-superficie'))).toBeLessThan(yBaixa)
  })

  it('o disclaimer altura × volume e o aviso de esquema aparecem', () => {
    desenhar()
    expect(screen.getByText(/A ocupação é estimada a partir da altura medida pelo sensor/)).toBeTruthy()
    expect(screen.getByText(/Não representa necessariamente a porcentagem exata do volume ocupado|Ela não representa necessariamente a porcentagem/)).toBeTruthy()
    expect(screen.getByText(/Representação esquemática/)).toBeTruthy()
  })

  it('não há aviso de faixa quando a medição está dentro da faixa útil', () => {
    desenhar({ ultima_leitura: leitura({ ocupacao: 50 }) })
    expect(esquema().getAttribute('data-fora-da-faixa')).toBe('')
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('sem leitura', () => {
  it('diz "Sem leitura" e NUNCA 0 %', () => {
    desenhar({ ultima_leitura: null })
    expect(screen.getByTestId('esquema-sem-leitura').textContent).toMatch(/Sem leitura/)
    expect(dados().getByText('Sem leitura')).toBeTruthy()
    expect(screen.getByText('Nenhuma leitura')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\b0 %/)
    expect(esquema().getAttribute('data-ocupacao')).toBe('')
    expect(esquema().getAttribute('data-fracao')).toBe('')
    expect(esquema().getAttribute('data-y-superficie')).toBe('')
    expect(screen.queryByTestId('esquema-material')).toBeNull()
    expect(screen.queryByTestId('esquema-feixe')).toBeNull()
    expect(screen.queryByTestId('esquema-ocupacao')).toBeNull()
  })
})

describe('medição fora da faixa útil', () => {
  const bruto = (distancia_mm: number) => ({ distancia_mm, distancia_desvio_mm: 0, leituras_rejeitadas: 0, peso_raw: null, temperatura_c: null, rssi: null })

  it('além do fundo: avisa, mostra a distância bruta e a ocupação limitada pela API (0 %)', () => {
    desenhar({ ultima_leitura: leitura({ ocupacao: 0, bruto: bruto(305) }) })
    expect(esquema().getAttribute('data-fora-da-faixa')).toBe('alem_do_fundo')
    expect(screen.getByRole('status').textContent).toMatch(/305 mm.*além da altura útil \(260 mm\).*limita a ocupação a 0 %/)
    expect(screen.getByTestId('esquema-distancia').textContent).toMatch(/fora da faixa útil/)
    expect(screen.getByTestId('esquema-distancia').textContent).toContain('305 mm') // bruta, sem clamp
  })

  it('na zona morta: avisa, e a distância bruta continua como foi recebida', () => {
    desenhar({ ultima_leitura: leitura({ ocupacao: 100, bruto: bruto(8) }) })
    expect(esquema().getAttribute('data-fora-da-faixa')).toBe('na_zona_morta')
    expect(screen.getByRole('status').textContent).toMatch(/8 mm.*dentro da zona morta \(20 mm\).*100 %/)
    expect(screen.getByTestId('esquema-distancia').textContent).toContain('8 mm')
  })
})

describe('geometria insuficiente', () => {
  it('não desenha material nem inventa números: "Geometria insuficiente"', () => {
    desenhar({ altura_util_mm: 100, zona_morta_mm: 100, ultima_leitura: leitura({ ocupacao: 50 }) })
    expect(esquema().getAttribute('data-valido')).toBe('false')
    expect(screen.getByText('Geometria insuficiente')).toBeTruthy()
    expect(screen.queryByTestId('esquema-material')).toBeNull()
    expect(screen.queryByTestId('esquema-ocupacao')).toBeNull()
    const svg = esquema()
    expect(document.getElementById(svg.getAttribute('aria-describedby')!)!.textContent).toMatch(/não permitem desenhar/)
  })
})

describe('geometrias diferentes (REN-001 e REN-016 não são desenhadas igual)', () => {
  it('lixeira mais alta → viewBox mais alta', () => {
    const baixa = desenhar({ altura_util_mm: 200 })
    const hBaixa = Number(esquema().getAttribute('viewBox')!.split(' ')[3])
    baixa.unmount()
    desenhar({ altura_util_mm: 520 })
    expect(Number(esquema().getAttribute('viewBox')!.split(' ')[3])).toBeGreaterThan(hBaixa)
  })

  it('mostra a altura útil e a zona morta da lixeira específica', () => {
    desenhar({ altura_util_mm: 520, zona_morta_mm: 35 })
    expect(dados().getByText('520')).toBeTruthy()
    expect(dados().getByText('35')).toBeTruthy()
    expect(esquema().textContent).toContain('520 mm')
    expect(esquema().textContent).toContain('zona morta · 35 mm')
  })
})

describe('movimento', () => {
  it('movimento normal: parte do vazio e anima até a posição da ocupação', async () => {
    desenhar({ ultima_leitura: leitura({ ocupacao: 60 }) })
    expect(esquema().getAttribute('data-movimento')).toBe('normal')
    const alvo = Number(esquema().getAttribute('data-y-superficie'))
    const fundo = Number(esquema().getAttribute('data-y-fundo'))
    const material = () => screen.getByTestId('esquema-material').firstElementChild as HTMLElement
    expect(material().style.transform).toBe(`translateY(${fundo}px)`) // primeiro quadro: vazio
    await waitFor(() => expect(material().style.transform).toBe(`translateY(${alvo}px)`))
  })

  it('prefers-reduced-motion: vai DIRETO à posição final (sem estado intermediário) e as ondas não animam', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as MediaQueryList,
    )
    desenhar({ ultima_leitura: leitura({ ocupacao: 60 }) })
    expect(esquema().getAttribute('data-movimento')).toBe('reduzido')
    const alvo = Number(esquema().getAttribute('data-y-superficie'))
    const material = screen.getByTestId('esquema-material').firstElementChild as HTMLElement
    expect(material.style.transform).toBe(`translateY(${alvo}px)`) // já no primeiro render
    // As classes de movimento desligam transição e onda quando o sistema pede menos movimento.
    expect(material.getAttribute('class')).toContain('motion-reduce:transition-none')
    expect(material.querySelector('.animate-onda')!.getAttribute('class')).toContain('motion-reduce:animate-none')
  })

  it('uma leitura nova reposiciona o material (transição do valor anterior ao novo)', async () => {
    const { rerender } = desenhar({ ultima_leitura: leitura({ ocupacao: 20 }) })
    const material = () => screen.getByTestId('esquema-material').firstElementChild as HTMLElement
    const y = (el: HTMLElement) => Number(/translateY\(([-\d.]+)px\)/.exec(el.style.transform)![1])
    await waitFor(() => expect(y(material())).toBeCloseTo(Number(esquema().getAttribute('data-y-superficie')), 1))
    const antes = material().style.transform
    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <VisualizacaoLixeira lixeira={lixeiraDetalhe({ ultima_leitura: leitura({ ocupacao: 80 }) })} />
        </MemoryRouter>
      </TooltipProvider>,
    )
    await waitFor(() => expect(material().style.transform).not.toBe(antes))
    expect(esquema().getAttribute('data-ocupacao')).toBe('80')
  })
})
