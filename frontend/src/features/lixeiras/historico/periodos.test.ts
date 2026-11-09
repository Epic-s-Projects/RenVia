import { describe, expect, it } from 'vitest'
import { DURACAO_PERIODO_MS, LIMITE_PERIODO_MS, PERIODOS, ehPeriodo, janelaDoPeriodo, marcasDoEixo } from './periodos'

const AGORA = Date.parse('2026-11-09T15:30:12.345Z')

describe('janelaDoPeriodo', () => {
  it('termina em "agora" e começa a duração do período antes', () => {
    const j = janelaDoPeriodo('24h', AGORA)
    expect(j.ate).toBe('2026-11-09T15:30:12.345Z')
    expect(j.de).toBe('2026-11-08T15:30:12.345Z')
  })

  it('usa o formato do contrato: UTC, sufixo Z e exatamente 3 casas de fração', () => {
    for (const p of PERIODOS) {
      const j = janelaDoPeriodo(p, AGORA)
      expect(j.de).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
      expect(j.ate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    }
  })

  it('nenhum período passa de 31 dias (a API daria 422, não ajustaria)', () => {
    for (const p of PERIODOS) {
      const j = janelaDoPeriodo(p, AGORA)
      expect(Date.parse(j.ate) - Date.parse(j.de)).toBe(DURACAO_PERIODO_MS[p])
      expect(DURACAO_PERIODO_MS[p]).toBeLessThanOrEqual(LIMITE_PERIODO_MS)
    }
    expect(DURACAO_PERIODO_MS['31d']).toBe(LIMITE_PERIODO_MS) // exatamente 31 dias é aceito
  })

  it('ehPeriodo valida o parâmetro da URL', () => {
    expect(ehPeriodo('7d')).toBe(true)
    expect(ehPeriodo('90d')).toBe(false)
    expect(ehPeriodo(null)).toBe(false)
  })
})

describe('marcasDoEixo', () => {
  it('24 h: a cada 4 h, sempre dentro do período, em ordem crescente', () => {
    const de = AGORA - DURACAO_PERIODO_MS['24h']
    const marcas = marcasDoEixo(de, AGORA, '24h')
    expect(marcas.length).toBeGreaterThanOrEqual(5)
    expect(marcas.every((t) => t >= de && t <= AGORA)).toBe(true)
    expect([...marcas].sort((a, b) => a - b)).toEqual(marcas)
    expect(marcas.every((t) => new Date(t).getHours() % 4 === 0 && new Date(t).getMinutes() === 0)).toBe(true)
  })

  it('7 dias: uma marca por dia, na meia-noite local', () => {
    const de = AGORA - DURACAO_PERIODO_MS['7d']
    const marcas = marcasDoEixo(de, AGORA, '7d')
    expect(marcas.length).toBeGreaterThanOrEqual(7)
    expect(marcas.length).toBeLessThanOrEqual(8)
    expect(marcas.every((t) => new Date(t).getHours() === 0)).toBe(true)
  })

  it('31 dias: a cada 5 dias', () => {
    const de = AGORA - DURACAO_PERIODO_MS['31d']
    const marcas = marcasDoEixo(de, AGORA, '31d')
    expect(marcas.length).toBeGreaterThanOrEqual(6)
    expect(marcas.length).toBeLessThanOrEqual(7)
  })
})
