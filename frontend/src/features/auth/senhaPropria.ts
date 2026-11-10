import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ehErroApi } from '@/api/cliente'
import { type ErroDescrito, descreverErro } from '@/api/erros'
import { CHAVE_SESSAO } from './sessao'

export interface CorpoSenhaPropria {
  senha_atual: string
  password: string
  password_confirmation: string
}

/**
 * PUT /auth/senha: o titular define a PRÓPRIA senha (Etapa 24). Serve ao primeiro acesso (a "senha
 * atual" é a temporária recebida) e à troca voluntária.
 *
 * NÃO usa `useMutation`: o cache de mutações do TanStack guardaria as variáveis (a senha temporária e
 * a nova). Aqui elas só passam pela chamada; o formulário as mantém em estado local e as descarta.
 *
 * Depois do 204, relê /auth/me: o servidor é a fonte de `precisa_trocar_senha`, e as guardas de rota
 * liberam a navegação quando ele diz `false`. A sessão atual continua válida (as OUTRAS são encerradas).
 */
export function useTrocaDaPropriaSenha() {
  const cliente = useQueryClient()
  const [pendente, setPendente] = useState(false)
  const [erro, setErro] = useState<ErroDescrito | null>(null)

  const trocar = useCallback(
    async (corpo: CorpoSenhaPropria): Promise<boolean> => {
      setPendente(true)
      setErro(null)
      try {
        await api.put<undefined>('/api/v1/auth/senha', corpo)
        await cliente.refetchQueries({ queryKey: CHAVE_SESSAO })
        return true
      } catch (e) {
        // Fora do useMutation, o 401 não passa pelo tratamento global: a sessão acabou, volta ao login.
        if (ehErroApi(e, 401)) cliente.setQueryData(CHAVE_SESSAO, null)
        setErro(descreverErro(e))
        return false
      } finally {
        setPendente(false)
      }
    },
    [cliente],
  )

  return { trocar, pendente, erro }
}

/** Validação de cortesia (o Laravel é a garantia: 422). */
export function validarSenhaPropria(v: { atual: string; nova: string; confirmacao: string }): Record<string, string> {
  const e: Record<string, string> = {}
  if (!v.atual) e.senha_atual = 'Informe a senha atual.'
  if (v.nova.length < 8) e.password = 'A nova senha precisa de pelo menos 8 caracteres.'
  else if (v.nova === v.atual) e.password = 'A nova senha precisa ser diferente da atual.'
  if (v.confirmacao !== v.nova) e.password_confirmation = 'A confirmação não confere com a nova senha.'
  return e
}
