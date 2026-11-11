import { describe, expect, it } from 'vitest'
import { htmlDoPino, iconeDoPino, rotuloDoPino, TAMANHO_PINO } from './marcador'

/** O pino distingue estado, conectividade e origem por classes/atributos e por TEXTO (nunca só cor). */

const base = { codigo: 'REN-001', estado: 'critico', conectividade: 'offline', origem: 'real', ocupacao: 95, selecionado: false } as const

function pino(d: Partial<Parameters<typeof htmlDoPino>[0]> = {}) {
  const casca = document.createElement('div')
  casca.innerHTML = htmlDoPino({ ...base, ...d })
  return casca.firstElementChild as HTMLElement
}

describe('rótulo acessível', () => {
  it('junta código, estado, ocupação, conectividade e origem', () => {
    expect(rotuloDoPino(base)).toBe('REN-001 · Crítico · 95 % · Offline · Real')
  })

  it('sem leitura: "sem leitura", nunca 0 %', () => {
    const r = rotuloDoPino({ ...base, ocupacao: null, estado: 'normal' })
    expect(r).toMatch(/sem leitura/)
    expect(r).not.toMatch(/0 %/)
  })

  it('o texto vai DENTRO do marcador, para o leitor de tela', () => {
    expect(pino().querySelector('.pino__texto')!.textContent).toBe('REN-001 · Crítico · 95 % · Offline · Real')
  })
})

describe('as três dimensões são independentes', () => {
  it.each(['normal', 'atencao', 'critico'] as const)('estado %s', (estado) => {
    const p = pino({ estado })
    expect(p.dataset.estado).toBe(estado)
    expect(p.classList.contains(`pino--${estado}`)).toBe(true)
  })

  it.each(['online', 'offline', 'nunca_comunicou', 'sem_dispositivo'] as const)('conectividade %s', (conectividade) => {
    const p = pino({ conectividade })
    expect(p.dataset.conectividade).toBe(conectividade)
    expect(p.classList.contains(`pino--${conectividade}`)).toBe(true)
  })

  it.each(['real', 'simulado', 'sem_dispositivo'] as const)('origem %s', (origem) => {
    const p = pino({ origem })
    expect(p.dataset.origem).toBe(origem)
    expect(p.classList.contains(`pino--${origem}`)).toBe(true)
  })

  it('mudar uma dimensão não muda as outras', () => {
    const a = pino({ estado: 'normal', conectividade: 'online', origem: 'real' })
    const b = pino({ estado: 'normal', conectividade: 'offline', origem: 'real' })
    expect(a.dataset.estado).toBe(b.dataset.estado)
    expect(a.dataset.origem).toBe(b.dataset.origem)
    expect(a.dataset.conectividade).not.toBe(b.dataset.conectividade)
  })

  it('selecionado liga a classe de destaque', () => {
    expect(pino({ selecionado: true }).classList.contains('pino--selecionado')).toBe(true)
    expect(pino({ selecionado: false }).classList.contains('pino--selecionado')).toBe(false)
  })
})

describe('conteúdo visível', () => {
  it('mostra a ocupação no centro', () => {
    expect(pino({ ocupacao: 82 }).querySelector('.pino__valor')!.textContent).toBe('82')
  })

  it('sem leitura mostra "–" (nunca 0)', () => {
    expect(pino({ ocupacao: null }).querySelector('.pino__valor')!.textContent).toBe('–')
  })

  it('as partes decorativas ficam fora da árvore de acessibilidade', () => {
    const p = pino()
    for (const classe of ['.pino__aura', '.pino__corpo', '.pino__conn']) expect(p.querySelector(classe)!.getAttribute('aria-hidden')).toBe('true')
  })

  it('escapa HTML do código (nada de injeção por um código de lixeira)', () => {
    const p = pino({ codigo: '<img src=x onerror=alert(1)>"\'' })
    expect(p.querySelector('img')).toBeNull()
    expect(p.querySelector('.pino__texto')!.textContent).toContain('<img src=x onerror=alert(1)>')
  })
})

describe('ícone do Leaflet', () => {
  it('usa a classe própria, o tamanho fixo e o centro como âncora', () => {
    const i = iconeDoPino(base)
    expect(i.options.className).toBe('pino-renvia')
    expect(i.options.iconSize).toEqual([TAMANHO_PINO, TAMANHO_PINO])
    expect(i.options.iconAnchor).toEqual([TAMANHO_PINO / 2, TAMANHO_PINO / 2])
    expect(i.options.html).toContain('REN-001 · Crítico')
  })
})
