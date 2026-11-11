import { describe, expect, it } from 'vitest'
import { LARGURA_FUNDO, LARGURA_TOPO, Y_CORPO, calcularEsquema, larguraEm, ySuperficieDe } from './geometria2d'

const CF10 = { alturaUtilMm: 260, zonaMortaMm: 20 }

describe('esquema 2D: geometria', () => {
  it('a superfície vem de ocupacao_pct sobre a faixa útil (da zona morta ao fundo)', () => {
    const vazio = calcularEsquema({ ...CF10, ocupacaoPct: 0, distanciaMm: 260 })
    const cheio = calcularEsquema({ ...CF10, ocupacaoPct: 100, distanciaMm: 20 })
    const meio = calcularEsquema({ ...CF10, ocupacaoPct: 50, distanciaMm: 140 })
    expect(vazio.ySuperficie).toBeCloseTo(vazio.yFundo, 6) // 0 % → fundo
    expect(cheio.ySuperficie).toBeCloseTo(cheio.yZonaMorta, 6) // 100 % → limite da zona morta
    expect(meio.ySuperficie).toBeCloseTo((meio.yFundo + meio.yZonaMorta) / 2, 6)
  })

  it('o preenchimento acompanha o ocupacao_pct da API (a fração é pct/100)', () => {
    expect(calcularEsquema({ ...CF10, ocupacaoPct: 38, distanciaMm: 1 }).fracao).toBeCloseTo(0.38, 10)
    expect(calcularEsquema({ ...CF10, ocupacaoPct: 87, distanciaMm: 1 }).fracao).toBeCloseTo(0.87, 10)
  })

  it('a distância bruta NÃO move o desenho: só o ocupacao_pct', () => {
    const a = calcularEsquema({ ...CF10, ocupacaoPct: 40, distanciaMm: 100 })
    const b = calcularEsquema({ ...CF10, ocupacaoPct: 40, distanciaMm: 240 })
    expect(a.ySuperficie).toBe(b.ySuperficie)
  })

  it('ySuperficieDe é a única fórmula de posição (usada na animação)', () => {
    const e = calcularEsquema({ ...CF10, ocupacaoPct: 25, distanciaMm: 200 })
    expect(ySuperficieDe(e, 0.25)).toBeCloseTo(e.ySuperficie!, 10)
    expect(ySuperficieDe(e, 0)).toBe(e.yFundo)
    expect(ySuperficieDe(e, 1)).toBe(e.yZonaMorta)
    // Fora de 0..1 só no desenho: limita.
    expect(ySuperficieDe(e, 2)).toBe(e.yZonaMorta)
    expect(ySuperficieDe(e, -1)).toBe(e.yFundo)
  })

  describe('geometrias diferentes (nada fixo a um único modelo)', () => {
    const baixa = calcularEsquema({ alturaUtilMm: 200, zonaMortaMm: 20, ocupacaoPct: 50, distanciaMm: 110 })
    const media = calcularEsquema({ ...CF10, ocupacaoPct: 50, distanciaMm: 140 })
    const alta = calcularEsquema({ alturaUtilMm: 520, zonaMortaMm: 20, ocupacaoPct: 50, distanciaMm: 270 })

    it('lixeiras mais altas têm esquemas mais altos (proporcional, com limites de legibilidade)', () => {
      expect(baixa.alturaPx).toBeLessThan(media.alturaPx)
      expect(media.alturaPx).toBeLessThan(alta.alturaPx)
      expect(alta.alturaPx).toBeLessThanOrEqual(300)
      expect(baixa.alturaPx).toBeGreaterThanOrEqual(170)
    })

    it('a zona morta é proporcional à altura (e nunca some: mínimo de legibilidade)', () => {
      const grossa = calcularEsquema({ alturaUtilMm: 260, zonaMortaMm: 80, ocupacaoPct: 50, distanciaMm: 1 })
      expect(grossa.zonaPx).toBeGreaterThan(media.zonaPx)
      expect(alta.zonaPx).toBeGreaterThanOrEqual(14)
    })

    it('a mesma ocupação cai em posições diferentes conforme a geometria', () => {
      expect(baixa.ySuperficie).not.toBe(media.ySuperficie)
      expect(media.ySuperficie).not.toBe(alta.ySuperficie)
    })

    it('a viewBox acompanha a altura do corpo', () => {
      expect(alta.viewAltura).toBeGreaterThan(media.viewAltura)
      expect(media.yTopo).toBe(Y_CORPO)
    })
  })

  describe('sem leitura', () => {
    it('não há superfície nem fração (nunca 0 %)', () => {
      const e = calcularEsquema({ ...CF10, ocupacaoPct: null, distanciaMm: null })
      expect(e.valido).toBe(true)
      expect(e.ySuperficie).toBeNull()
      expect(e.fracao).toBeNull()
      expect(e.foraDaFaixa).toBeNull()
    })
  })

  describe('medição fora da faixa útil', () => {
    it('além do fundo: avisa, e a superfície fica onde ocupacao_pct (0 %) a põe', () => {
      const e = calcularEsquema({ ...CF10, ocupacaoPct: 0, distanciaMm: 305 })
      expect(e.foraDaFaixa).toBe('alem_do_fundo')
      expect(e.ySuperficie).toBeCloseTo(e.yFundo, 6)
    })

    it('na zona morta: avisa, e a superfície fica no limite (100 %)', () => {
      const e = calcularEsquema({ ...CF10, ocupacaoPct: 100, distanciaMm: 8 })
      expect(e.foraDaFaixa).toBe('na_zona_morta')
      expect(e.ySuperficie).toBeCloseTo(e.yZonaMorta, 6)
    })

    it('as bordas EXATAS (distância = altura útil ou = zona morta) estão dentro da faixa', () => {
      expect(calcularEsquema({ ...CF10, ocupacaoPct: 0, distanciaMm: 260 }).foraDaFaixa).toBeNull()
      expect(calcularEsquema({ ...CF10, ocupacaoPct: 100, distanciaMm: 20 }).foraDaFaixa).toBeNull()
    })

    it('um ocupacao_pct fora de 0–100 (não deveria vir da API) só é limitado para DESENHAR', () => {
      expect(calcularEsquema({ ...CF10, ocupacaoPct: 130, distanciaMm: 1 }).fracao).toBe(1)
      expect(calcularEsquema({ ...CF10, ocupacaoPct: -5, distanciaMm: 1 }).fracao).toBe(0)
    })
  })

  describe('geometria insuficiente ou inválida', () => {
    it.each([
      ['zona morta igual à altura', { alturaUtilMm: 100, zonaMortaMm: 100 }],
      ['zona morta maior que a altura', { alturaUtilMm: 100, zonaMortaMm: 150 }],
      ['altura zero', { alturaUtilMm: 0, zonaMortaMm: 0 }],
      ['altura negativa', { alturaUtilMm: -10, zonaMortaMm: 5 }],
      ['NaN', { alturaUtilMm: Number.NaN, zonaMortaMm: 20 }],
    ])('%s: esquema seguro, marcado inválido, sem superfície inventada', (_, geo) => {
      const e = calcularEsquema({ ...geo, ocupacaoPct: 50, distanciaMm: 10 })
      expect(e.valido).toBe(false)
      expect(e.motivoInvalido).toMatch(/não permitem desenhar/)
      expect(e.ySuperficie).toBeNull()
      expect(e.fracao).toBeNull()
      expect(e.foraDaFaixa).toBeNull()
      expect(Number.isFinite(e.viewAltura)).toBe(true)
    })
  })

  it('o corpo é afunilado: mais largo no topo que no fundo', () => {
    const e = calcularEsquema({ ...CF10, ocupacaoPct: 10, distanciaMm: 1 })
    expect(larguraEm(e, e.yTopo)).toBe(LARGURA_TOPO)
    expect(larguraEm(e, e.yFundo)).toBe(LARGURA_FUNDO)
    expect(larguraEm(e, (e.yTopo + e.yFundo) / 2)).toBeCloseTo((LARGURA_TOPO + LARGURA_FUNDO) / 2, 6)
    expect(larguraEm(e, e.yFundo + 100)).toBe(LARGURA_FUNDO) // fora do corpo: limita
  })
})
