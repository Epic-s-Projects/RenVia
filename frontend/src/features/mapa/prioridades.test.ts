import { describe, expect, it } from 'vitest'
import type { Alerta } from '@/api/tipos'
import { alerta, lixeiraResumo } from '@/test/fabricas'
import { destinoPrioritario, dividirFila, grupoDe, montarFila } from './prioridades'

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
    it('dispositivo OFFLINE com alerta crítico: continua na fila e precisa de verificação', () => {
      const [item] = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 96, conectividade: 'offline', estado: 'critico' })],
        [aberto(1, 'REN-001', 'critico', '2026-11-02T08:00:00.000Z')],
      )
      expect(item!.prioridade).toBe('critico')
      expect(item!.conectividade).toBe('offline')
      expect(item!.precisaVerificar).toBe(true)
      // A ocupação continua sendo a da ÚLTIMA medição conhecida, com o instante dela.
      expect(item!.ocupacao).toBe(96)
      expect(item!.medidoEm).toBe('2026-11-02T18:45:00.000Z')
    })

    it('nunca comunicou e sem dispositivo também precisam de verificação', () => {
      const nunca = montarFila([resumo(1, 'REN-001', { conectividade: 'nunca_comunicou' })], [aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z')])
      const sem = montarFila([resumo(2, 'REN-002', { dispositivo: null, origem: 'sem_dispositivo' })], [aberto(2, 'REN-002', 'atencao', '2026-11-02T08:00:00.000Z')])
      expect(nunca[0]!.precisaVerificar).toBe(true)
      expect(sem[0]!.conectividade).toBe('sem_dispositivo')
      expect(sem[0]!.precisaVerificar).toBe(true)
    })

    it('dispositivo ONLINE com leitura ANTIGA: online (não precisa "verificar"), e a idade da medição vem do medido_em; fica em "coleta" porque não há critério de frescor (decisão documentada, Etapa 31)', () => {
      const antiga = lixeiraResumo({
        id: 1,
        codigo: 'REN-001',
        conectividade: 'online',
        ultima_leitura: { id: 9, medido_em: '2026-10-20T10:00:00.000Z', ocupacao_pct: 88, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real' } },
      })
      const [item] = montarFila([antiga], [aberto(1, 'REN-001', 'atencao', '2026-10-20T10:00:00.000Z')])
      expect(item!.conectividade).toBe('online')
      expect(item!.precisaVerificar).toBe(false)
      expect(item!.grupo).toBe('coleta')
      // O instante exposto é medido_em (relógio do dispositivo), nunca recebido_em: a fila nem recebe esse campo.
      expect(item!.medidoEm).toBe('2026-10-20T10:00:00.000Z')
    })

    it('a conectividade decide o GRUPO, não a ocupação: um offline de 99 % fica DEPOIS de um online de 75 %', () => {
      const t = '2026-11-02T08:00:00.000Z'
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 99, conectividade: 'offline' }), resumo(2, 'REN-002', { ocupacao: 75, conectividade: 'online' })],
        [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t)],
      )
      expect(fila.map((i) => [i.lixeira.codigo, i.grupo])).toEqual([
        ['REN-002', 'coleta'],
        ['REN-001', 'verificacao'],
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
    expect(item!.precisaVerificar).toBe(false)
    expect(item!.ocupacao).toBeNull()
  })

  it('tipos sem severidade de nível (não existem hoje) não geram demanda de coleta', () => {
    const estranho = aberto(1, 'REN-001', 'atencao', '2026-11-02T08:00:00.000Z', { severidade: 'informativo' as never })
    expect(montarFila([resumo(1, 'REN-001')], [estranho])).toEqual([])
  })
})

