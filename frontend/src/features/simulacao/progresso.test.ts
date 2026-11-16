import { describe, expect, it } from 'vitest'
import type { ProgressoNivel } from '@/api/tipos'
import { navegacaoPara } from '@/components/layout/navegacao'
import { ocupacaoDe } from './ocupacao'
import { descreverProgresso, etapasCumpridas, resumoDosPontos } from './progresso'

const nivel = (extra: Partial<ProgressoNivel> = {}): ProgressoNivel => ({
  aberto: false, limiar_abre: 90, limiar_fecha: 85, seguidas_acima: 0, seguidas_abaixo: 0, faltam_para_abrir: 3, faltam_para_fechar: null, ...extra,
})

describe('progresso do debounce: textos', () => {
  it('fechado, nenhuma leitura acima: diz quantas são necessárias', () => {
    expect(descreverProgresso(nivel(), 3)).toBe('Nenhuma leitura seguida a partir de 90 %. São necessárias 3 para abrir.')
  })

  it('fechado, no meio do caminho: "Faltam 2 leituras" e "Falta 1 leitura"', () => {
    expect(descreverProgresso(nivel({ seguidas_acima: 1, faltam_para_abrir: 2 }), 3)).toBe('Faltam 2 leituras seguidas a partir de 90 % para abrir (1 de 3).')
    expect(descreverProgresso(nivel({ seguidas_acima: 2, faltam_para_abrir: 1 }), 3)).toBe('Falta 1 leitura seguida a partir de 90 % para abrir (2 de 3).')
  })

  it('aberto: diz quantas faltam para FECHAR e usa o limiar de fechamento (histerese)', () => {
    const aberto = nivel({ aberto: true, faltam_para_abrir: null, faltam_para_fechar: 3, seguidas_abaixo: 0 })
    expect(descreverProgresso(aberto, 3)).toBe('Alerta aberto. Faltam 3 leituras seguidas abaixo de 85 % para fechar.')
    expect(descreverProgresso({ ...aberto, faltam_para_fechar: 1, seguidas_abaixo: 2 }, 3)).toBe('Alerta aberto. Falta 1 leitura seguida abaixo de 85 % para fechar.')
  })

  it('condição já atendida (casos de borda) não vira "faltam 0"', () => {
    expect(descreverProgresso(nivel({ faltam_para_abrir: 0, seguidas_acima: 3 }), 3)).toMatch(/já foi atendida/)
    expect(descreverProgresso(nivel({ aberto: true, faltam_para_abrir: null, faltam_para_fechar: 0, seguidas_abaixo: 3 }), 3)).toMatch(/já estão abaixo de 85 %/)
  })

  it('os pontos contam as etapas do que a lixeira ainda pode fazer (abrir ou fechar)', () => {
    expect(etapasCumpridas(nivel({ seguidas_acima: 2 }))).toBe(2)
    expect(etapasCumpridas(nivel({ aberto: true, seguidas_acima: 3, seguidas_abaixo: 1, faltam_para_abrir: null, faltam_para_fechar: 2 }))).toBe(1)
    expect(resumoDosPontos(nivel({ seguidas_acima: 2 }), 3)).toBe('2 de 3 leituras seguidas a partir de 90 % (abrir)')
  })
})

describe('ocupação digitada', () => {
  it.each([['0', 0], ['50', 50], ['100', 100], [' 7 ', 7], ['007', 7]])('%s é válida', (texto, esperado) => {
    expect(ocupacaoDe(texto)).toBe(esperado)
  })

  it.each([[''], ['abc'], ['101'], ['-1'], ['50,5'], ['50.5'], ['1e2'], ['1000'], ['5 0']])('%s é inválida', (texto) => {
    expect(ocupacaoDe(texto)).toBeNull()
  })
})

describe('menu: o simulador é só do admin', () => {
  const itens = (papel: 'admin' | 'operador' | 'superadmin') => navegacaoPara(papel).flatMap((s) => s.itens.map((i) => i.rotulo))

  it('admin vê "Simulador"; operador e superadmin, não', () => {
    expect(itens('admin')).toContain('Simulador')
    expect(itens('operador')).not.toContain('Simulador')
    expect(itens('superadmin')).not.toContain('Simulador')
  })
})
