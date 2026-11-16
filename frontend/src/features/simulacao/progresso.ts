import type { ProgressoNivel } from '@/api/tipos'

/**
 * Textos do progresso do debounce (Etapa 17: N leituras seguidas para ABRIR e para FECHAR um alerta).
 * O servidor calcula os contadores (AlertaService::progresso); aqui só se traduz em frase. Nada de regra:
 * os limiares e os números vêm no próprio objeto.
 */

const leituras = (n: number) => `${n} ${n === 1 ? 'leitura seguida' : 'leituras seguidas'}`

/** "Faltam 2 leituras seguidas a partir de 90 % para abrir" / "Alerta aberto. Faltam 3 leituras seguidas abaixo de 85 % para fechar". */
export function descreverProgresso(nivel: ProgressoNivel, n: number): string {
  if (nivel.aberto) {
    const faltam = nivel.faltam_para_fechar ?? n
    if (faltam <= 0) return `Alerta aberto. As ${n} últimas leituras já estão abaixo de ${nivel.limiar_fecha} %.`
    return `Alerta aberto. ${faltam === 1 ? 'Falta' : 'Faltam'} ${leituras(faltam)} abaixo de ${nivel.limiar_fecha} % para fechar.`
  }

  const faltam = nivel.faltam_para_abrir ?? n
  if (faltam <= 0) return `A condição de abertura (${n} seguidas a partir de ${nivel.limiar_abre} %) já foi atendida.`
  if (faltam === n) return `Nenhuma leitura seguida a partir de ${nivel.limiar_abre} %. São necessárias ${n} para abrir.`
  return `${faltam === 1 ? 'Falta' : 'Faltam'} ${leituras(faltam)} a partir de ${nivel.limiar_abre} % para abrir (${nivel.seguidas_acima} de ${n}).`
}

/** Quantas das N etapas já estão cumpridas (o que preenche os pontos). */
export function etapasCumpridas(nivel: ProgressoNivel): number {
  return nivel.aberto ? nivel.seguidas_abaixo : nivel.seguidas_acima
}

/** "2 de 3 leituras seguidas ...": o texto de leitor de tela dos pontos. */
export function resumoDosPontos(nivel: ProgressoNivel, n: number): string {
  const alvo = nivel.aberto ? `abaixo de ${nivel.limiar_fecha} % (fechar)` : `a partir de ${nivel.limiar_abre} % (abrir)`
  return `${etapasCumpridas(nivel)} de ${n} leituras seguidas ${alvo}`
}
