import { describe, expect, it } from 'vitest'
import { lixeiraResumo } from '@/test/fabricas'
import type { Filtros } from '@/features/lixeiras/apresentacao'
import { filtrarMapa, pinosDe, resumirLocalizacao, situacaoLocal, situacoesPorId } from './pontos'
import type { Coordenadas } from './localizacao'

const SEM_FILTRO: Filtros = { estado: null, conectividade: null, origem: null, busca: '' }

const a = lixeiraResumo({ id: 1, codigo: 'REN-001', estado: 'critico', origem: 'real', ocupacao: 95 })
const b = lixeiraResumo({ id: 2, codigo: 'REN-002', estado: 'normal', origem: 'simulado', conectividade: 'offline', ocupacao: 20 })
const c = lixeiraResumo({ id: 3, codigo: 'REN-003', estado: 'atencao', origem: 'simulado', ocupacao: null })
const d = lixeiraResumo({ id: 4, codigo: 'REN-004' })
const todas = [a, b, c, d]

// 1 localizada, 2 sem localização (0,0), 3 localizada (eixo zero), 4 AINDA DESCONHECIDA (detalhe não respondeu).
const coordenadas = new Map<number, Coordenadas>([
  [1, { latitude: -22.37, longitude: -47.37 }],
  [2, { latitude: 0, longitude: 0 }],
  [3, { latitude: 0, longitude: -47.4 }],
])
const situacoes = situacoesPorId(todas, coordenadas)

describe('situação de localização: TRÊS estados', () => {
  it('localizada, sem localização (0, 0) e desconhecida', () => {
    expect(situacaoLocal({ latitude: -22.37, longitude: -47.37 })).toBe('localizada')
    expect(situacaoLocal({ latitude: 0, longitude: 0 })).toBe('sem_localizacao')
    expect(situacaoLocal(undefined)).toBe('desconhecida')
  })

  it('desconhecida NÃO é "sem localização": o detalhe ainda não respondeu', () => {
    expect(situacoes.get(4)).toBe('desconhecida')
    expect(situacoes.get(2)).toBe('sem_localizacao')
  })
})

describe('marcadores', () => {
  it('(0, 0) não produz marcador; eixo zero com o outro diferente produz', () => {
    const pinos = pinosDe(todas, coordenadas)
    expect(pinos.map((p) => p.id)).toEqual([1, 3])
  })

  it('o marcador leva as TRÊS dimensões sem misturá-las', () => {
    const [pino] = pinosDe([a], coordenadas)
    expect(pino).toMatchObject({ estado: 'critico', conectividade: 'online', origem: 'real', ocupacao: 95, latitude: -22.37, longitude: -47.37 })
    const [outro] = pinosDe([b], new Map([[2, { latitude: -22.4, longitude: -47.3 }]]))
    // simulado, offline e normal: três dimensões independentes.
    expect(outro).toMatchObject({ estado: 'normal', conectividade: 'offline', origem: 'simulado' })
  })

  it('sem leitura: ocupação null (nunca 0)', () => {
    const [pino] = pinosDe([c], coordenadas)
    expect(pino!.ocupacao).toBeNull()
  })

  it('lixeira sem dispositivo: conectividade "sem_dispositivo"', () => {
    const sem = lixeiraResumo({ id: 9, codigo: 'REN-009', dispositivo: null, origem: 'sem_dispositivo' })
    const [pino] = pinosDe([sem], new Map([[9, { latitude: -22.4, longitude: -47.3 }]]))
    expect(pino!.conectividade).toBe('sem_dispositivo')
  })
})

describe('resumo de localização', () => {
  it('conta as três situações', () => {
    expect(resumirLocalizacao(todas, situacoes)).toEqual({ total: 4, localizadas: 2, semLocalizacao: 1, desconhecidas: 1 })
  })

  it('o estado atual do banco: TODAS em (0, 0) → zero localizadas e todas sem localização (não "sem lixeiras")', () => {
    const vinte = Array.from({ length: 20 }, (_, i) => lixeiraResumo({ id: i + 1, codigo: `REN-${String(i + 1).padStart(3, '0')}` }))
    const zeros = new Map(vinte.map((l) => [l.id, { latitude: 0, longitude: 0 }]))
    const s = situacoesPorId(vinte, zeros)
    expect(resumirLocalizacao(vinte, s)).toEqual({ total: 20, localizadas: 0, semLocalizacao: 20, desconhecidas: 0 })
    expect(pinosDe(vinte, zeros)).toEqual([])
  })
})

describe('filtros do mapa', () => {
  const ids = (l: { id: number }[]) => l.map((x) => x.id)

  it('sem filtro: todas', () => {
    expect(ids(filtrarMapa(todas, SEM_FILTRO, 'todas', situacoes))).toEqual([1, 2, 3, 4])
  })

  it('por estado, origem e conectividade (os mesmos da listagem)', () => {
    expect(ids(filtrarMapa(todas, { ...SEM_FILTRO, estado: 'critico' }, 'todas', situacoes))).toEqual([1])
    expect(ids(filtrarMapa(todas, { ...SEM_FILTRO, origem: 'simulado' }, 'todas', situacoes))).toEqual([2, 3])
    expect(ids(filtrarMapa(todas, { ...SEM_FILTRO, conectividade: 'offline' }, 'todas', situacoes))).toEqual([2])
  })

  it('busca por código, sem acento nem caixa', () => {
    expect(ids(filtrarMapa(todas, { ...SEM_FILTRO, busca: 'ren-003' }, 'todas', situacoes))).toEqual([3])
  })

  it('com localização: só as localizadas (a desconhecida fica de fora: ainda não se sabe)', () => {
    expect(ids(filtrarMapa(todas, SEM_FILTRO, 'com', situacoes))).toEqual([1, 3])
  })

  it('sem localização: só as de (0, 0) (a desconhecida também fica de fora)', () => {
    expect(ids(filtrarMapa(todas, SEM_FILTRO, 'sem', situacoes))).toEqual([2])
  })

  it('os filtros se combinam', () => {
    expect(ids(filtrarMapa(todas, { ...SEM_FILTRO, origem: 'simulado' }, 'com', situacoes))).toEqual([3])
  })
})
