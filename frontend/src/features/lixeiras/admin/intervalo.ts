/**
 * Intervalo de envio: a tela fala em MINUTOS, a API em SEGUNDOS (`intervalo_envio_s`, inteiro ≥ 1).
 *
 * O estado do formulário guarda sempre os SEGUNDOS (a fonte da verdade, o que o contrato recebe). Estas
 * funções só traduzem para o que a pessoa digita e voltam. Um intervalo que não é múltiplo exato de um
 * minuto (por exemplo, 90 s) é aceito como minuto decimal (1,5), e um valor que não resulta em segundos
 * inteiros (0,01 min = 0,6 s) é recusado em vez de arredondado em silêncio.
 *
 * `intervalo_envio_s` é a frequência de comunicação esperada que a API devolve ao dispositivo
 * (contrato de telemetria §5.8) e a base da conectividade online/offline (CLAUDE.md §10.2).
 */

export const INTERVALO_PADRAO_S = 900
const MAXIMO_S = 2147483647

/** Segundos (texto) → minutos para exibir: "900" → "15", "90" → "1,5", "100" → "1,67". */
export function segundosParaMinutos(segundos: string): string {
  const s = Number(segundos)
  if (!Number.isFinite(s) || s <= 0) return ''
  const minutos = s / 60
  const texto = Number.isInteger(minutos) ? String(minutos) : String(Math.round(minutos * 100) / 100)
  return texto.replace('.', ',')
}

/** Minutos digitados → segundos (texto), ou null se não resultar em um inteiro de 1 em diante. */
export function minutosParaSegundos(minutos: string): string | null {
  const t = minutos.trim()
  if (!/^\d+([.,]\d{1,4})?$/.test(t)) return null
  const segundos = Number(t.replace(',', '.')) * 60
  const arredondado = Math.round(segundos)
  if (Math.abs(segundos - arredondado) > 1e-6) return null
  if (arredondado < 1 || arredondado > MAXIMO_S) return null
  return String(arredondado)
}

/** "= 900 segundos" (singular em 1). */
export const descreverSegundos = (segundos: string): string => `${segundos} ${segundos === '1' ? 'segundo' : 'segundos'}`

/** "15 minutos" / "1 minuto" / "90 segundos" para resumos. */
export function descreverIntervalo(segundos: string): string {
  const s = Number(segundos)
  if (!Number.isFinite(s) || s < 1) return '—'
  if (s % 60 === 0) {
    const m = s / 60
    return `${m} ${m === 1 ? 'minuto' : 'minutos'}`
  }
  return descreverSegundos(segundos)
}
