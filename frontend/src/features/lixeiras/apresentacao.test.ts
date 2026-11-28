import { describe, expect, it } from 'vitest'
import { lixeiraResumo } from '@/test/fabricas'
import { conectividadeDe, emAlertaSemComunicacao, filtrar, ordenar, resumir } from './apresentacao'

const l = lixeiraResumo

describe('ordenação por prioridade', () => {
  it('o estado vem primeiro (crítico → atenção → normal); dentro dele, a maior ocupação, online ou não', () => {
    const lista = [
      l({ id: 1, codigo: 'A-NORMAL', estado: 'normal', ocupacao: 99 }),
      l({ id: 2, codigo: 'B-ATENCAO-ON', estado: 'atencao', ocupacao: 75, conectividade: 'online' }),
      l({ id: 3, codigo: 'C-CRITICO-ON', estado: 'critico', ocupacao: 91, conectividade: 'online' }),
      l({ id: 4, codigo: 'D-ATENCAO-OFF', estado: 'atencao', ocupacao: 72, conectividade: 'offline' }),
      l({ id: 5, codigo: 'E-CRITICO-OFF', estado: 'critico', ocupacao: 90, conectividade: 'offline' }),
    ]
    expect(ordenar(lista, 'prioridade').map((x) => x.codigo)).toEqual(['C-CRITICO-ON', 'E-CRITICO-OFF', 'B-ATENCAO-ON', 'D-ATENCAO-OFF', 'A-NORMAL'])
  })

  it('REN-030 (95 %, crítico, online) vem ANTES de REN-002 e REN-004 (94 %, crítico, offline)', () => {
    const lista = [
      l({ id: 2, codigo: 'REN-002', estado: 'critico', ocupacao: 94, conectividade: 'offline' }),
      l({ id: 4, codigo: 'REN-004', estado: 'critico', ocupacao: 94, conectividade: 'offline' }),
      l({ id: 22, codigo: 'REN-030', estado: 'critico', ocupacao: 95, conectividade: 'online' }),
    ]
    expect(ordenar(lista, 'prioridade').map((x) => x.codigo)).toEqual(['REN-030', 'REN-002', 'REN-004'])
    // O offline continua identificado: a posição mudou, o dado da conectividade não.
    expect(conectividadeDe(lista[0]!)).toBe('offline')
  })

  it('só com a MESMA ocupação e o mesmo estado a lixeira sem comunicação vem antes da online', () => {
    const lista = [
      l({ id: 1, codigo: 'REN-001', estado: 'critico', ocupacao: 94, conectividade: 'online' }),
      l({ id: 2, codigo: 'REN-002', estado: 'critico', ocupacao: 94, conectividade: 'offline' }),
      l({ id: 3, codigo: 'REN-003', estado: 'critico', ocupacao: 94, conectividade: 'nunca_comunicou' }),
      l({ id: 4, codigo: 'REN-004', estado: 'critico', ocupacao: 94, conectividade: 'online' }),
    ]
    // Sem comunicação primeiro (002, 003, em ordem de código), depois as online (001, 004).
    expect(ordenar(lista, 'prioridade').map((x) => x.codigo)).toEqual(['REN-002', 'REN-003', 'REN-001', 'REN-004'])
  })

  it('o estado continua mandando: atenção offline com 80 % não passa crítico online com 91 %; crítico com 91 % passa atenção com 99 %', () => {
    const lista = [
      l({ id: 1, codigo: 'ATENCAO-99', estado: 'atencao', ocupacao: 99, conectividade: 'online' }),
      l({ id: 2, codigo: 'CRITICO-91', estado: 'critico', ocupacao: 91, conectividade: 'online' }),
      l({ id: 3, codigo: 'ATENCAO-80-OFF', estado: 'atencao', ocupacao: 80, conectividade: 'offline' }),
    ]
    expect(ordenar(lista, 'prioridade').map((x) => x.codigo)).toEqual(['CRITICO-91', 'ATENCAO-99', 'ATENCAO-80-OFF'])
  })

  it('sem ocupação numérica não vira 0 %: fica depois de quem tem número, mesmo 0 %; empate entre elas pela comunicação, código e id', () => {
    const lista = [
      l({ id: 10, codigo: 'REN-010', estado: 'atencao', ocupacao: null, conectividade: 'online' }),
      l({ id: 11, codigo: 'REN-011', estado: 'atencao', ocupacao: null, conectividade: 'offline' }),
      l({ id: 12, codigo: 'REN-012', estado: 'atencao', ocupacao: 0, conectividade: 'online' }),
    ]
    expect(ordenar(lista, 'prioridade').map((x) => x.codigo)).toEqual(['REN-012', 'REN-011', 'REN-010'])
  })

  it('desempate final: código em ordem natural (REN-2 antes de REN-10) e, por fim, o id', () => {
    const lista = [
      l({ id: 30, codigo: 'REN-10', estado: 'critico', ocupacao: 90 }),
      l({ id: 20, codigo: 'REN-2', estado: 'critico', ocupacao: 90 }),
      l({ id: 9, codigo: 'REN-2', estado: 'critico', ocupacao: 90 }),
    ]
    expect(ordenar(lista, 'prioridade').map((x) => x.id)).toEqual([9, 20, 30])
  })

  it('a ordem não depende da ordem em que a lista chega', () => {
    const base = [
      l({ id: 2, codigo: 'REN-002', estado: 'critico', ocupacao: 94, conectividade: 'offline' }),
      l({ id: 22, codigo: 'REN-030', estado: 'critico', ocupacao: 95, conectividade: 'online' }),
      l({ id: 4, codigo: 'REN-004', estado: 'critico', ocupacao: 94, conectividade: 'offline' }),
    ]
    const esperado = ['REN-030', 'REN-002', 'REN-004']
    expect(ordenar(base, 'prioridade').map((x) => x.codigo)).toEqual(esperado)
    expect(ordenar([...base].reverse(), 'prioridade').map((x) => x.codigo)).toEqual(esperado)
  })

  it('dentro do mesmo grupo, maior ocupação primeiro; sem leitura por último; empate pelo código', () => {
    const lista = [
      l({ id: 1, codigo: 'REN-003', ocupacao: 10 }),
      l({ id: 2, codigo: 'REN-002', ocupacao: null }),
      l({ id: 3, codigo: 'REN-001', ocupacao: 60 }),
      l({ id: 4, codigo: 'REN-010', ocupacao: 10 }),
    ]
    expect(ordenar(lista, 'prioridade').map((x) => x.codigo)).toEqual(['REN-001', 'REN-003', 'REN-010', 'REN-002'])
  })

  it('"Maior ocupação" usa a ocupação OPERACIONAL: 0 % após coleta simulada vai para o fim; aguardando confirmação, depois dela (nunca o 98 % antigo)', () => {
    const coleta = '2026-11-16T22:30:25.903Z'
    const lista = [
      l({ id: 1, codigo: 'SIM-COLETADA', ocupacao: 98, ocupacao_operacional: { valor_pct: 0, base: 'coleta_simulada', referencia_em: coleta } }),
      l({ id: 2, codigo: 'REAL-AGUARDANDO', ocupacao: 98, ocupacao_operacional: { valor_pct: null, base: 'anterior_a_coleta', referencia_em: coleta } }),
      l({ id: 3, codigo: 'MEDIDA-40', ocupacao: 40 }),
      l({ id: 4, codigo: 'MEDIDA-80', ocupacao: 80 }),
    ]
    expect(ordenar(lista, 'ocupacao').map((x) => x.codigo)).toEqual(['MEDIDA-80', 'MEDIDA-40', 'SIM-COLETADA', 'REAL-AGUARDANDO'])
  })

  it('ordena códigos numericamente (REN-2 antes de REN-10) e não altera a lista original', () => {
    const lista = [l({ id: 1, codigo: 'REN-10' }), l({ id: 2, codigo: 'REN-2' })]
    expect(ordenar(lista, 'codigo').map((x) => x.codigo)).toEqual(['REN-2', 'REN-10'])
    expect(lista[0]!.codigo).toBe('REN-10')
  })
})

