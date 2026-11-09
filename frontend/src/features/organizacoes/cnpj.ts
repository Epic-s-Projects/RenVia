/** CNPJ: o banco guarda FORMATADO (00.000.000/0000-00), CLAUDE.md §6.4. */

/** Aplica a máscara enquanto a pessoa digita; ignora tudo que não é dígito e corta em 14. */
export function mascararCnpj(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 14)
  let r = d.slice(0, 2)
  if (d.length > 2) r += `.${d.slice(2, 5)}`
  if (d.length > 5) r += `.${d.slice(5, 8)}`
  if (d.length > 8) r += `/${d.slice(8, 12)}`
  if (d.length > 12) r += `-${d.slice(12, 14)}`
  return r
}

export const cnpjNoFormato = (texto: string): boolean => /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(texto)

/**
 * Dígitos verificadores. O Laravel é quem decide (422); isto só evita ida e volta ao servidor
 * para um erro de digitação.
 */
export function cnpjValido(texto: string): boolean {
  if (!cnpjNoFormato(texto)) return false
  const d = texto.replace(/\D/g, '').split('').map(Number)
  if (d.every((n) => n === d[0])) return false
  const digito = (base: number[]) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const soma = base.reduce((acc, n, i) => acc + n * pesos[i]!, 0)
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }
  const d1 = digito(d.slice(0, 12))
  return d1 === d[12] && digito([...d.slice(0, 12), d1]) === d[13]
}
