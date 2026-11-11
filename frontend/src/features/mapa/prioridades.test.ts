import { describe, expect, it } from 'vitest'
import type { Alerta } from '@/api/tipos'
import { alerta, lixeiraResumo } from '@/test/fabricas'
import { montarFila } from './prioridades'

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

  it('crítico vem antes de atenção, mesmo que o atenção seja mais antigo e mais cheio', () => {
    const fila = montarFila(
      [resumo(1, 'REN-001', { ocupacao: 95 }), resumo(2, 'REN-002', { ocupacao: 10 })],
      [aberto(1, 'REN-001', 'atencao', '2026-11-01T08:00:00.000Z'), aberto(2, 'REN-002', 'critico', '2026-11-02T08:00:00.000Z')],
    )
    expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
    expect(fila.map((i) => i.prioridade)).toEqual(['critico', 'atencao'])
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
    it('mesma severidade: o mais ANTIGO primeiro', () => {
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 99 }), resumo(2, 'REN-002', { ocupacao: 50 })],
        [aberto(1, 'REN-001', 'critico', '2026-11-02T12:00:00.000Z'), aberto(2, 'REN-002', 'critico', '2026-11-02T08:00:00.000Z')],
      )
      expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
    })

    it('mesma severidade e mesmo instante: maior ocupação primeiro; sem leitura por último', () => {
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

    it('dispositivo ONLINE com leitura ANTIGA: online (não precisa "verificar"), e a idade da medição vem do medido_em', () => {
      const antiga = lixeiraResumo({
        id: 1,
        codigo: 'REN-001',
        conectividade: 'online',
        ultima_leitura: { id: 9, medido_em: '2026-10-20T10:00:00.000Z', ocupacao_pct: 88, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real' } },
      })
      const [item] = montarFila([antiga], [aberto(1, 'REN-001', 'atencao', '2026-10-20T10:00:00.000Z')])
      expect(item!.conectividade).toBe('online')
      expect(item!.precisaVerificar).toBe(false)
      // O instante exposto é medido_em (relógio do dispositivo), nunca recebido_em: a fila nem recebe esse campo.
      expect(item!.medidoEm).toBe('2026-10-20T10:00:00.000Z')
    })

    it('online e offline com o mesmo alerta têm a MESMA posição: conectividade não muda a prioridade', () => {
      const t = '2026-11-02T08:00:00.000Z'
      const fila = montarFila(
        [resumo(1, 'REN-001', { ocupacao: 60, conectividade: 'offline' }), resumo(2, 'REN-002', { ocupacao: 90, conectividade: 'online' })],
        [aberto(1, 'REN-001', 'atencao', t), aberto(2, 'REN-002', 'atencao', t)],
      )
      // Quem decide é severidade → antiguidade → ocupação, não a conectividade.
      expect(fila.map((i) => i.lixeira.codigo)).toEqual(['REN-002', 'REN-001'])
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