describe('dois grupos: coleta e verificação (Etapa 31)', () => {
  const t = '2026-11-02T08:00:00.000Z'
  const cenario = () => {
    const lixeiras = [
      resumo(1, 'REN-001', { ocupacao: 98, conectividade: 'offline' }), // verificação, a mais cheia de todas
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

  it('coleta: 94, 90, 85, 75 nesta ordem (maior ocupação primeiro)', () => {
    const { lixeiras, alertas } = cenario()
    const { coleta } = dividirFila(montarFila(lixeiras, alertas))
    expect(coleta.map((i) => i.ocupacao)).toEqual([94, 90, 85, 75])
  })

  it('verificação: a última ocupação conhecida, também da maior para a menor (98, 97)', () => {
    const { lixeiras, alertas } = cenario()
    const { verificacao } = dividirFila(montarFila(lixeiras, alertas))
    expect(verificacao.map((i) => [i.lixeira.codigo, i.ocupacao])).toEqual([
      ['REN-001', 98],
      ['REN-006', 97],
    ])
    expect(verificacao.every((i) => i.precisaVerificar)).toBe(true)
  })

  it('a fila inteira lista coleta ANTES de verificação, mesmo com a verificação mais cheia (98 % depois de 75 %)', () => {
    const { lixeiras, alertas } = cenario()
    const fila = montarFila(lixeiras, alertas)
    expect(fila.map((i) => i.grupo)).toEqual(['coleta', 'coleta', 'coleta', 'coleta', 'verificacao', 'verificacao'])
    expect(fila.at(-2)!.lixeira.codigo).toBe('REN-001')
  })

  it('a elegibilidade não muda: lixeira normal (30 %) sem alerta aberto fica de fora, mesmo online e com ocupação', () => {
    const { lixeiras, alertas } = cenario()
    expect(montarFila(lixeiras, alertas).map((i) => i.lixeira.codigo)).not.toContain('REN-007')
  })

  it('UMA entrada por lixeira, sem duplicar quando há atenção e crítico abertos', () => {
    const { lixeiras, alertas } = cenario()
    const fila = montarFila(lixeiras, [...alertas, aberto(2, 'REN-002', 'critico', '2026-11-02T09:00:00.000Z'), aberto(1, 'REN-001', 'critico', t)])
    expect(fila).toHaveLength(6)
    expect(new Set(fila.map((i) => i.lixeira.id)).size).toBe(6)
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

  it('ocupação desconhecida: sem leitura vai por último no grupo, sem virar 0 %', () => {
    const lixeiras = [resumo(1, 'REN-001', { ocupacao: null }), resumo(2, 'REN-002', { ocupacao: 5 })]
    const fila = montarFila(lixeiras, [aberto(1, 'REN-001', 'atencao', '2026-11-01T08:00:00.000Z'), aberto(2, 'REN-002', 'atencao', t)])
    expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
    expect(fila[1]!.ocupacao).toBeNull()
  })

  it('sem leitura E sem comunicação: fica em verificação, sem porcentagem inventada', () => {
    const [item] = montarFila([resumo(1, 'REN-001', { ocupacao: null, conectividade: 'nunca_comunicou' })], [aberto(1, 'REN-001', 'atencao', t)])
    expect(item!.grupo).toBe('verificacao')
    expect(item!.ocupacao).toBeNull()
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
    it('com coleta: o de maior ocupação do grupo de coleta (94 %), não o de verificação (98 %)', () => {
      const { lixeiras, alertas } = cenario()
      expect(destinoPrioritario(montarFila(lixeiras, alertas))!.lixeira.codigo).toBe('REN-002')
    })

    it('sem coleta: o primeiro da verificação, e o grupo dele é identificável', () => {
      const lixeiras = [resumo(1, 'REN-001', { ocupacao: 60, conectividade: 'offline' }), resumo(2, 'REN-002', { ocupacao: 88, conectividade: 'offline' })]
      const alvo = destinoPrioritario(montarFila(lixeiras, [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t)]))!
      expect(alvo.lixeira.codigo).toBe('REN-002')
      expect(alvo.grupo).toBe('verificacao')
    })

    it('fila vazia: null', () => {
      expect(destinoPrioritario([])).toBeNull()
    })
  })

  it('grupoDe é a regra única: online = coleta; offline, nunca comunicou e sem dispositivo = verificação; desconhecido não é afirmado', () => {
    expect(grupoDe('online')).toBe('coleta')
    expect(grupoDe('offline')).toBe('verificacao')
    expect(grupoDe('nunca_comunicou')).toBe('verificacao')
    expect(grupoDe('sem_dispositivo')).toBe('verificacao')
    expect(grupoDe(null)).toBe('coleta')
  })
})
