import { describe, expect, it } from 'vitest'
import { leitura, lixeiraDetalhe, lixeiraResumo } from '@/test/fabricas'
import { TEXTO_AGUARDANDO, descricaoDaOcupacao, textoUltimaMedicao, ultimaMedicaoDe, valorOperacional, visaoOcupacao } from './ocupacao'

/**
 * A visão da ocupação (Etapa 35) só TRADUZ o campo `ocupacao_operacional` que o Laravel manda: nenhuma
 * comparação de datas, nenhuma leitura do tipo de dispositivo. Estes testes provam justamente isso.
 */
describe('visaoOcupacao: traduz o campo do servidor', () => {
  it('medicao → medida, com o valor OPERACIONAL e o instante de referência', () => {
    const v = visaoOcupacao({ ultima_leitura: null, ocupacao_operacional: { valor_pct: 42, base: 'medicao', referencia_em: '2026-11-03T13:00:00.000Z' } })
    expect(v).toEqual({ tipo: 'medida', valor: 42, medidoEm: '2026-11-03T13:00:00.000Z' })
    expect(valorOperacional(v)).toBe(42)
  })

  it('coleta_simulada → esvaziada, 0 %, com a última medição (98 %) guardada à parte', () => {
    const l = lixeiraDetalhe({
      ocupacao_operacional: { valor_pct: 0, base: 'coleta_simulada', referencia_em: '2026-11-16T22:30:25.903Z' },
      ultima_leitura: leitura({ ocupacao: 98, medido_em: '2026-11-11T19:19:57.000Z', tipo: 'simulado' }),
    })
    const v = visaoOcupacao(l)
    expect(v).toMatchObject({ tipo: 'esvaziada', valor: 0, coletaEm: '2026-11-16T22:30:25.903Z' })
    expect(v.tipo === 'esvaziada' && v.ultimaMedicao).toEqual({ ocupacao: 98, medidoEm: '2026-11-11T19:19:57.000Z', distanciaMm: 140 })
    expect(valorOperacional(v)).toBe(0)
  })

  it('anterior_a_coleta → aguardando, SEM valor (nunca o percentual antigo, nunca 0 %)', () => {
    const l = lixeiraResumo({
      ocupacao: 98,
      ocupacao_operacional: { valor_pct: null, base: 'anterior_a_coleta', referencia_em: '2026-11-16T22:30:25.903Z' },
    })
    const v = visaoOcupacao(l)
    expect(v.tipo).toBe('aguardando')
    expect(valorOperacional(v)).toBeNull()
    expect(v.tipo === 'aguardando' && v.ultimaMedicao?.ocupacao).toBe(98)
    expect(descricaoDaOcupacao(v)).toBe('ocupação aguardando confirmação')
  })

  it('sem_leitura → sem_leitura (nunca 0 %)', () => {
    const v = visaoOcupacao(lixeiraResumo({ ocupacao: null }))
    expect(v).toEqual({ tipo: 'sem_leitura' })
    expect(valorOperacional(v)).toBeNull()
  })

  it('LÊ o campo do servidor, não recalcula: a medição diz 98 %, o servidor diz 12 % operacional, vale o servidor', () => {
    const l = lixeiraResumo({ ocupacao: 98, ocupacao_operacional: { valor_pct: 12, base: 'medicao', referencia_em: '2026-11-02T18:45:00.000Z' } })
    expect(valorOperacional(visaoOcupacao(l))).toBe(12)
  })

  it('o MESMO campo do servidor dá a MESMA visão na listagem e no detalhe (sem divergência)', () => {
    const operacional = { valor_pct: null, base: 'anterior_a_coleta' as const, referencia_em: '2026-11-16T22:30:25.903Z' }
    const resumo = lixeiraResumo({ ocupacao_operacional: operacional })
    const detalhe = lixeiraDetalhe({ ocupacao_operacional: operacional })
    expect(visaoOcupacao(resumo).tipo).toBe(visaoOcupacao(detalhe).tipo)
  })

  it('fixture parcial sem o campo: vale a última medição (compatibilidade), e sem leitura é "sem leitura"', () => {
    expect(visaoOcupacao({ ultima_leitura: leitura({ ocupacao: 33 }) })).toMatchObject({ tipo: 'medida', valor: 33 })
    expect(visaoOcupacao({ ultima_leitura: null })).toEqual({ tipo: 'sem_leitura' })
  })

  it('resposta incoerente (medicao sem valor) cai em "sem leitura", nunca em 0 %', () => {
    expect(visaoOcupacao({ ultima_leitura: null, ocupacao_operacional: { valor_pct: null, base: 'medicao', referencia_em: null } })).toEqual({ tipo: 'sem_leitura' })
  })
})

describe('textos', () => {
  it('"Última medição antes da coleta: 98%" e o texto fixo de aguardando', () => {
    expect(textoUltimaMedicao({ ocupacao: 98, medidoEm: '2026-11-11T19:19:57.000Z', distanciaMm: null })).toBe('Última medição antes da coleta: 98%')
    expect(textoUltimaMedicao(null)).toBeNull()
    expect(TEXTO_AGUARDANDO).toBe('Ocupação aguardando confirmação')
  })

  it('ultimaMedicaoDe entende a leitura do resumo (sem distância) e a completa do detalhe (com distância)', () => {
    expect(ultimaMedicaoDe(lixeiraResumo({ ocupacao: 40 }).ultima_leitura)?.distanciaMm).toBeNull()
    expect(ultimaMedicaoDe(leitura({ ocupacao: 40 }))?.distanciaMm).toBe(140)
    expect(ultimaMedicaoDe(null)).toBeNull()
  })
})
