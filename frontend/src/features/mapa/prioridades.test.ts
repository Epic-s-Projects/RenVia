import { describe, expect, it } from 'vitest'
import type { Alerta } from '@/api/tipos'
import { alerta, lixeiraResumo } from '@/test/fabricas'
import { destinoPrioritario, montarFila, semComunicacaoRecente } from './prioridades'

/** Alerta aberto de uma lixeira (id de alerta sequencial por teste). */
let seq = 0
const aberto = (lixeiraId: number, codigo: string, severidade: 'atencao' | 'critico', abertoEm: string, extra: Partial<Alerta> = {}): Alerta =>
  alerta({
    id: ++seq,
    tipo: severidade === 'critico' ? 'nivel_critico' : 'nivel_atencao',
    severidade,
    aberto_em: abertoEm,
    lixeira: { id: lixeiraId, codigo, descricao: `Descrição ${codigo}`, origem: 'real' },
    ...extra,
  })

const resumo = (id: number, codigo: string, extra: Parameters<typeof lixeiraResumo>[0] = {}) => lixeiraResumo({ id, codigo, ...extra })

describe('fila de prioridades de coleta', () => {
  it('sem alerta aberto a fila é VAZIA: nada é inventado para preencher a tela', () => {
    expect(montarFila([resumo(1, 'REN-001'), resumo(2, 'REN-002', { ocupacao: 99 })], [])).toEqual([])
  })

  it('a ocupação decide, não a severidade: um atenção mais cheio vem antes de um crítico menos cheio (a severidade continua visível)', () => {
    const fila = montarFila(
      [resumo(1, 'REN-001', { ocupacao: 88 }), resumo(2, 'REN-002', { ocupacao: 86 })],
      [aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z'), aberto(2, 'REN-002', 'critico', '2026-11-01T08:00:00.000Z')],
    )
    expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-001', 'REN-002'])
    expect(fila.map((i) => i.prioridade)).toEqual(['atencao', 'critico'])
  })

  describe('uma lixeira, UMA entrada', () => {
    const lixeiras = [resumo(5, 'REN-005', { ocupacao: 93, estado: 'critico', alertas_abertos: 2 })]
    const atencao = aberto(5, 'REN-005', 'atencao', '2026-11-02T10:00:00.000Z')
    const critico = aberto(5, 'REN-005', 'critico', '2026-11-02T12:00:00.000Z')

    it('atenção + crítico abertos na mesma lixeira: uma entrada, prioridade CRÍTICO', () => {
      const fila = montarFila(lixeiras, [atencao, critico])
      expect(fila).toHaveLength(1)
      expect(fila[0]!.prioridade).toBe('critico')
    })

    it('os dois alertas ficam como contexto, o de maior severidade primeiro', () => {
      const [item] = montarFila(lixeiras, [atencao, critico])
      expect(item!.alertas.map((a) => a.severidade)).toEqual(['critico', 'atencao'])
    })

    it('"aberto desde" é o instante do alerta de MAIOR severidade (desde quando está crítico)', () => {
      const [item] = montarFila(lixeiras, [atencao, critico])
      expect(item!.abertoDesde).toBe('2026-11-02T12:00:00.000Z')
    })

    it('a ordem de chegada dos alertas não muda o resultado', () => {
      expect(montarFila(lixeiras, [critico, atencao])).toEqual(montarFila(lixeiras, [atencao, critico]))
    })
  })

  it('alertas RESOLVIDOS (histórico) nunca entram na fila', () => {
    const resolvido = aberto(1, 'REN-001', 'critico', '2026-10-30T08:00:00.000Z', { estado: 'resolvido', resolvido_em: '2026-10-30T09:00:00.000Z', motivo_resolucao: 'histerese' })
    expect(montarFila([resumo(1, 'REN-001')], [resolvido])).toEqual([])
  })

  it('um resolvido não contamina a entrada de uma lixeira que tem um alerta aberto', () => {
    const resolvido = aberto(1, 'REN-001', 'critico', '2026-10-30T08:00:00.000Z', { estado: 'resolvido', resolvido_em: '2026-10-30T09:00:00.000Z' })
    const [item] = montarFila([resumo(1, 'REN-001')], [resolvido, aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z')])
    expect(item!.prioridade).toBe('atencao')
    expect(item!.alertas).toHaveLength(1)
  })

  describe('desempate (determinístico)', () => {
    it('a MAIOR ocupação primeiro, mesmo que o alerta seja mais recente', () => {
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 99 }), resumo(2, 'REN-002', { ocupacao: 50 })],
        [aberto(1, 'REN-001', 'critico', '2026-11-02T12:00:00.000Z'), aberto(2, 'REN-002', 'critico', '2026-11-02T08:00:00.000Z')],
      )
      expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-001', 'REN-002'])
    })

    it('ocupação igual: o alerta aberto mais ANTIGO primeiro', () => {
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 90 }), resumo(2, 'REN-002', { ocupacao: 90 })],
        [aberto(1, 'REN-001', 'critico', '2026-11-02T12:00:00.000Z'), aberto(2, 'REN-002', 'critico', '2026-11-02T08:00:00.000Z')],
      )
      expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
    })

    it('mesma severidade e mesmo instante: maior ocupação primeiro; sem leitura por último (sem inventar 0 %)', () => {
      const t = '2026-11-02T08:00:00.000Z'
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 70 }), resumo(2, 'REN-002', { ocupacao: 95 }), resumo(3, 'REN-003', { ocupacao: null })],
        [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t), aberto(3, 'REN-003', 'atencao', t)],
      )
      expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001', 'REN-003'])
    })

    it('tudo igual: código em ordem NATURAL (REN-2 antes de REN-10) e, por fim, o id', () => {
      const t = '2026-11-02T08:00:00.000Z'
      const fila = montarFila(
        [resumo(10, 'REN-10', { ocupacao: 80 }), resumo(2, 'REN-2', { ocupacao: 80 })],
        [aberto(10, 'REN-10', 'atencao', t), aberto(2, 'REN-2', 'atencao', t)],
      )
      expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-2', 'REN-10'])
    })

    it('a ordem das entradas não depende da ordem dos dados recebidos', () => {
      const lixeiras = [resumo(1, 'REN-001', { ocupacao: 70 }), resumo(2, 'REN-002', { ocupacao: 95 }), resumo(3, 'REN-003')]
      const alertas = [aberto(1, 'REN-001', 'atencao', '2026-11-02T09:00:00.000Z'), aberto(2, 'REN-002', 'critico', '2026-11-02T08:00:00.000Z'), aberto(3, 'REN-003', 'atencao', '2026-11-01T08:00:00.000Z')]
      const a = montarFila(lixeiras, alertas).map((i) => i.lixeira.id)
      const b = montarFila([...lixeiras].reverse(), [...alertas].reverse()).map((i) => i.lixeira.id)
      expect(b).toEqual(a)
    })
  })

  describe('conectividade ≠ atualidade da leitura ≠ prioridade', () => {
    it('dispositivo OFFLINE com alerta crítico: continua na fila, sinalizado como sem comunicação recente', () => {
      const [item] = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 96, conectividade: 'offline', estado: 'critico' })],
        [aberto(1, 'REN-001', 'critico', '2026-11-02T08:00:00.000Z')],
      )
      expect(item!.prioridade).toBe('critico')
      expect(item!.conectividade).toBe('offline')
      expect(item!.semComunicacaoRecente).toBe(true)
      // A ocupação continua sendo a da ÚLTIMA medição conhecida, com o instante dela.
      expect(item!.ocupacao).toBe(96)
      expect(item!.medidoEm).toBe('2026-11-02T18:45:00.000Z')
    })

    it('nunca comunicou e sem dispositivo também são sinalizados como sem comunicação recente', () => {
      const nunca = montarFila([resumo(1, 'REN-001', { conectividade: 'nunca_comunicou' })], [aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z')])
      const sem = montarFila([resumo(2, 'REN-002', { dispositivo: null, origem: 'sem_dispositivo' })], [aberto(2, 'REN-002', 'atencao', '2026-11-02T08:00:00.000Z')])
      expect(nunca[0]!.semComunicacaoRecente).toBe(true)
      expect(sem[0]!.conectividade).toBe('sem_dispositivo')
      expect(sem[0]!.semComunicacaoRecente).toBe(true)
    })

    it('dispositivo ONLINE com leitura ANTIGA: online (sem aviso), e a idade da medição vem do medido_em; não há critério de frescor (decisão documentada, Etapa 31)', () => {
      const antiga = lixeiraResumo({
        id: 1,
        codigo: 'REN-001',
        conectividade: 'online',
        ultima_leitura: { id: 9, medido_em: '2026-10-20T10:00:00.000Z', ocupacao_pct: 88, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real' } },
      })
      const [item] = montarFila([antiga], [aberto(1, 'REN-001', 'atencao', '2026-10-20T10:00:00.000Z')])
      expect(item!.conectividade).toBe('online')
      expect(item!.semComunicacaoRecente).toBe(false)
      // O instante exposto é medido_em (relógio do dispositivo), nunca recebido_em: a fila nem recebe esse campo.
      expect(item!.medidoEm).toBe('2026-10-20T10:00:00.000Z')
    })

    it('a conectividade NÃO separa a lista: um offline de 99 % vem ANTES de um online de 75 %', () => {
      const t = '2026-11-02T08:00:00.000Z'
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 99, conectividade: 'offline' }), resumo(2, 'REN-002', { ocupacao: 75, conectividade: 'online' })],
        [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t)],
      )
      expect(fila.map((i) => [i.lixeira.codigo, i.semComunicacaoRecente])).toEqual([
        ['REN-001', true],
        ['REN-002', false],
      ])
    })

    it('sem leitura: ocupação e medição são null (nunca 0 %)', () => {
      const [item] = montarFila([resumo(1, 'REN-001', { ocupacao: null })], [aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z')])
      expect(item!.ocupacao).toBeNull()
      expect(item!.medidoEm).toBeNull()
    })
  })

  describe('REAL × SIMULADO', () => {
    it('a origem acompanha a entrada (o dado simulado nunca se passa por real)', () => {
      const t = '2026-11-02T08:00:00.000Z'
      const fila = montarFila(
        [resumo(1, 'REN-001', { origem: 'real' }), resumo(2, 'REN-002', { origem: 'simulado' })],
        [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t)],
      )
      expect(Object.fromEntries(fila.map((i) => [i.lixeira.codigo, i.origem]))).toEqual({ 'REN-001': 'real', 'REN-002': 'simulado' })
    })
  })

  it('alerta de uma lixeira que ainda não está na listagem (corrida entre consultas): entra com os dados do alerta, sem inventar o resto', () => {
    const [item] = montarFila([], [aberto(77, 'REN-077', 'critico', '2026-11-02T08:00:00.000Z')])
    expect(item!.lixeira).toEqual({ id: 77, codigo: 'REN-077', descricao: 'Descrição REN-077' })
    expect(item!.resumo).toBeNull()
    expect(item!.conectividade).toBeNull()
    expect(item!.semComunicacaoRecente).toBe(false)
    expect(item!.ocupacao).toBeNull()
  })

  it('tipos sem severidade de nível (não existem hoje) não geram demanda de coleta', () => {
    const estranho = aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z', { severidade: 'informativo' as never })
    expect(montarFila([resumo(1, 'REN-001')], [estranho])).toEqual([])
  })
})