describe('estado × conectividade são dimensões independentes', () => {
  it('crítico + offline é o caso mais grave; crítico + online, não', () => {
    expect(emAlertaSemComunicacao(l({ estado: 'critico', conectividade: 'offline' }))).toBe(true)
    expect(emAlertaSemComunicacao(l({ estado: 'critico', conectividade: 'online' }))).toBe(false)
    expect(emAlertaSemComunicacao(l({ estado: 'normal', conectividade: 'offline' }))).toBe(false)
  })

  it('lixeira sem dispositivo tem conectividade "sem_dispositivo", não offline', () => {
    expect(conectividadeDe(l({ dispositivo: null, origem: 'sem_dispositivo' }))).toBe('sem_dispositivo')
  })
})

describe('filtrar e resumir', () => {
  it('busca sem acento e sem diferenciar maiúsculas, em código e descrição', () => {
    const lista = [l({ id: 1, codigo: 'REN-001', descricao: 'Refeitório' }), l({ id: 2, codigo: 'REN-002', descricao: 'Biblioteca' })]
    const base = { estado: null, conectividade: null, origem: null } as const
    expect(filtrar(lista, { ...base, busca: 'refeitorio' }).map((x) => x.id)).toEqual([1])
    expect(filtrar(lista, { ...base, busca: 'ren-002' }).map((x) => x.id)).toEqual([2])
  })

  it('resumo: contagens por dimensão (estado, conectividade e origem)', () => {
    const r = resumir([
      l({ id: 1, estado: 'critico', conectividade: 'offline', origem: 'simulado' }),
      l({ id: 2, estado: 'normal', conectividade: 'online' }),
    ])
    expect(r).toMatchObject({ total: 2, comDispositivo: 2, conectividade: { offline: 1, online: 1 }, estado: { critico: 1, normal: 1 }, origem: { simulado: 1, real: 1 } })
    expect(r).not.toHaveProperty('alertaSemComunicacao')
  })
})
