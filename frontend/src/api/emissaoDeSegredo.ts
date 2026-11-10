import { useCallback, useState } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import { type ErroDescrito, descreverErro } from './erros'

/**
 * Ação cuja resposta traz um SEGREDO em claro, uma única vez (Etapas 23 e 24): o token do dispositivo
 * (criar, rotacionar) e a senha temporária de usuário (criar, redefinir, designar ou reemitir o
 * administrador inicial).
 *
 * NÃO usa `useMutation`: o resultado (e as variáveis) de uma mutação ficam no cache de mutações do
 * TanStack, global ao app, e sobrevivem ao componente. Aqui o segredo existe só no retorno de
 * `emitir`; quem chama o guarda num `useState` local do modal e o descarta ao concluir. Nunca vai a
 * cache, `localStorage`, `sessionStorage`, URL nem log.
 *
 * Depois do sucesso, invalida as listas afetadas (o servidor é a fonte; o cache não é editado à mão).
 */
export function useEmissaoDeSegredo<V, R>(executar: (variaveis: V) => Promise<R>, invalidar: readonly QueryKey[]) {
  const cliente = useQueryClient()
  const [pendente, setPendente] = useState(false)
  const [erro, setErro] = useState<ErroDescrito | null>(null)

  const emitir = useCallback(
    async (variaveis: V): Promise<R | null> => {
      setPendente(true)
      setErro(null)
      try {
        const resposta = await executar(variaveis)
        await Promise.all(invalidar.map((chave) => cliente.invalidateQueries({ queryKey: chave })))
        return resposta
      } catch (e) {
        setErro(descreverErro(e))
        return null
      } finally {
        setPendente(false)
      }
    },
    [executar, cliente, invalidar],
  )

  return { emitir, pendente, erro, limparErro: () => setErro(null) }
}
