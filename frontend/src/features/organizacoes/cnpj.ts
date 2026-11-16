/**
 * CNPJ: o banco guarda FORMATADO (00.000.000/0000-00), CLAUDE.md §6.4.
 *
 * DECISÃO DE ESCOPO: para fins acadêmicos e de demonstração, o RenVia valida o FORMATO e a unicidade do
 * CNPJ, mas NÃO exige dígitos verificadores matematicamente válidos (aceita, por exemplo,
 * 11.111.111/1111-11). Não é uma falha do validador, e um CNPJ aceito aqui não foi consultado na
 * Receita Federal.
 */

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

/** Os 14 dígitos, na máscara XX.XXX.XXX/XXXX-XX. É TODA a validação de CNPJ do frontend. */
export const cnpjNoFormato = (texto: string): boolean => /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(texto)
