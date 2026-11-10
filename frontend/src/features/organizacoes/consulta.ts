import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { useEmissaoDeSegredo } from '@/api/emissaoDeSegredo'
import { useAcaoAdm } from '@/api/mutacoes'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { Organizacao, RespostaOrganizacaoComSenha } from '@/api/tipos'

export const CHAVE_ORGANIZACOES = ['organizacoes'] as const

/**
 * Só o superadmin consulta (admin e operador: 403). Etapa 24: a resposta é institucional (cadastro +
 * administrador inicial: nome, e-mail e situação). Nenhum dado operacional.
 */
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
    [CHAVE_ORGANIZACOES],
  )
}

// ── Administrador inicial (Etapa 24) ─────────────────────────────────────────

export interface CorpoAdministradorInicial {
  name: string
  email: string
}

/** Designa o primeiro admin (só se a organização nunca recebeu um). A resposta traz a senha temporária, UMA vez. */
export const designarAdministradorInicial = async ({ id, corpo }: { id: number; corpo: CorpoAdministradorInicial }): Promise<RespostaOrganizacaoComSenha> =>
  (await api.postCompleto<RespostaOrganizacaoComSenha>(`/api/v1/organizacoes/${id}/administrador-inicial`, corpo)).dados

/** Caso A da recuperação: nova senha temporária, só antes do primeiro acesso do inicial. */
export const reemitirSenhaInicial = async (id: number): Promise<RespostaOrganizacaoComSenha> =>
  (await api.postCompleto<RespostaOrganizacaoComSenha>(`/api/v1/organizacoes/${id}/administrador-inicial/senha`)).dados

/**
 * Designar e reemitir devolvem a senha temporária EM CLARO: NÃO passam por `useMutation` (o cache de
 * mutações a reteria). Mesma regra do token de dispositivo (useEmissaoDeSegredo).
 */
export function useEmissaoDeSenhaInicial<V>(executar: (variaveis: V) => Promise<RespostaOrganizacaoComSenha>) {
  return useEmissaoDeSegredo(executar, [CHAVE_ORGANIZACOES])
}

/** Corrige o e-mail do inicial antes do primeiro acesso (sem segredo na resposta: mutação comum). */
export function useCorrigirEmailInicial(id: number) {
  return useAcaoAdm(
    (email: string) => api.patch<{ organizacao: Organizacao }>(`/api/v1/organizacoes/${id}/administrador-inicial`, { email }),
    [CHAVE_ORGANIZACOES],
  )
}
