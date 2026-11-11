import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useAcaoAdm } from './mutacoes'

/**
 * `useAcaoAdm`: por padrão a mutação termina DEPOIS do refetch das consultas invalidadas; com
 * `aguardarAtualizacao: false` termina assim que o servidor responde (o refetch segue em segundo plano).
 */

function montar(opcoes?: { aguardarAtualizacao?: boolean }) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  let chamadas = 0
  let liberar: () => void = () => {}
  const consulta = () =>
    new Promise<number>((resolve) => {
      chamadas += 1
      // A 1ª busca responde logo; as seguintes (refetch após invalidar) só quando liberadas: um refetch lento.
      if (chamadas === 1) resolve(1)
      else liberar = () => resolve(chamadas)
    })
  const envoltorio = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  const resultado = renderHook(
    () => {
      useQuery({ queryKey: ['lixeiras', 'x'], queryFn: consulta })
      return useAcaoAdm(async () => 'ok', [['lixeiras']], opcoes)
    },
    { wrapper: envoltorio },
  )
  return { ...resultado, chamadas: () => chamadas, liberar: () => liberar() }
}

describe('useAcaoAdm', () => {
  it('padrão: só termina depois do refetch das consultas invalidadas', async () => {
    const t = montar()
    await waitFor(() => expect(t.chamadas()).toBe(1))
    act(() => void t.result.current.mutate(undefined))
    await waitFor(() => expect(t.chamadas()).toBe(2)) // o refetch começou
    await new Promise((r) => setTimeout(r, 50))
    expect(t.result.current.isSuccess).toBe(false) // ainda esperando o refetch
    t.liberar()
    await waitFor(() => expect(t.result.current.isSuccess).toBe(true))
  })

  it('aguardarAtualizacao: false termina assim que a ação responde, com o refetch ainda pendente', async () => {
    const t = montar({ aguardarAtualizacao: false })
    await waitFor(() => expect(t.chamadas()).toBe(1))
    act(() => void t.result.current.mutate(undefined))
    await waitFor(() => expect(t.result.current.isSuccess).toBe(true))
    expect(t.chamadas()).toBe(2) // o refetch foi disparado (a tela se atualiza), só não é esperado
  })
})
