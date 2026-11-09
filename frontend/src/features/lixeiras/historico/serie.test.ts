import { describe, expect, it } from 'vitest'
import { leitura } from '@/test/fabricas'
import { FATOR_LACUNA, ordenarCronologico, prepararSerie } from './serie'

const INTERVALO = 900 // 15 min
const min = (n: number) => new Date(Date.parse('2026-11-02T12:00:00.000Z') + n * 60_000).toISOString()

describe('ordenarCronologico', () => {
  it('ordena por medido_em, NUNCA por recebido_em nem por id (leitura retroativa chega com id maior)', () => {
    const retroativa = leitura({ id: 99, medido_em: min(0), recebido_em: min(120) }) // medida antes, chegou depois
    const normal = leitura({ id: 5, medido_em: min(30), recebido_em: min(30) })
    const ordenadas = ordenarCronologico([normal, retroativa])
    expect(ordenadas.map((l) => l.id)).toEqual([99, 5])
  })

  it('desempata por id quando medido_em é igual', () => {
    const a = leitura({ id: 2, medido_em: min(0) })
    const b = leitura({ id: 1, medido_em: min(0) })
    expect(ordenarCronologico([a, b]).map((l) => l.id)).toEqual([1, 2])
  })

  it('remove ids repetidos (páginas que se sobrepõem quando chega leitura retroativa no meio da carga)', () => {
    const l = leitura({ id: 7, medido_em: min(0) })
    expect(ordenarCronologico([l, l, leitura({ id: 8, medido_em: min(15) })])).toHaveLength(2)
  })
})

describe('prepararSerie', () => {
  it('um ponto por leitura, na ordem cronológica; nada é inventado', () => {
    const serie = prepararSerie(
      [leitura({ id: 2, medido_em: min(15), ocupacao: 60 }), leitura({ id: 1, medido_em: min(0), ocupacao: 55 })],
      INTERVALO,
    )
    expect(serie.quantidade).toBe(2)
    expect(serie.pontos.map((p) => p.real)).toEqual([55, 60])
    expect(serie.lacunas).toBe(0)
  })

  it('não completa lacuna com zero nem interpola: insere um ponto nulo que INTERROMPE a linha', () => {
    const limite = (FATOR_LACUNA * INTERVALO) / 60 // 45 min
    const serie = prepararSerie([leitura({ id: 1, medido_em: min(0) }), leitura({ id: 2, medido_em: min(limite + 1) })], INTERVALO)
    expect(serie.lacunas).toBe(1)
    expect(serie.pontos).toHaveLength(3)
    const quebra = serie.pontos[1]!
    expect(quebra.leitura).toBeNull()
    expect(quebra.real).toBeNull()
    expect(quebra.simulado).toBeNull()
    expect(serie.quantidade).toBe(2) // o ponto de quebra não é leitura
  })

  it('exatamente no limite (3 × intervalo) AINDA é contínuo, como a conectividade', () => {
    const limite = (FATOR_LACUNA * INTERVALO) / 60
    const serie = prepararSerie([leitura({ id: 1, medido_em: min(0) }), leitura({ id: 2, medido_em: min(limite) })], INTERVALO)
    expect(serie.lacunas).toBe(0)
  })

  it('leituras de dispositivo real e simulado ficam em séries separadas, que nunca se ligam', () => {
    const serie = prepararSerie(
      [leitura({ id: 1, medido_em: min(0), tipo: 'real', ocupacao: 30 }), leitura({ id: 2, medido_em: min(15), tipo: 'simulado', ocupacao: 80 })],
      INTERVALO,
    )
    expect(serie.tipos.sort()).toEqual(['real', 'simulado'])
    expect(serie.pontos[0]).toMatchObject({ real: 30, simulado: null })
    expect(serie.pontos[1]).toMatchObject({ real: null, simulado: 80 })
  })

  it('um único ponto é marcado como isolado (precisa de marcador, senão a linha não o desenha)', () => {
    const serie = prepararSerie([leitura({ id: 1 })], INTERVALO)
    expect(serie.quantidade).toBe(1)
    expect(serie.pontos[0]!.isolado).toBe(true)
  })

  it('pontos vizinhos da mesma série não são isolados', () => {
    const serie = prepararSerie([leitura({ id: 1, medido_em: min(0) }), leitura({ id: 2, medido_em: min(15) })], INTERVALO)
    expect(serie.pontos.every((p) => !p.isolado)).toBe(true)
  })

  it('sem leituras: série vazia, sem pontos (o painel mostra o estado vazio, não um gráfico de zeros)', () => {
    const serie = prepararSerie([], INTERVALO)
    expect(serie).toMatchObject({ pontos: [], quantidade: 0, tipos: [], lacunas: 0 })
  })
})
