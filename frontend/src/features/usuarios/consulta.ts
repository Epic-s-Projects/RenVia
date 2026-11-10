import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { useEmissaoDeSegredo } from '@/api/emissaoDeSegredo'
import { useAcaoAdm } from '@/api/mutacoes'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { RespostaUsuarioComSenha, UsuarioAdm } from '@/api/tipos'

export const CHAVE_USUARIOS = ['usuarios'] as const

/** Usuários da organização do admin (sem superadmins). Operador e superadmin: 403 (Etapa 24). */
export function useUsuariosAdm(habilitada = true) {
  return useQuery({
    queryKey: CHAVE_USUARIOS,
    queryFn: ({ signal }) => buscarTodasPaginas<UsuarioAdm>('/api/v1/usuarios', 'usuarios', {}, signal),
    enabled: habilitada,
  })
}

/**
 * Etapa 24: quem cadastra NÃO escolhe a senha (o servidor gera a temporária e recusa `password`), e a
 * organização é sempre a do admin logado (`organizacao_id` = 422).
 */
export interface CorpoNovoUsuario {
  name: string
  email: string
  papel: 'admin' | 'operador'
}

export type CorpoEdicaoUsuario = Partial<{ name: string; email: string; papel: 'admin' | 'operador' }>

/** Cria a conta; a resposta traz a senha temporária, UMA vez. */
export const criarUsuario = async (corpo: CorpoNovoUsuario): Promise<RespostaUsuarioComSenha> =>
  (await api.postCompleto<RespostaUsuarioComSenha>('/api/v1/usuarios', corpo)).dados

/** Redefinição administrativa: corpo VAZIO; o servidor gera a nova senha temporária e encerra as sessões da pessoa. */
export const redefinirSenha = async (id: number): Promise<RespostaUsuarioComSenha> =>
  (await api.put<RespostaUsuarioComSenha>(`/api/v1/usuarios/${id}/senha`, undefined))

/**
 * Criar e redefinir devolvem a senha temporária EM CLARO: NÃO passam por `useMutation` (o cache de
 * mutações a reteria). Mesma regra do token de dispositivo (useEmissaoDeSegredo).
 */
export function useEmissaoDeSenha<V>(executar: (variaveis: V) => Promise<RespostaUsuarioComSenha>) {
  return useEmissaoDeSegredo(executar, [CHAVE_USUARIOS])
}

export function useAtualizarUsuario(id: number) {
  return useAcaoAdm((corpo: CorpoEdicaoUsuario) => api.patch<{ usuario: UsuarioAdm }>(`/api/v1/usuarios/${id}`, corpo), [CHAVE_USUARIOS])
}

export function useAlternarUsuario() {
  return useAcaoAdm(
    ({ id, ativo }: { id: number; ativo: boolean }) => api.post<{ usuario: UsuarioAdm }>(`/api/v1/usuarios/${id}/${ativo ? 'ativar' : 'desativar'}`),
    [CHAVE_USUARIOS],
  )
}
