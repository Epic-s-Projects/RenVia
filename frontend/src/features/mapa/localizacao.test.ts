import { describe, expect, it } from 'vitest'
import {
  REFERENCIA_BRASIL,
  ZOOM_UM_PONTO,
  assinaturaDosPontos,
  coordenadasValidas,
  ehSentinelaSemLocalizacao,
  enquadramentoDe,
  formatarCoordenadas,
  limitarCasas,
  referenciaInicial,
  temLocalizacao,
} from './localizacao'

describe('sentinela (0, 0): localização não cadastrada', () => {
  it('só o PAR exato (0, 0) é a sentinela', () => {
    expect(ehSentinelaSemLocalizacao({ latitude: 0, longitude: 0 })).toBe(true)
    expect(ehSentinelaSemLocalizacao({ latitude: 0, longitude: -47.37 })).toBe(false) // linha do Equador
    expect(ehSentinelaSemLocalizacao({ latitude: -22.37, longitude: 0 })).toBe(false) // meridiano de Greenwich
    expect(ehSentinelaSemLocalizacao({ latitude: 0.000001, longitude: 0 })).toBe(false)
  })

  it('-0 conta como 0 (a API devolve 0, mas um -0 não pode virar marcador)', () => {
    expect(ehSentinelaSemLocalizacao({ latitude: -0, longitude: 0 })).toBe(true)
  })

  it('(0, 0) não é localização: nunca vira marcador', () => {
    expect(temLocalizacao({ latitude: 0, longitude: 0 })).toBe(false)
  })

  it('um eixo zero com o outro diferente de zero É uma localização válida', () => {
    expect(temLocalizacao({ latitude: 0, longitude: -47.37 })).toBe(true)
    expect(temLocalizacao({ latitude: -22.37, longitude: 0 })).toBe(true)
  })

  it('ausente (null/undefined) não é localização', () => {
    expect(temLocalizacao(null)).toBe(false)
    expect(temLocalizacao(undefined)).toBe(false)
  })
})

describe('validade das coordenadas (faixas do backend)', () => {
  it('aceita os limites e recusa fora deles', () => {
    expect(coordenadasValidas({ latitude: 90, longitude: 180 })).toBe(true)
    expect(coordenadasValidas({ latitude: -90, longitude: -180 })).toBe(true)
    expect(coordenadasValidas({ latitude: 90.000001, longitude: 0 })).toBe(false)
    expect(coordenadasValidas({ latitude: 0, longitude: 180.1 })).toBe(false)
  })

  it('recusa NaN e infinito', () => {
    expect(coordenadasValidas({ latitude: Number.NaN, longitude: 1 })).toBe(false)
    expect(coordenadasValidas({ latitude: 1, longitude: Number.POSITIVE_INFINITY })).toBe(false)
    expect(temLocalizacao({ latitude: Number.NaN, longitude: 1 })).toBe(false)
  })

  it('fora da faixa não é localização, mesmo diferente de (0, 0)', () => {
    expect(temLocalizacao({ latitude: 95, longitude: 10 })).toBe(false)
  })
})

describe('limitarCasas: 6 casas, o que a API aceita', () => {
  it('corta além da sexta casa e devolve número', () => {
    expect(limitarCasas(-22.37605271234)).toBe(-22.376053)
    expect(limitarCasas(-47.37010919)).toBe(-47.370109)
  })
  it('não inventa casas e normaliza -0', () => {
    expect(limitarCasas(-22.5)).toBe(-22.5)
    expect(Object.is(limitarCasas(-0.0000001), 0)).toBe(true)
  })
})

describe('formatarCoordenadas', () => {
  it('latitude primeiro, 6 casas, vírgula decimal', () => {
    expect(formatarCoordenadas({ latitude: -22.3760527, longitude: -47.3701092 })).toBe('-22,376053, -47,370109')
  })
})

