import type { TipoOrganizacao } from '@/api/tipos'

export const TIPOS_ORGANIZACAO: readonly TipoOrganizacao[] = ['universidade', 'empresa', 'escola', 'orgao_publico', 'outro']

export const ROTULO_TIPO_ORGANIZACAO: Record<TipoOrganizacao, string> = {
  universidade: 'Universidade',
  empresa: 'Empresa',
  escola: 'Escola',
  orgao_publico: 'Órgão público',
  outro: 'Outro',
}

/** Siglas das UFs: a API exige a sigla em maiúsculas (`^[A-Z]{2}$`). */
export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const
