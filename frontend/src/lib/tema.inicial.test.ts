import { afterEach, describe, expect, it, vi } from 'vitest'
import html from '../../index.html?raw'
import { CHAVE_TEMA, COR_BARRA, lerTemaSalvo, temaAtual } from './tema'

/**
 * O script de index.html aplica o tema ANTES de o React montar (sem piscar o claro para quem escolheu o
 * escuro). Ele repete a regra de lib/tema.ts à mão, porque não pode importar módulos. Este teste EXECUTA
 * o script de verdade e confere que ele concorda com o módulo, para as duas cópias não divergirem.
 */

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
const inicial = scripts[0]!

function executarScriptInicial() {
  new Function(inicial)()
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('script de tema do index.html', () => {
  it('existe um script síncrono e clássico (não module) antes do script do app', () => {
    expect(scripts).toHaveLength(1)
    const posicaoTema = html.indexOf('<script>')
    const posicaoApp = html.indexOf('type="module"')
    expect(posicaoTema).toBeGreaterThan(-1)
    expect(posicaoTema).toBeLessThan(posicaoApp)
    expect(html).not.toMatch(/<script[^>]*\b(async|defer)\b/)
  })

  it('usa a mesma chave, o mesmo valor "escuro" e a mesma cor de barra que lib/tema.ts', () => {
    expect(inicial).toContain(`'${CHAVE_TEMA}'`)
    expect(inicial).toContain(`'escuro'`)
    expect(inicial).toContain(`'${COR_BARRA.escuro}'`)
    expect(html).toContain(`name="theme-color" content="${COR_BARRA.claro}"`)
  })

  it('não consulta o tema do sistema operacional', () => {
    expect(inicial).not.toMatch(/prefers-color-scheme|matchMedia/)
  })

  it.each([
    [null, 'claro'],
    ['claro', 'claro'],
    ['escuro', 'escuro'],
    ['dark', 'claro'],
    ['ESCURO', 'claro'],
    ['lixo', 'claro'],
    ['', 'claro'],
  ])('com %j salvo, aplica %s, igual a lerTemaSalvo()', (salvo, esperado) => {
    document.head.innerHTML = '<meta name="theme-color" content="#0b3d2c">'
    document.documentElement.classList.remove('dark')
    if (salvo !== null) localStorage.setItem(CHAVE_TEMA, salvo)

    executarScriptInicial()

    expect(temaAtual()).toBe(esperado)
    expect(lerTemaSalvo()).toBe(esperado)
    const cor = document.querySelector('meta[name="theme-color"]')!.getAttribute('content')
    expect(cor).toBe(esperado === 'escuro' ? COR_BARRA.escuro : COR_BARRA.claro)
  })

  it('armazenamento bloqueado: não lança e fica no claro', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError')
    })
    document.documentElement.classList.remove('dark')
    expect(() => executarScriptInicial()).not.toThrow()
    expect(temaAtual()).toBe('claro')
  })

  it('Windows em Dark sem escolha salva: o script mantém o claro', () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('dark'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    document.documentElement.classList.remove('dark')
    executarScriptInicial()
    expect(temaAtual()).toBe('claro')
  })
})
