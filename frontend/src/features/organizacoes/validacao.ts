import type { TipoOrganizacao } from '@/api/tipos'
import { cnpjNoFormato, cnpjValido } from './cnpj'

export interface Valores {
  nome: string
  cnpj: string
  tipo: TipoOrganizacao | ''
  email: string
  telefone: string
  cidade: string
  estado: string
}

/** Validação de cortesia (o Laravel é a garantia): evita ida ao servidor por erro óbvio de digitação. */
export function validarOrganizacao(v: Valores): Partial<Record<keyof Valores, string>> {
  const e: Partial<Record<keyof Valores, string>> = {}
  if (!v.nome.trim()) e.nome = 'Informe o nome.'
  if (!cnpjNoFormato(v.cnpj)) e.cnpj = 'Informe os 14 dígitos do CNPJ.'
  else if (!cnpjValido(v.cnpj)) e.cnpj = 'CNPJ inválido: confira os dígitos.'
  if (!v.tipo) e.tipo = 'Escolha o tipo.'
  if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'Informe um e-mail válido.'
  if (!v.telefone.trim()) e.telefone = 'Informe o telefone.'
  if (!v.cidade.trim()) e.cidade = 'Informe a cidade.'
  if (!v.estado) e.estado = 'Escolha a UF.'
  return e
}
