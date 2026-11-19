import { useMemo } from 'react'
import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query'
import { type ErroDescrito, descreverErro } from './erros'

/**
 * Mutação administrativa: executa, invalida as consultas afetadas e devolve o erro já traduzido
 * (api/erros.ts). Não repete (mutations: retry false) e não edita o cache à mão: o servidor é a
 * fonte do estado, a lista é buscada de novo.
 *
 * Por padrão a mutação só termina DEPOIS de as consultas invalidadas serem buscadas de novo (a tela já
 * mostra o resultado quando o diálogo fecha). `aguardarAtualizacao: false` termina assim que o servidor
 * responde e deixa as consultas se atualizarem em segundo plano: para quem invalida consultas pesadas
 * (como o PATCH de localização, que invalida a listagem de lixeiras) e não deve manter o diálogo preso em "Salvando…".
 */
export function useAcaoAdm<V, R>(executar: (variaveis: V) => Promise<R>, invalidar: readonly QueryKey[], opcoes: { aguardarAtualizacao?: boolean } = {}) {
  const { aguardarAtualizacao = true } = opcoes
  const cliente = useQueryClient()
  const mutacao = useMutation({
    mutationFn: executar,
    onSuccess: async () => {
      const atualizacao = Promise.all(invalidar.map((chave) => cliente.invalidateQueries({ queryKey: chave })))
      if (aguardarAtualizacao) await atualizacao
    },
  })
  const erro: ErroDescrito | null = useMemo(() => (mutacao.error ? descreverErro(mutacao.error) : null), [mutacao.error])
  return { ...mutacao, erro }
}
