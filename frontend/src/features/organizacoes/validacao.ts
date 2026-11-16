import type { TipoOrganizacao } from '@/api/tipos'
import { telefoneCompleto } from '@/lib/telefone'
import { cnpjNoFormato } from './cnpj'

export interface Valores {
  nome: string
  cnpj: string
  tipo: TipoOrganizacao | ''
  email: string
  telefone: string
  cidade: string
  estado: string
}

/**
 * Validação de cortesia (o Laravel é a garantia): evita ida ao servidor por erro óbvio de digitação.
 *
 * `inicial` existe só na edição: um telefone que a pessoa NÃO mexeu não é revalidado como celular, porque
 * cadastros antigos podem ter telefone fixo (10 dígitos) e isso não pode impedir a edição de outro campo.
 * O corpo do PATCH também não o reenvia.
 */
export function validarOrganizacao(v: Valores, inicial?: Valores): Partial<Record<keyof Valores, string>> {
  const e: Partial<Record<keyof Valores, string>> = {}
  if (!v.nome.trim()) e.nome = 'Informe o nome.'
  // Só formato: os dígitos verificadores NÃO são conferidos (decisão acadêmica, ver cnpj.ts).
  if (!v.cnpj.trim()) e.cnpj = 'Informe o CNPJ.'
  else if (!cnpjNoFormato(v.cnpj)) e.cnpj = 'CNPJ incompleto: informe os 14 dígitos (00.000.000/0000-00).'
  if (!v.tipo) e.tipo = 'Escolha o tipo.'
  if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'Informe um e-mail válido.'
  if (!v.telefone.trim()) e.telefone = 'Informe o telefone.'
  else if (!telefoneCompleto(v.telefone) && v.telefone !== inicial?.telefone) e.telefone = 'Telefone incompleto: informe o DDD e os 9 dígitos, como (19) 98250-1287.'
  if (!v.cidade.trim()) e.cidade = 'Informe a cidade.'
  if (!v.estado) e.estado = 'Escolha a UF.'
  return e
}
