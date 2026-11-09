import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import type { RespostaLixeira } from '@/api/tipos'
import { INTERVALO_ATUALIZACAO_MS } from '../consulta'

/** Sob ['lixeiras', ...]: invalidar a listagem também atualiza o detalhe. */
export const chaveLixeira = (id: number) => ['lixeiras', 'detalhe', id] as const

export function useLixeira(id: number) {
  return useQuery({
    queryKey: chaveLixeira(id),
    queryFn: async ({ signal }) => (await api.get<RespostaLixeira>(`/api/v1/lixeiras/${id}`, undefined, signal)).lixeira,
    refetchInterval: INTERVALO_ATUALIZACAO_MS,
    refetchIntervalInBackground: false,
  })
}
