import { describe, expect, it } from 'vitest'
import { formatarDataHora, formatarDiaHora, formatarDuracao, formatarMarcaEixo, formatarRelativo } from './tempo'

const AGORA = Date.parse('2026-11-09T12:00:00.000Z')
const antes = (ms: number) => AGORA - ms

describe('formatarRelativo', () => {
  it('escolhe a unidade pela distância', () => {
    expect(formatarRelativo(antes(2_000), AGORA)).toBe('agora')
    expect(formatarRelativo(antes(12_000), AGORA)).toBe('há 12 s')
    expect(formatarRelativo(antes(5 * 60_000), AGORA)).toBe('há 5 min')
    expect(formatarRelativo(antes(3 * 3_600_000), AGORA)).toBe('há 3 h')
    expect(formatarRelativo(antes(24 * 3_600_000), AGORA)).toBe('há 1 dia')
    expect(formatarRelativo(antes(6 * 86_400_000), AGORA)).toBe('há 6 dias')
  })

  it('aceita ISO e milissegundos', () => {
    expect(formatarRelativo('2026-11-09T11:55:00.000Z', AGORA)).toBe('há 5 min')
    expect(formatarRelativo(antes(60_000), AGORA)).toBe('há 1 min')
  })

  it('instante no futuro (relógio do dispositivo adiantado) vira "agora", nunca tempo negativo', () => {
    expect(formatarRelativo('2026-11-09T12:03:00.000Z', AGORA)).toBe('agora')
  })
})

describe('formatarDuracao', () => {
  it('formata segundos, minutos, horas e dias', () => {
    expect(formatarDuracao(45)).toBe('45 s')
    expect(formatarDuracao(720)).toBe('12 min')
    expect(formatarDuracao(4497)).toBe('1 h 14 min')
    expect(formatarDuracao(7200)).toBe('2 h')
    expect(formatarDuracao(2 * 86_400 + 3 * 3600)).toBe('2 d 3 h')
  })

  it('nunca devolve duração negativa', () => {
    expect(formatarDuracao(-5)).toBe('0 s')
  })
})

describe('datas no fuso do navegador (a API devolve UTC)', () => {
  it('converte UTC para o horário local de quem olha (America/Sao_Paulo, UTC−3)', () => {
    expect(formatarDataHora('2026-11-02T19:07:00.000Z')).toBe('02/11/2026, 16:07')
    expect(formatarDiaHora('2026-11-02T19:07:00.000Z')).toBe('02/11, 16:07')
  })

  it('rótulos de eixo: hora para 24 h, dia/mês para períodos longos', () => {
    const t = Date.parse('2026-11-02T19:00:00.000Z')
    expect(formatarMarcaEixo(t, true)).toBe('16:00')
    expect(formatarMarcaEixo(t, false)).toBe('02/11')
  })
})
