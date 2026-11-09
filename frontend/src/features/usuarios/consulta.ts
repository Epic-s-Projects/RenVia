import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { useAcaoAdm } from '@/api/mutacoes'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { UsuarioAdm } from '@/api/tipos'

export const CHAVE_USUARIOS = ['usuarios'] as const

/** Todos os usuários visíveis (o admin só vê a própria organização, sem superadmins). Operador: 403. */
export function useUsuariosAdm(habilitada = true) {
  return useQuery({
    queryKey: CHAVE_USUARIOS,
    queryFn: ({ signal }) => buscarTodasPaginas<UsuarioAdm>('/api/v1/usuarios', 'usuarios', {}, signal),
    enabled: habilitada,
  })
}

/** `papel` e `organizacao_id` são proibidos no PATCH e `organizacao_id` não existe para admin: o corpo só leva o permitido. */
export interface CorpoNovoUsuario {
  name: string
  email: string
  password: string
  password_confirmation: string
  papel: 'admin' | 'operador'
  /** Só o superadmin envia (obrigatório para ele); admin e operador: 422. */
  organizacao_id?: number
}

export type CorpoEdicaoUsuario = Partial<{ name: string; email: string; papel: 'admin' | 'operador' }>

export function useCriarUsuario() {
  return useAcaoAdm((corpo: CorpoNovoUsuario) => api.post<{ usuario: UsuarioAdm }>('/api/v1/usuarios', corpo), [CHAVE_USUARIOS])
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

/** Redefinição administrativa (204). Encerra as outras sessões do usuário. */
export function useRedefinirSenha(id: number) {
  return useAcaoAdm(
    (senha: { password: string; password_confirmation: string }) => api.put<undefined>(`/api/v1/usuarios/${id}/senha`, senha),
    [],
  )
}
