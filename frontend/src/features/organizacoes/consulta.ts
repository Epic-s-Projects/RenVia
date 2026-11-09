import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { useAcaoAdm } from '@/api/mutacoes'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { Organizacao } from '@/api/tipos'

export const CHAVE_ORGANIZACOES = ['organizacoes'] as const

/** Só o superadmin consulta (admin e operador: 403). Também alimenta o seletor de organização dos cadastros. */
export function useOrganizacoes(habilitada = true) {
  return useQuery({
    queryKey: CHAVE_ORGANIZACOES,
    queryFn: ({ signal }) => buscarTodasPaginas<Organizacao>('/api/v1/organizacoes', 'organizacoes', {}, signal),
    enabled: habilitada,
  })
}

export type CorpoOrganizacao = Partial<Pick<Organizacao, 'nome' | 'cnpj' | 'tipo' | 'email' | 'telefone' | 'cidade' | 'estado'>>

export function useCriarOrganizacao() {
  return useAcaoAdm((corpo: CorpoOrganizacao) => api.post<{ organizacao: Organizacao }>('/api/v1/organizacoes', corpo), [CHAVE_ORGANIZACOES])
}

export function useAtualizarOrganizacao(id: number) {
  return useAcaoAdm((corpo: CorpoOrganizacao) => api.patch<{ organizacao: Organizacao }>(`/api/v1/organizacoes/${id}`, corpo), [CHAVE_ORGANIZACOES])
}

/** Idempotentes (200 mesmo se já estava assim). Desativar derruba a sessão dos usuários da organização. */
export function useAlternarOrganizacao() {
  return useAcaoAdm(
    ({ id, ativo }: { id: number; ativo: boolean }) =>
      api.post<{ organizacao: Organizacao }>(`/api/v1/organizacoes/${id}/${ativo ? 'ativar' : 'desativar'}`),
    [CHAVE_ORGANIZACOES, ['usuarios']],
  )
}
