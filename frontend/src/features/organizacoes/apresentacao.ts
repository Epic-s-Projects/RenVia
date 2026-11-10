import type { SituacaoAdministrativa, TipoOrganizacao } from '@/api/tipos'

/** Situação administrativa (Etapa 24): rótulo curto e explicação do que o superadmin ainda pode fazer. */
export const SITUACAO_ADMINISTRATIVA: Record<SituacaoAdministrativa, { rotulo: string; explicacao: string }> = {
  sem_administrador: {
    rotulo: 'Sem administrador',
    explicacao: 'Designe o administrador inicial. Ele recebe uma senha temporária e assume a gestão da organização.',
  },
  aguardando_primeiro_acesso: {
    rotulo: 'Aguardando primeiro acesso',
    explicacao: 'O administrador inicial ainda não criou a senha pessoal. Até lá, dá para reemitir a senha temporária ou corrigir o e-mail.',
  },
  ativa: {
    rotulo: 'Administração ativa',
    explicacao: 'O administrador já ativou a conta. A equipe e os dados passaram a ser geridos pela própria organização.',
  },
}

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
