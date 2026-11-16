/** Converte o texto do campo em ocupação válida (inteiro de 0 a 100), ou `null`. */
export function ocupacaoDe(texto: string): number | null {
  const t = texto.trim()
  if (!/^\d{1,3}$/.test(t)) return null
  const n = Number(t)
  return n >= 0 && n <= 100 ? n : null
}
