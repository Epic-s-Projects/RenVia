import { useMemo } from 'react'
import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query'
import { type ErroDescrito, descreverErro } from './erros'

/**
 * Mutação administrativa: executa, invalida as consultas afetadas e devolve o erro já traduzido
 * (api/erros.ts). Não repete (mutations: retry false) e não edita o cache à mão: o servidor é a
 * fonte do estado, a lista é buscada de novo.
 */
export function useAcaoAdm<V, R>(executar: (variaveis: V) => Promise<R>, invalidar: readonly QueryKey[]) {
  const cliente = useQueryClient()
  const mutacao = useMutation({
    mutationFn: executar,
    onSuccess: async () => {
      await Promise.all(invalidar.map((chave) => cliente.invalidateQueries({ queryKey: chave })))
    },
  })
  const erro: ErroDescrito | null = useMemo(() => (mutacao.error ? descreverErro(mutacao.error) : null), [mutacao.error])
  return { ...mutacao, erro }
}