describe('UMA lista de prioridades de coleta (Etapa 36)', () => {
  const t = '2026-11-02T08:00:00.000Z'
  const cenario = () => {
    const lixeiras = [
      resumo(1, 'REN-001', { ocupacao: 98, conectividade: 'offline' }), // a mais cheia, offline
      resumo(2, 'REN-002', { ocupacao: 94, conectividade: 'online' }),
      resumo(3, 'REN-003', { ocupacao: 90, conectividade: 'online' }),
      resumo(4, 'REN-004', { ocupacao: 85, conectividade: 'online' }),
      resumo(5, 'REN-005', { ocupacao: 75, conectividade: 'online' }),
      resumo(6, 'REN-006', { ocupacao: 97, conectividade: 'nunca_comunicou' }),
      resumo(7, 'REN-007', { ocupacao: 30, conectividade: 'online' }), // normal, sem alerta
    ]
    const alertas = [1, 2, 3, 4, 5, 6].map((id) => aberto(id, `REN-00${id}`, 'atencao', t))
    return { lixeiras, alertas }
  }

  it('online e offline com alerta aberto aparecem na MESMA lista, da maior ocupação para a menor', () => {
    const { lixeiras, alertas } = cenario()
    const fila = montarFila(lixeiras, alertas)
    expect(fila.map((i) => [i.lixeira.codigo, i.ocupacao, i.conectividade])).toEqual([
      ['REN-001', 98, 'offline'],
      ['REN-006', 97, 'nunca_comunicou'],
      ['REN-002', 94, 'online'],
      ['REN-003', 90, 'online'],
      ['REN-004', 85, 'online'],
      ['REN-005', 75, 'online'],
    ])
  })

  it('a conectividade continua disponível em cada item: só o offline (e equivalentes) é sinalizado', () => {
    const { lixeiras, alertas } = cenario()
    const fila = montarFila(lixeiras, alertas)
    expect(fila.filter((i) => i.semComunicacaoRecente).map((i) => i.lixeira.codigo)).toEqual(['REN-001', 'REN-006'])
  })

  it('lixeira normal (30 %), online e sem alerta aberto, fica de fora', () => {
    const { lixeiras, alertas } = cenario()
    expect(montarFila(lixeiras, alertas).map((i) => i.lixeira.codigo)).not.toContain('REN-007')
  })

  it('a elegibilidade vem do ALERTA, não do percentual: histerese (alerta aberto com 68 %, abaixo do limiar de 70) continua na lista', () => {
    const fila = montarFila([resumo(1, 'REN-001', { ocupacao: 68 })], [aberto(1, 'REN-001', 'atencao', t)])
    expect(fila.map((i) => i.ocupacao)).toEqual([68])
  })

  it('UMA entrada por lixeira, sem duplicar quando há atenção e crítico abertos', () => {
    const { lixeiras, alertas } = cenario()
    const fila = montarFila(lixeiras, [...alertas, aberto(2, 'REN-002', 'critico', '2026-11-02T09:00:00.000Z'), aberto(1, 'REN-001', 'critico', t)])
    expect(fila).toHaveLength(6)
    expect(new Set(fila.map((i) => i.lixeira.id)).size).toBe(6)
    expect(fila.find((i) => i.lixeira.id === 2)!.prioridade).toBe('critico')
  })

  it('empate de ocupação: o alerta aberto mais ANTIGO primeiro; depois o código; por fim o id', () => {
    const lixeiras = [
      resumo(10, 'REN-010', { ocupacao: 90 }),
      resumo(11, 'REN-011', { ocupacao: 90 }),
      resumo(12, 'REN-012', { ocupacao: 90 }),
      resumo(13, 'REN-012', { ocupacao: 90 }), // mesmo código (outra organização não chega aqui, mas o id desempata)
    ]
    const fila = montarFila(lixeiras, [
      aberto(10, 'REN-010', 'atencao', '2026-11-02T10:00:00.000Z'),
      aberto(11, 'REN-011', 'atencao', '2026-11-02T08:00:00.000Z'),
      aberto(12, 'REN-012', 'atencao', '2026-11-02T10:00:00.000Z'),
      aberto(13, 'REN-012', 'atencao', '2026-11-02T10:00:00.000Z'),
    ])
    expect(fila.map((i) => i.lixeira.id)).toEqual([11, 10, 12, 13])
  })

  it('sem leitura vai por último, sem virar 0 %', () => {
    const lixeiras = [resumo(1, 'REN-001', { ocupacao: null }), resumo(2, 'REN-002', { ocupacao: 5 })]
    const fila = montarFila(lixeiras, [aberto(1, 'REN-001', 'atencao', '2026-11-01T08:00:00.000Z'), aberto(2, 'REN-002', 'atencao', t)])
    expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
    expect(fila[1]!.ocupacao).toBeNull()
    expect(fila[1]!.visao.tipo).toBe('sem_leitura')
  })

  it('ocupação operacional NÃO confirmada (coleta real posterior à medição): fica na lista, depois das conhecidas, sem usar o percentual antigo', () => {
    const naoConfirmada = resumo(1, 'REN-001', {
      ocupacao: 99,
      ocupacao_operacional: { valor_pct: null, base: 'anterior_a_coleta', referencia_em: '2026-11-03T10:00:00.000Z' },
    })
    const fila = montarFila([naoConfirmada, resumo(2, 'REN-002', { ocupacao: 10 })], [aberto(1, 'REN-001', 'atencao', '2026-11-01T08:00:00.000Z'), aberto(2, 'REN-002', 'atencao', t)])
    expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
    expect(fila[1]!.ocupacao).toBeNull()
    expect(fila[1]!.visao.tipo).toBe('aguardando')
  })

  it('a ordem usa a ocupação OPERACIONAL, não a última medição (esvaziada por coleta simulada = 0, depois das demais)', () => {
    const esvaziada = resumo(1, 'REN-001', {
      ocupacao: 98,
      ocupacao_operacional: { valor_pct: 0, base: 'coleta_simulada', referencia_em: '2026-11-03T10:00:00.000Z' },
    })
    const fila = montarFila([esvaziada, resumo(2, 'REN-002', { ocupacao: 20 })], [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t)])
    expect(fila.map((i) => [i.lixeira.codigo, i.ocupacao])).toEqual([
      ['REN-002', 20],
      ['REN-001', 0],
    ])
  })

  it('o resultado não depende da ordem em que os dados chegam', () => {
    const { lixeiras, alertas } = cenario()
    const a = montarFila(lixeiras, alertas).map((i) => i.lixeira.id)
    const b = montarFila([...lixeiras].reverse(), [...alertas].reverse()).map((i) => i.lixeira.id)
    expect(b).toEqual(a)
  })

  it('não altera limiares, estado nem alertas das entradas (só reorganiza)', () => {
    const { lixeiras, alertas } = cenario()
    const antes = JSON.stringify([lixeiras, alertas])
    const fila = montarFila(lixeiras, alertas)
    expect(JSON.stringify([lixeiras, alertas])).toBe(antes)
    expect(fila.find((i) => i.lixeira.id === 2)!.alertas).toEqual([alertas[1]])
  })

  describe('destino prioritário', () => {
    it('é o primeiro da lista, mesmo offline (98 % offline vem antes de 94 % online)', () => {
      const { lixeiras, alertas } = cenario()
      expect(destinoPrioritario(montarFila(lixeiras, alertas))!.lixeira.codigo).toBe('REN-001')
    })

    it('fila vazia: null', () => {
      expect(destinoPrioritario([])).toBeNull()
    })
  })

  it('semComunicacaoRecente é a regra única: online não; offline, nunca comunicou e sem dispositivo sim; desconhecido não é afirmado', () => {
    expect(semComunicacaoRecente('online')).toBe(false)
    expect(semComunicacaoRecente('offline')).toBe(true)
    expect(semComunicacaoRecente('nunca_comunicou')).toBe(true)
    expect(semComunicacaoRecente('sem_dispositivo')).toBe(true)
    expect(semComunicacaoRecente(null)).toBe(false)
  })
})
