import { describe, expect, it } from 'vitest'
import type { LixeiraResumo } from '@/api/tipos'
import { lixeiraResumo } from '@/test/fabricas'
import { localizacoesDe } from './consulta'

const com = (id: number, latitude: unknown, longitude: unknown) => ({ ...lixeiraResumo({ id }), latitude, longitude }) as unknown as LixeiraResumo

describe('localizacoesDe (coordenadas da listagem)', () => {
  it('lê latitude e longitude de cada item, sem consulta nenhuma', () => {
    const r = localizacoesDe([com(1, -22.376, -47.37), com(2, 0, 0)])
    expect(r.porId.get(1)).toEqual({ latitude: -22.376, longitude: -47.37 })
    expect(r.porId.get(2)).toEqual({ latitude: 0, longitude: 0 }) // (0, 0) é entregue como está; quem decide é a sentinela
    expect(r.falhas).toBe(0)
    expect(r.carregando).toBe(false)
  })

  it('ausente, texto ou não finito = localização DESCONHECIDA (nunca (0, 0))', () => {
    const r = localizacoesDe([com(1, undefined, undefined), com(2, '-22.3', '-47.3'), com(3, Number.NaN, -47), com(4, null, null), com(5, -22.3, -47.3)])
    expect([...r.porId.keys()]).toEqual([5])
    expect(r.falhas).toBe(4)
  })

  it('lista vazia: nada e nenhuma falha', () => {
    expect(localizacoesDe([])).toEqual({ porId: new Map(), carregando: false, falhas: 0 })
  })
})
