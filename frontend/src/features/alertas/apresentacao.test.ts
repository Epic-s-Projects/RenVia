import { describe, expect, it } from 'vitest'
import { ErroApi, ErroConexao } from '@/api/cliente'
import { alerta } from '@/test/fabricas'
import { intervaloDoFiltro, resumirAbertos, rotuloMotivo } from './apresentacao'
import { avisoDeFalhaAoReconhecer } from './mensagens'

const AGORA = Date.parse('2026-11-09T12:00:00.000Z')
const falha = (status: number, codigo: string) => new ErroApi(status, { codigo, mensagem: 'x', detalhes: {} }, null)

describe('intervaloDoFiltro (período dos alertas → `de`/`ate` do contrato)', () => {
  it('"todos" não envia período', () => {
    expect(intervaloDoFiltro('todos', null, null, AGORA)).toEqual({})
  })

  it('presets relativos mandam só `de`: alerta que abrir depois de a tela carregar continua entrando', () => {
    expect(intervaloDoFiltro('24h', null, null, AGORA)).toEqual({ de: '2026-11-08T12:00:00.000Z' })
    expect(intervaloDoFiltro('7d', null, null, AGORA)).toEqual({ de: '2026-11-02T12:00:00.000Z' })
  })

  it('personalizado: data final inclusiva para quem olha, exclusiva para a API (início do dia seguinte)', () => {
    const r = intervaloDoFiltro('personalizado', '2026-11-03', '2026-11-03', AGORA)
    expect(Date.parse(r.ate!) - Date.parse(r.de!)).toBe(86_400_000) // o dia inteiro
    expect(r.de).toBe(new Date(2026, 10, 3).toISOString())
  })

  it('personalizado com só uma ponta manda só essa ponta', () => {
    expect(intervaloDoFiltro('personalizado', '2026-11-03', null, AGORA)).toEqual({ de: new Date(2026, 10, 3).toISOString() })
  })

  it('data final anterior à inicial é marcada como inválida (a API responderia 422)', () => {
    expect(intervaloDoFiltro('personalizado', '2026-11-05', '2026-11-01', AGORA)).toEqual({ invalido: true })
  })

  it('texto que não é data é ignorado', () => {
    expect(intervaloDoFiltro('personalizado', 'abc', '', AGORA)).toEqual({})
  })
})

describe('resumirAbertos', () => {
  it('conta por severidade e quantos ainda não foram reconhecidos; o total vem da paginação', () => {
    const r = resumirAbertos(
      [
        alerta({ id: 1, severidade: 'critico' }),
        alerta({ id: 2, severidade: 'atencao', reconhecido_em: '2026-11-02T17:10:00.000Z' }),
        alerta({ id: 3, severidade: 'atencao' }),
      ],
      3,
    )
    expect(r).toEqual({ total: 3, critico: 1, atencao: 2, semReconhecer: 2 })
  })

  it('nenhum alerta aberto é um estado normal: tudo zero', () => {
    expect(resumirAbertos([], 0)).toEqual({ total: 0, critico: 0, atencao: 0, semReconhecer: 0 })
  })
})

describe('rotuloMotivo', () => {
  it('traduz os motivos conhecidos e não inventa os desconhecidos', () => {
    expect(rotuloMotivo('histerese')).toMatch(/limiar de fechamento/)
    expect(rotuloMotivo('coleta')).toMatch(/coleta/)
    expect(rotuloMotivo('manual')).toBe('Regularizado por manutenção, sem nova medição nem coleta')
    expect(rotuloMotivo('manual')).not.toMatch(/manualmente/i)
    expect(rotuloMotivo('outro_motivo')).toBe('Resolvido (outro_motivo)')
  })
})

describe('falhas ao reconhecer (decididas por status e código)', () => {
  it('409 alerta_resolvido é informativo, não erro: o alerta fechou nesse meio tempo', () => {
    expect(avisoDeFalhaAoReconhecer(falha(409, 'alerta_resolvido'))).toMatchObject({ tipo: 'info' })
  })

  it('404: alerta inexistente ou de outra organização', () => {
    expect(avisoDeFalhaAoReconhecer(falha(404, 'recurso_nao_encontrado'))).toMatchObject({ tipo: 'erro', texto: expect.stringMatching(/não encontrado/i) })
  })

  it('401 e 403 já têm aviso global: a tela não duplica', () => {
    expect(avisoDeFalhaAoReconhecer(falha(403, 'acesso_negado'))).toBeNull()
    expect(avisoDeFalhaAoReconhecer(falha(401, 'nao_autenticado'))).toBeNull()
  })

  it('sem conexão e erro desconhecido têm mensagem própria', () => {
    expect(avisoDeFalhaAoReconhecer(new ErroConexao(null))?.texto).toMatch(/conexão/i)
    expect(avisoDeFalhaAoReconhecer(new Error('x'))?.tipo).toBe('erro')
  })
})
