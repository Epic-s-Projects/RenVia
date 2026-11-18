import { describe, expect, it } from 'vitest'
import { distanciaEmLinhaRetaM, formatarDistancia } from './distancia'

// Lixeiras REN-002 e REN-008 da FHO (referência da Etapa 31).
const REN_002 = { latitude: -22.374291, longitude: -47.369176 }
const REN_008 = { latitude: -22.373554, longitude: -47.368741 }
const REN_004 = { latitude: -22.37593, longitude: -47.370786 }

describe('distância em linha reta (Haversine)', () => {
  it('REN-002 ↔ REN-008: cerca de 93 m, arredondado para metro inteiro', () => {
    const m = distanciaEmLinhaRetaM(REN_002, REN_008)!
    expect(m).toBeGreaterThan(92)
    expect(m).toBeLessThan(94.5)
    expect(formatarDistancia(m)).toBe('93 m')
  })

  it('REN-002 ↔ REN-004: cerca de 246 m', () => {
    expect(Math.round(distanciaEmLinhaRetaM(REN_002, REN_004)!)).toBe(246)
  })

  it('é simétrica', () => {
    expect(distanciaEmLinhaRetaM(REN_002, REN_008)).toBeCloseTo(distanciaEmLinhaRetaM(REN_008, REN_002)!, 9)
  })

  it('origem e destino iguais: 0 m (não NaN)', () => {
    const m = distanciaEmLinhaRetaM(REN_002, REN_002)!
    expect(m).toBe(0)
    expect(formatarDistancia(m)).toBe('0 m')
  })

  it('NÃO é diferença de graus: 1° de longitude a 22°S vale ~103 km, não 111 km (convergência dos meridianos)', () => {
    const km = distanciaEmLinhaRetaM({ latitude: -22.4, longitude: -47 }, { latitude: -22.4, longitude: -48 })! / 1000
    expect(km).toBeGreaterThan(102)
    expect(km).toBeLessThan(104.5)
    // E 1° de latitude vale ~111 km em qualquer lugar.
    expect(distanciaEmLinhaRetaM({ latitude: -22, longitude: -47 }, { latitude: -23, longitude: -47 })! / 1000).toBeCloseTo(111.2, 0)
  })

  it('atravessar o antimeridiano e os polos não quebra', () => {
    expect(distanciaEmLinhaRetaM({ latitude: 0, longitude: 179.9 }, { latitude: 0, longitude: -179.9 })!).toBeCloseTo(22_239, -2)
    expect(distanciaEmLinhaRetaM({ latitude: 90, longitude: 0 }, { latitude: -90, longitude: 0 })! / 1000).toBeCloseTo(20_015, -1)
  })

  it('coordenada inválida (fora da faixa, NaN, infinita): null, nunca um número inventado', () => {
    expect(distanciaEmLinhaRetaM({ latitude: 91, longitude: 0 }, REN_008)).toBeNull()
    expect(distanciaEmLinhaRetaM(REN_002, { latitude: 0, longitude: 181 })).toBeNull()
    expect(distanciaEmLinhaRetaM({ latitude: Number.NaN, longitude: 0 }, REN_008)).toBeNull()
    expect(distanciaEmLinhaRetaM(REN_002, { latitude: 0, longitude: Number.POSITIVE_INFINITY })).toBeNull()
  })
})

describe('apresentação da distância', () => {
  it.each([
    [0.4, '0 m'],
    [0.5, '1 m'],
    [92.6, '93 m'],
    [999.4, '999 m'],
    [1000, '1,0 km'],
    [1234, '1,2 km'],
    [15_678, '15,7 km'],
  ])('%s m → %s', (metros, texto) => {
    expect(formatarDistancia(metros)).toBe(texto)
  })

  it('não fala em tempo nem em percurso', () => {
    for (const m of [10, 93, 1500]) expect(formatarDistancia(m)).toMatch(/^[\d.,]+ (m|km)$/)
  })
})