describe('enquadramento dos pontos', () => {
  it('nenhum ponto: usa a referência inicial (nada a enquadrar)', () => {
    expect(enquadramentoDe([])).toEqual({ tipo: 'nenhum' })
  })

  it('só (0, 0): também é "nenhum": o mapa nunca estica até o Golfo da Guiné', () => {
    expect(enquadramentoDe([{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0 }])).toEqual({ tipo: 'nenhum' })
  })

  it('UM ponto: centraliza com zoom fixo', () => {
    expect(enquadramentoDe([{ latitude: -22.37, longitude: -47.37 }])).toEqual({ tipo: 'ponto', centro: { latitude: -22.37, longitude: -47.37 }, zoom: ZOOM_UM_PONTO })
  })

  it('pontos idênticos contam como UM', () => {
    const p = { latitude: -22.37, longitude: -47.37 }
    expect(enquadramentoDe([p, { ...p }]).tipo).toBe('ponto')
  })

  it('VÁRIOS pontos: limites que os contêm', () => {
    const e = enquadramentoDe([
      { latitude: -22.37, longitude: -47.37 },
      { latitude: -22.4, longitude: -47.3 },
      { latitude: -22.35, longitude: -47.4 },
    ])
    expect(e).toEqual({ tipo: 'limites', sudoeste: { latitude: -22.4, longitude: -47.4 }, nordeste: { latitude: -22.35, longitude: -47.3 } })
  })

  it('o (0, 0) no meio de pontos reais é ignorado nos limites', () => {
    const e = enquadramentoDe([
      { latitude: -22.37, longitude: -47.37 },
      { latitude: 0, longitude: 0 },
      { latitude: -22.4, longitude: -47.3 },
    ])
    expect(e).toEqual({ tipo: 'limites', sudoeste: { latitude: -22.4, longitude: -47.37 }, nordeste: { latitude: -22.37, longitude: -47.3 } })
  })
})

describe('assinaturaDosPontos: o mapa só reenquadra quando o CONJUNTO muda', () => {
  const a = { id: 1, latitude: -22.37, longitude: -47.37 }
  const b = { id: 2, latitude: -22.4, longitude: -47.3 }

  it('a ordem não importa', () => {
    expect(assinaturaDosPontos([a, b])).toBe(assinaturaDosPontos([b, a]))
  })
  it('um ponto novo ou deslocado muda a assinatura', () => {
    expect(assinaturaDosPontos([a])).not.toBe(assinaturaDosPontos([a, b]))
    expect(assinaturaDosPontos([a, b])).not.toBe(assinaturaDosPontos([a, { ...b, longitude: -47.31 }]))
  })
  it('o (0, 0) não entra', () => {
    expect(assinaturaDosPontos([a, { id: 3, latitude: 0, longitude: 0 }])).toBe(assinaturaDosPontos([a]))
  })
})

describe('referência inicial do mapa (sem nenhum ponto)', () => {
  it('a FHO abre no campus de Araras-SP (referência verificada)', () => {
    const r = referenciaInicial('FHO — Fundação Hermínio Ometto')
    expect(r.centro.latitude).toBeCloseTo(-22.376, 2)
    expect(r.centro.longitude).toBeCloseTo(-47.37, 2)
    expect(r.zoom).toBe(16)
    expect(r.origem).toMatch(/Araras/)
  })

  it('reconhece variações do nome (acento, caixa, sigla)', () => {
    for (const nome of ['fho', 'FHO', 'Fundação Hermínio Ometto', 'FUNDACAO HERMINIO OMETTO', 'Uniararas']) {
      expect(referenciaInicial(nome).zoom, nome).toBe(16)
    }
  })

  it('OUTRA organização NÃO herda o campus da FHO: vista do Brasil', () => {
    for (const nome of ['Prefeitura de Limeira', 'Escola Demonstração (teste)', 'Fhoz Ltda', '']) {
      expect(referenciaInicial(nome), nome).toBe(REFERENCIA_BRASIL)
    }
    expect(referenciaInicial(null)).toBe(REFERENCIA_BRASIL)
    expect(referenciaInicial(undefined)).toBe(REFERENCIA_BRASIL)
  })

  it('a vista do Brasil não impõe limite geográfico: é só um centro e um zoom', () => {
    expect(REFERENCIA_BRASIL.zoom).toBeLessThan(6)
  })
})
