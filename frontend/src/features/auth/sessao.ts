import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ehErroApi, renovarCsrf } from '@/api/cliente'
import type { Papel, RespostaUsuario, Usuario } from '@/api/tipos'

/**
 * Sessão do usuário (Sanctum SPA, contrato-usuarios.md).
 *
 * A fonte da verdade é o servidor: ao abrir (ou recarregar) a aplicação, GET /auth/me diz se
 * ainda há sessão (200) ou não (401 → `null`). Nada é guardado no navegador além do cookie
 * HttpOnly, que o JavaScript não lê.
 */

export const CHAVE_SESSAO = ['sessao'] as const

/**
 * Marca "esta sessão acabou porque a PESSOA saiu" (logout explícito). Fica no cache de consultas, não
 * em localStorage: a `RotaProtegida` a lê para NÃO guardar a página da conta que saiu como destino do
 * próximo login. O login a apaga (a chave não é `sessao`, então o `removeQueries` do login a leva).
 */
export const CHAVE_SAIDA_EXPLICITA = ['saida-explicita'] as const

async function buscarSessao(): Promise<Usuario | null> {
  try {
    const { usuario } = await api.get<RespostaUsuario>('/api/v1/auth/me')
    return usuario
  } catch (erro) {
    if (ehErroApi(erro, 401)) return null
    throw erro
  }
}

export function useSessao() {
  return useQuery({
    queryKey: CHAVE_SESSAO,
    queryFn: buscarSessao,
    // Revalida ao voltar para a aba: um usuário desativado perde o acesso sem precisar recarregar.
    staleTime: 60_000,
  })
}

/** Usuário da sessão. Só use dentro da RotaProtegida, onde ele é garantido. */
export function useUsuario(): Usuario {
  const { data } = useSessao()
  if (!data) throw new Error('useUsuario() chamado fora de uma rota protegida.')
  return data
}

export interface Credenciais {
  email: string
  password: string
}

export function useEntrar() {
  const cliente = useQueryClient()
  return useMutation({
    mutationFn: async (credenciais: Credenciais) => {
      // Sempre um cookie CSRF novo antes do login (o logout troca o token).
      await renovarCsrf()
      const { usuario } = await api.post<RespostaUsuario>('/api/v1/auth/login', credenciais)
      return usuario
    },
    onSuccess: (usuario) => {
      // Nada de uma sessão anterior (outro usuário, outra organização) sobrevive ao login.
      cliente.removeQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_SESSAO[0] })
      cliente.setQueryData(CHAVE_SESSAO, usuario)
    },
  })
}

export function useSair() {
  const cliente = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      try {
        await api.post<void>('/api/v1/auth/logout')
      } catch (erro) {
        // Sessão que já tinha acabado: o resultado desejado (sem sessão) já está garantido.
        if (!ehErroApi(erro, 401)) throw erro
      }
    },
    onSuccess: () => {
      // Remove os dados da organização do cache antes de mostrar o login.
      cliente.removeQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_SESSAO[0] })
      // A marca vem ANTES de zerar a sessão: é a mudança da sessão que faz a RotaProtegida decidir o
      // destino do login, e nessa hora ela já precisa saber que foi uma saída explícita.
      cliente.setQueryData(CHAVE_SAIDA_EXPLICITA, true)
      cliente.setQueryData(CHAVE_SESSAO, null)
    },
  })
}

export const ROTULO_PAPEL: Record<Papel, string> = {
  superadmin: 'Superadmin',
  admin: 'Administrador',
  operador: 'Operador',
}
