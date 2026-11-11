import { describe, expect, it } from 'vitest'
import { lerPar, mesmoPar, textoDe } from './coordenadas'

describe('lerPar: texto do formulário → par de números', () => {
  it('aceita ponto ou vírgula decimal e devolve NÚMEROS (a API recusa texto no lugar de número)', () => {
    expect(lerPar('-22,376053', '-47.370109').par).toEqual({ latitude: -22.376053, longitude: -47.370109 })
  })

  it('latitude é a PRIMEIRA e a longitude a segunda: nunca invertidas', () => {
    const { par } = lerPar('-22.37', '-47.37')
    expect(par?.latitude).toBe(-22.37)
    expect(par?.longitude).toBe(-47.37)
  })

  it('vazio é um estado inicial, não um erro', () => {
    expect(lerPar('', '  ')).toEqual({ par: null, erros: {}, vazio: true })
  })

  it('um campo preenchido e o outro vazio: erro no vazio (o par é indivisível)', () => {
    const r = lerPar('-22.37', '')
    expect(r.par).toBeNull()
    expect(r.erros.longitude).toBeDefined()
    expect(r.erros.latitude).toBeUndefined()
  })

  it('mais de 6 casas é RECUSADO, nunca arredondado em silêncio', () => {
    const r = lerPar('-22.3760527', '-47.37')
    expect(r.par).toBeNull()
    expect(r.erros.latitude).toMatch(/6 casas/)
  })

  it('fora das faixas: latitude até 90, longitude até 180', () => {
    expect(lerPar('90.5', '10').erros.latitude).toBeDefined()
    expect(lerPar('10', '-180.1').erros.longitude).toBeDefined()
    expect(lerPar('90', '180').par).toEqual({ latitude: 90, longitude: 180 })
  })

  it('texto que não é número é recusado', () => {
    expect(lerPar('abc', '10').erros.latitude).toBeDefined()
    expect(lerPar('10', '1e5').erros.longitude).toBeDefined()
  })

  it('o par exato (0, 0) é a sentinela e NÃO é uma localização que se possa salvar', () => {
    const r = lerPar('0', '0')
    expect(r.par).toBeNull()
    expect(r.erros.par).toMatch(/não cadastrada/)
    expect(lerPar('0,000000', '-0').par).toBeNull()
  })

  it('um eixo zero com o outro diferente é válido', () => {
    expect(lerPar('0', '-47.37').par).toEqual({ latitude: 0, longitude: -47.37 })
  })
})

describe('textoDe e mesmoPar', () => {
  it('textoDe: sem notação científica e no máximo 6 casas', () => {
    expect(textoDe(-22.37605271)).toBe('-22.376053')
    expect(textoDe(-47.5)).toBe('-47.5')
    expect(textoDe(0.0000001)).toBe('0')
  })
  it('mesmoPar compara o par inteiro', () => {
    expect(mesmoPar({ latitude: 1, longitude: 2 }, { latitude: 1, longitude: 2 })).toBe(true)
    expect(mesmoPar({ latitude: 1, longitude: 2 }, { latitude: 2, longitude: 1 })).toBe(false)
  })
})
