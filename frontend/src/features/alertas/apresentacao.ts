import type { Alerta, SeveridadeAlerta, SituacaoAlerta, TipoAlerta } from '@/api/tipos'

export const ROTULO_TIPO: Record<TipoAlerta, string> = {
  nivel_atencao: 'Nível de atenção',
  nivel_critico: 'Nível crítico',
  temperatura_anomala: 'Temperatura anômala',
  dispositivo_silencioso: 'Dispositivo silencioso',
}

export const ROTULO_SITUACAO: Record<SituacaoAlerta, string> = { aberto: 'Aberto', resolvido: 'Resolvido' }

/** Como o episódio terminou (`motivo_resolucao`). Desconhecido volta como veio: nada é inventado. */
export const ROTULO_MANUTENCAO = 'Regularizado por manutenção, sem nova medição nem coleta'

export function rotuloMotivo(motivo: string | null): string {
  switch (motivo) {
    case 'histerese':
      return 'Ocupação caiu abaixo do limiar de fechamento'
    case 'coleta':
      return 'Resolvido por coleta registrada'
    case 'manual':
      // Hoje o único uso de 'manual' é a reconciliação administrativa da Etapa 34.1 (nenhuma rota resolve alerta
      // à mão). O rótulo diz o que ele significa de fato: nem medição nova, nem coleta.
      return ROTULO_MANUTENCAO
    case null:
      return 'Resolvido'
    default:
      return `Resolvido (${motivo})`
  }
}

export interface ResumoAbertos {
  total: number
  atencao: number
  critico: number
  /** Abertos ainda não reconhecidos por ninguém. */
  semReconhecer: number
}

export function resumirAbertos(alertas: readonly Alerta[], total: number): ResumoAbertos {
  const conta = (s: SeveridadeAlerta) => alertas.filter((a) => a.severidade === s).length
  return {
    total,
    atencao: conta('atencao'),
    critico: conta('critico'),
    semReconhecer: alertas.filter((a) => a.reconhecido_em === null).length,
  }
}

// ── Período do filtro ───────────────────────────────────────────────────────

export type PeriodoAlertas = 'todos' | '24h' | '7d' | '30d' | 'personalizado'

export interface IntervaloAlertas {
  de?: string
  ate?: string
  /** Datas incoerentes (final antes da inicial): não consultar. */
  invalido?: boolean
}

export const ROTULO_PERIODO_ALERTAS: Record<PeriodoAlertas, string> = {
  todos: 'Qualquer período',
  '24h': 'Últimas 24 horas',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  personalizado: 'Personalizado',
}

const DIA = 86_400_000
const DURACAO: Partial<Record<PeriodoAlertas, number>> = { '24h': DIA, '7d': 7 * DIA, '30d': 30 * DIA }

/** "2026-11-03" (campo date) → meia-noite LOCAL desse dia, em ms. */
function inicioDoDia(data: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data)
  if (!m) return null
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
  return Number.isNaN(t) ? null : t
}

/**
 * Converte o filtro de período em `de`/`ate` do contrato (instantes UTC com `Z`, 3 casas; filtram
 * `aberto_em`, `[de, ate)`). No personalizado, a data FINAL é inclusiva para quem olha: vira o início
 * do dia seguinte, porque `ate` é exclusivo.
 */
export function intervaloDoFiltro(
  periodo: PeriodoAlertas,
  dataDe: string | null,
  dataAte: string | null,
  agora: number,
): IntervaloAlertas {
  if (periodo === 'todos') return {}
  const duracao = DURACAO[periodo]
  // Só `de`: sem `ate` fixo, um alerta que abre depois de a tela carregar continua entrando na lista.
  if (duracao) return { de: new Date(agora - duracao).toISOString() }

  const inicio = dataDe ? inicioDoDia(dataDe) : null
  const fim = dataAte ? inicioDoDia(dataAte) : null
  const resultado: IntervaloAlertas = {}
  if (inicio !== null) resultado.de = new Date(inicio).toISOString()
  if (fim !== null) {
    const seguinte = new Date(fim)
    seguinte.setDate(seguinte.getDate() + 1)
    resultado.ate = seguinte.toISOString()
  }
  if (inicio !== null && fim !== null && inicio >= fim + DIA - 1) {
    // Data final anterior à inicial: a API daria 422 (`de` deve ser anterior a `ate`).
    return { invalido: true }
  }
  return resultado
}
