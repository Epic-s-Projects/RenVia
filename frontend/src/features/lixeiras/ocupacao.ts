import type { LixeiraDetalhe, LixeiraResumo, OcupacaoOperacional } from '@/api/tipos'

/**
 * Como a ocupação de uma lixeira é APRESENTADA (Etapa 35; substitui o `coletaPosterior.ts` da Etapa 33).
 *
 * QUEM DECIDE É O LARAVEL. `ocupacao_operacional` chega calculada (contrato-consultas §3): aqui não há
 * nenhuma comparação entre a data da medição e a da coleta, e nenhuma leitura de tipo de dispositivo. Este
 * módulo só traduz o que veio em "o que mostrar", para a listagem, o detalhe, o mapa e o esquema 2D nunca
 * divergirem entre si.
 *
 * Três coisas diferentes, sempre separadas na tela:
 *  1. a ÚLTIMA MEDIÇÃO do sensor (`ultima_leitura`): dado histórico, nunca alterado;
 *  2. a OCUPAÇÃO OPERACIONAL: o valor válido agora (medida, ou derivada de uma coleta simulada, ou ainda não
 *     confirmada);
 *  3. o ESTADO (Normal/Atenção/Crítico): derivado dos alertas abertos, independente das duas anteriores.
 */

/** A medição do sensor que a coleta deixou para trás. A distância só existe no detalhe. */
export interface UltimaMedicao {
  ocupacao: number
  medidoEm: string
  distanciaMm: number | null
}

export type VisaoOcupacao =
  | { tipo: 'medida'; valor: number; medidoEm: string }
  /** Coleta SIMULADA posterior à medição: 0 % operacional DERIVADO da coleta (nunca uma medição do HC-SR04). */
  | { tipo: 'esvaziada'; valor: 0; coletaEm: string; ultimaMedicao: UltimaMedicao | null }
  /** Coleta REAL posterior à medição: a ocupação atual é desconhecida até o ESP32 medir de novo. */
  | { tipo: 'aguardando'; coletaEm: string; ultimaMedicao: UltimaMedicao | null }
  | { tipo: 'sem_leitura' }

type LeituraQualquer = LixeiraResumo['ultima_leitura'] | LixeiraDetalhe['ultima_leitura']

/** Entrada mínima: o que a listagem e o detalhe têm em comum. */
export interface ComOcupacao {
  ultima_leitura: LeituraQualquer
  /** Opcional só para fixtures parciais: o servidor sempre manda. Sem ele, vale a última medição. */
  ocupacao_operacional?: OcupacaoOperacional
}

/** A última medição, qualquer que seja o formato da leitura (resumo da listagem ou completa do detalhe). */
export function ultimaMedicaoDe(leitura: LeituraQualquer): UltimaMedicao | null {
  if (leitura === null) return null
  if ('derivado' in leitura) return { ocupacao: leitura.derivado.ocupacao_pct, medidoEm: leitura.medido_em, distanciaMm: leitura.bruto.distancia_mm }
  return { ocupacao: leitura.ocupacao_pct, medidoEm: leitura.medido_em, distanciaMm: null }
}

export function visaoOcupacao(l: ComOcupacao): VisaoOcupacao {
  const medicao = ultimaMedicaoDe(l.ultima_leitura)
  const op = l.ocupacao_operacional

  if (op === undefined) {
    return medicao === null ? { tipo: 'sem_leitura' } : { tipo: 'medida', valor: medicao.ocupacao, medidoEm: medicao.medidoEm }
  }

  switch (op.base) {
    case 'medicao':
      // O valor operacional É a medição; sem valor (resposta incoerente) cai em "sem leitura", nunca em 0 %.
      return op.valor_pct === null ? { tipo: 'sem_leitura' } : { tipo: 'medida', valor: op.valor_pct, medidoEm: op.referencia_em ?? medicao?.medidoEm ?? '' }
    case 'coleta_simulada':
      return { tipo: 'esvaziada', valor: 0, coletaEm: op.referencia_em ?? '', ultimaMedicao: medicao }
    case 'anterior_a_coleta':
      return { tipo: 'aguardando', coletaEm: op.referencia_em ?? '', ultimaMedicao: medicao }
    default:
      return { tipo: 'sem_leitura' }
  }
}

/** O número operacional, ou `null` quando não há valor válido (aguardando confirmação, sem leitura). */
export function valorOperacional(v: VisaoOcupacao): number | null {
  return v.tipo === 'medida' || v.tipo === 'esvaziada' ? v.valor : null
}

export const TEXTO_ESVAZIADA = 'Esvaziada por coleta simulada'
export const TEXTO_AGUARDANDO = 'Ocupação aguardando confirmação'

/** "Última medição antes da coleta: 98%": a informação histórica, discreta, ao lado do valor operacional. */
export function textoUltimaMedicao(m: UltimaMedicao | null): string | null {
  return m === null ? null : `Última medição antes da coleta: ${m.ocupacao}%`
}

/** O texto único de leitor de tela do valor operacional (cartões, mapa). */
export function descricaoDaOcupacao(v: VisaoOcupacao): string {
  switch (v.tipo) {
    case 'medida':
      return `${v.valor} %`
    case 'esvaziada':
      return `0 % (${TEXTO_ESVAZIADA.toLowerCase()})`
    case 'aguardando':
      return TEXTO_AGUARDANDO.toLowerCase()
    case 'sem_leitura':
      return 'sem leitura'
  }
}
