/**
 * Telefone brasileiro de celular: (XX) XXXXX-XXXX, 11 dígitos.
 *
 * Só o frontend conhece este formato. O Laravel guarda `telefone` como texto livre de até 30 caracteres
 * (database/01_organizacoes.sql), então a API recebe o valor JÁ FORMATADO, exatamente como o resto do
 * sistema o guarda e exibe.
 */

export const DIGITOS_TELEFONE = 11

const soDigitos = (texto: string) => texto.replace(/\D/g, '')

/** Aplica a máscara a qualquer texto: ignora o que não é dígito e corta no 11º dígito. */
export function mascararTelefone(texto: string): string {
  const d = soDigitos(texto).slice(0, DIGITOS_TELEFONE)
  if (d.length === 0) return ''
  let r = `(${d.slice(0, 2)}`
  if (d.length > 2) r += `) ${d.slice(2, 7)}`
  if (d.length > 7) r += `-${d.slice(7)}`
  return r
}

/** Texto completo: celular com DDD e 9 dígitos, no formato (XX) XXXXX-XXXX. */
export const telefoneCompleto = (texto: string): boolean => /^\(\d{2}\) \d{5}-\d{4}$/.test(texto)

/** Posição, no texto já mascarado, logo depois do `quantos`-ésimo dígito (0 = início). */
function posicaoAposDigito(mascarado: string, quantos: number): number {
  if (quantos <= 0) return 0
  let vistos = 0
  for (let i = 0; i < mascarado.length; i++) {
    if (/\d/.test(mascarado[i]!)) vistos++
    if (vistos === quantos) return i + 1
  }
  return mascarado.length
}

export interface EdicaoDeTelefone {
  valor: string
  cursor: number
}

/**
 * Traduz o que o navegador acabou de fazer no campo (`bruto`, com o cursor em `cursor`) para o valor
 * mascarado e a nova posição do cursor, de modo que digitar, apagar, colar e editar no MEIO do valor
 * se comportem como em qualquer campo de texto.
 *
 * Caso especial: Backspace logo depois de um caractere da máscara ("(19) |") só apagaria o parêntese
 * ou o espaço, e a máscara os devolveria, travando a pessoa. Quando os dígitos não mudaram, o apagar
 * passa a atingir o dígito vizinho (antes do cursor no Backspace, depois dele no Delete).
 *
 * @param anterior valor mascarado antes da edição
 * @param tipo     `inputType` do evento nativo (`deleteContentBackward`, `deleteContentForward`, ...)
 */
export function editarTelefone(anterior: string, bruto: string, cursor: number, tipo = ''): EdicaoDeTelefone {
  let digitos = soDigitos(bruto)
  let antes = soDigitos(bruto.slice(0, Math.max(0, cursor))).length

  // Só as exclusões do teclado: colar os mesmos dígitos sem máscara sobre o valor selecionado também
  // "encurta" o texto, mas não é um apagar.
  const apagou = tipo === 'deleteContentBackward' || tipo === 'deleteContentForward'
  if (apagou && bruto.length < anterior.length && digitos === soDigitos(anterior)) {
    if (tipo === 'deleteContentForward') {
      digitos = digitos.slice(0, antes) + digitos.slice(antes + 1)
    } else if (antes > 0) {
      digitos = digitos.slice(0, antes - 1) + digitos.slice(antes)
      antes -= 1
    }
  }

  digitos = digitos.slice(0, DIGITOS_TELEFONE)
  const valor = mascararTelefone(digitos)
  return { valor, cursor: posicaoAposDigito(valor, Math.min(antes, digitos.length)) }
}
