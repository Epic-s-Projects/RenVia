import { useEffect, useRef, useState } from 'react'

const movimentoReduzido = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Número que transita do valor anterior para o novo quando chega uma leitura nova
 * (na primeira exibição, aparece direto). Com movimento reduzido, troca na hora.
 */
export function useNumeroAnimado(alvo: number, duracaoMs = 600): number {
  const [valor, setValor] = useState(alvo)
  const anterior = useRef(alvo)

  useEffect(() => {
    const inicio = anterior.current
    anterior.current = alvo
    if (inicio === alvo || movimentoReduzido()) return
    const t0 = performance.now()
    let quadro = 0
    const passo = (t: number) => {
      const p = Math.min(1, (t - t0) / duracaoMs)
      const suave = 1 - (1 - p) ** 3
      setValor(Math.round(inicio + (alvo - inicio) * suave))
      if (p < 1) quadro = requestAnimationFrame(passo)
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [alvo, duracaoMs])

  // Sem animação (movimento reduzido), o valor exibido é sempre o alvo.
  return movimentoReduzido() ? alvo : valor
}

/** `true` quando o sistema pede menos movimento. Usado onde a animação vem de uma biblioteca (gráficos). */
export function usaMovimentoReduzido(): boolean {
  return typeof window !== 'undefined' && movimentoReduzido()
}
