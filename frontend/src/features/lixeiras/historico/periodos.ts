/**
 * Períodos do gráfico de ocupação. O contrato (contrato-consultas §5) aceita no máximo 31 dias
 * por consulta, com `de` inclusivo e `ate` exclusivo; fora disso a API responde 422 (nunca ajusta).
 */

export type PeriodoGrafico = '24h' | '7d' | '31d'

export const PERIODOS: readonly PeriodoGrafico[] = ['24h', '7d', '31d']

export const ROTULO_PERIODO: Record<PeriodoGrafico, string> = {
  '24h': '24 horas',
  '7d': '7 dias',
  '31d': '31 dias',
}

const HORA = 3_600_000

export const DURACAO_PERIODO_MS: Record<PeriodoGrafico, number> = {
  '24h': 24 * HORA,
  '7d': 7 * 24 * HORA,
  '31d': 31 * 24 * HORA,
}

/** Limite do contrato: `ate − de` ≤ 31 dias. */
export const LIMITE_PERIODO_MS = 31 * 24 * HORA

export interface Janela {
  de: string
  ate: string
}

/** Janela `[de, ate)` terminando em `agora`, no formato do contrato (UTC, `Z`, 3 casas de fração). */
export function janelaDoPeriodo(periodo: PeriodoGrafico, agora: number): Janela {
  return {
    de: new Date(agora - DURACAO_PERIODO_MS[periodo]).toISOString(),
    ate: new Date(agora).toISOString(),
  }
}

export function ehPeriodo(valor: string | null): valor is PeriodoGrafico {
  return valor !== null && (PERIODOS as readonly string[]).includes(valor)
}

/**
 * Marcas do eixo X: 24 h a cada 4 h; 7 dias a cada dia; 31 dias a cada 5 dias. Alinhadas ao relógio
 * LOCAL (a conversão de fuso é só de apresentação, CLAUDE.md §11.3) e sempre dentro de [de, ate].
 */
export function marcasDoEixo(de: number, ate: number, periodo: PeriodoGrafico): number[] {
  const marcas: number[] = []
  if (periodo === '24h') {
    const t = new Date(de)
    t.setMinutes(0, 0, 0)
    t.setHours(Math.floor(t.getHours() / 4) * 4)
    while (t.getTime() <= ate) {
      if (t.getTime() >= de) marcas.push(t.getTime())
      t.setHours(t.getHours() + 4)
    }
    return marcas
  }
  const passo = periodo === '7d' ? 1 : 5
  const d = new Date(de)
  d.setHours(0, 0, 0, 0)
  while (d.getTime() <= ate) {
    if (d.getTime() >= de) marcas.push(d.getTime())
    d.setDate(d.getDate() + passo)
  }
  return marcas
}
