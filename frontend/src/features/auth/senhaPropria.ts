import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ehErroApi } from '@/api/cliente'
import { type ErroDescrito, descreverErro } from '@/api/erros'
import { CHAVE_SESSAO } from './sessao'

export interface CorpoSenhaPropria {
  /** Só na troca voluntária. No primeiro acesso a temporária JÁ foi conferida no login e não é pedida. */
  senha_atual?: string
  password: string
  password_confirmation: string
}

export type ModoSenhaPropria = 'primeiro_acesso' | 'voluntaria'

/**
 * O titular define a PRÓPRIA senha. Dois endpoints, de propósito separados:
 * - `primeiro_acesso` (Etapa 27): PUT /auth/primeiro-acesso, SÓ nova senha + confirmação. A temporária
 *   foi conferida pelo Laravel no login (é por isso que existe sessão); o usuário vem da sessão e o
 *   servidor só aceita a operação enquanto a conta está pendente (409 depois);
 * - `voluntaria`: PUT /auth/senha, que exige a senha atual (conta já configurada).
 *
 * NÃO usa `useMutation`: o cache de mutações do TanStack guardaria as variáveis (a senha temporária e
 * a nova). Aqui elas só passam pela chamada; o formulário as mantém em estado local e as descarta.
 *
 * Depois do 204, relê /auth/me: o servidor é a fonte de `precisa_trocar_senha`, e as guardas de rota
 * liberam a navegação quando ele diz `false`. A sessão atual continua válida (as OUTRAS são encerradas).
 */
export function useTrocaDaPropriaSenha(modo: ModoSenhaPropria = 'voluntaria') {
  const cliente = useQueryClient()
  const [pendente, setPendente] = useState(false)
  const [erro, setErro] = useState<ErroDescrito | null>(null)

  const trocar = useCallback(
    async (corpo: CorpoSenhaPropria): Promise<boolean> => {
      setPendente(true)
      setErro(null)
      try {
        if (modo === 'primeiro_acesso') {
          // Corpo montado campo a campo: nada além das duas senhas sai daqui.
          await api.put<undefined>('/api/v1/auth/primeiro-acesso', { password: corpo.password, password_confirmation: corpo.password_confirmation })
        } else {
          await api.put<undefined>('/api/v1/auth/senha', corpo)
        }
        await cliente.refetchQueries({ queryKey: CHAVE_SESSAO })
        return true
      } catch (e) {
        // Fora do useMutation, o 401 não passa pelo tratamento global: a sessão acabou, volta ao login.
        if (ehErroApi(e, 401)) cliente.setQueryData(CHAVE_SESSAO, null)
        // 409 primeiro_acesso_concluido: a conta já tem senha pessoal (outra aba concluiu). Relê a sessão:
        // o servidor é a fonte de `precisa_trocar_senha` e as guardas levam o usuário à tela do papel.
        if (ehErroApi(e, 409)) await cliente.refetchQueries({ queryKey: CHAVE_SESSAO })
        setErro(descreverErro(e))
        return false
      } finally {
        setPendente(false)
      }
    },
    [cliente, modo],
  )

  return { trocar, pendente, erro }
}

/**
 * Primeiro acesso (Etapa 27): nova senha e confirmação. A regra "diferente da temporária" é só do
 * servidor (a temporária não é digitada aqui): volta como 422 em `password`.
 */
export function validarPrimeiroAcesso(v: { nova: string; confirmacao: string }): Record<string, string> {
  const e: Record<string, string> = {}
  if (v.nova.length < 8) e.password = 'A nova senha precisa de pelo menos 8 caracteres.'
  if (v.confirmacao !== v.nova) e.password_confirmation = 'A confirmação não confere com a nova senha.'
  return e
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
