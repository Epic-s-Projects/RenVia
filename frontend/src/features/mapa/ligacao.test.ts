import { describe, expect, it } from 'vitest'
import { AVISO_LIGACAO, assinaturaDaLigacao, montarLigacao } from './ligacao'

const ORIGEM = { latitude: -22.3745, longitude: -47.3695 }
const DESTINO = { latitude: -22.373554, longitude: -47.368741 }

describe('ligação indicativa (geometria de exatamente dois pontos)', () => {
  it('com origem e destino válidos: a ligação tem os dois pontos e a distância de Haversine', () => {
    const l = montarLigacao(ORIGEM, DESTINO)!
    expect(l.origem).toEqual(ORIGEM)
    expect(l.destino).toEqual(DESTINO)
    expect(l.distanciaM).toBeGreaterThan(100)
    expect(l.distanciaM).toBeLessThan(160)
  })

  it('SEM origem não existe ligação, e nenhuma origem fictícia é usada', () => {
    expect(montarLigacao(null, DESTINO)).toBeNull()
  })

  it('sem destino localizado: sem ligação', () => {
    expect(montarLigacao(ORIGEM, null)).toBeNull()
  })

  it('coordenada inválida: sem ligação (nunca uma linha para lugar nenhum)', () => {
    expect(montarLigacao({ latitude: 200, longitude: 0 }, DESTINO)).toBeNull()
    expect(montarLigacao(ORIGEM, { latitude: Number.NaN, longitude: 1 })).toBeNull()
  })

  it('origem igual ao destino: ligação de 0 m (válida, sem NaN)', () => {
    expect(montarLigacao(DESTINO, DESTINO)!.distanciaM).toBe(0)
  })

  it('a assinatura muda só quando a GEOMETRIA muda', () => {
    const a = assinaturaDaLigacao(montarLigacao(ORIGEM, DESTINO))
    expect(assinaturaDaLigacao(montarLigacao({ ...ORIGEM }, { ...DESTINO }))).toBe(a)
    expect(assinaturaDaLigacao(montarLigacao({ ...ORIGEM, longitude: -47.37 }, DESTINO))).not.toBe(a)
    expect(assinaturaDaLigacao(montarLigacao(ORIGEM, { ...DESTINO, latitude: -22.3736 }))).not.toBe(a)
    expect(assinaturaDaLigacao(null)).toBe('')
  })

  it('o aviso obrigatório diz que é indicativa e que não é percurso', () => {
    expect(AVISO_LIGACAO).toBe(
      'Ligação indicativa: esta linha mostra a direção até a lixeira, mas não representa um percurso pelas ruas ou caminhos do campus.',
    )
  })
})
