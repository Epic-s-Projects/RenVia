import { useCallback } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { Alerta, RespostaLixeira } from '@/api/tipos'
import { CHAVE_ALERTAS, INTERVALO_ALERTAS_MS } from '@/features/alertas/consulta'
import { chaveLixeira } from '@/features/lixeiras/detalhe/consulta'
import type { Coordenadas } from './localizacao'

/**
 * TODOS os alertas ABERTOS, com TODAS as páginas. `useAlertasAbertos()` (contador da navegação, detalhe)
 * traz só a primeira página de até 100: aceitável para um contador, mas a fila de prioridades não pode
 * omitir um alerta por paginação incompleta. Fica sob ['alertas', ...]: reconhecer ou resolver um alerta
 * invalida o prefixo e esta consulta se atualiza junto.
 */
export function useTodosAlertasAbertos() {
  return useQuery({
    queryKey: [...CHAVE_ALERTAS, 'abertos-todos'],
    queryFn: ({ signal }) => buscarTodasPaginas<Alerta>('/api/v1/alertas', 'alertas', { situacao: 'aberto' }, signal),
    refetchInterval: INTERVALO_ALERTAS_MS,
    refetchIntervalInBackground: false,
  })
}

/**
 * COORDENADAS das lixeiras.
 *
 * ⚠ A listagem (`GET /lixeiras`, contrato-consultas §3) NÃO traz latitude/longitude; só o detalhe
 * (`GET /lixeiras/{id}`, §4) traz. Sem alterar o backend, o mapa lê o detalhe de cada lixeira. Por isso:
 *  - a chave é a MESMA do detalhe (`chaveLixeira`): quem já abriu o detalhe não paga de novo, e salvar
 *    uma localização (que invalida ['lixeiras']) atualiza o mapa;
 *  - `staleTime` longo e sem `refetchInterval`: o ponto físico de uma lixeira quase nunca muda; o que
 *    muda a cada 30 s (ocupação, estado, conectividade) vem da listagem, que é UMA requisição;
 *  - custo: N requisições de detalhe na primeira abertura do mapa (N = nº de lixeiras). Com 20 é
 *    aceitável. Gatilho para a correção definitiva (acrescentar latitude/longitude ao item da
 *    listagem, uma mudança aditiva no backend): passar de ~50 lixeiras. É a ÚNICA função que mudaria.
 */
const STALE_COORDENADAS_MS = 5 * 60_000

export interface Localizacoes {
  /** Coordenadas por id da lixeira, só das que já responderam. */
  porId: ReadonlyMap<number, Coordenadas>
  /** Alguma consulta ainda está na primeira carga (não se sabe se a lixeira tem localização). */
  carregando: boolean
  /** Lixeiras cujo detalhe falhou (403/404/rede): a localização delas é DESCONHECIDA, não "sem localização". */
  falhas: number
}

export function useLocalizacoes(ids: readonly number[]): Localizacoes {
  // Estável enquanto `ids` for: o `combine` só reexecuta quando algum resultado muda.
  const combine = useCallback(
    (resultados: { data?: Coordenadas; isPending: boolean; isError: boolean }[]): Localizacoes => {
      const porId = new Map<number, Coordenadas>()
      resultados.forEach((r, i) => {
        if (r.data) porId.set(ids[i]!, r.data)
      })
      return {
        porId,
        carregando: resultados.some((r) => r.isPending),
        falhas: resultados.filter((r) => r.isError && !r.data).length,
      }
    },
    [ids],
  )

  return useQueries({
    queries: ids.map((id) => ({
      queryKey: chaveLixeira(id),
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get<RespostaLixeira>(`/api/v1/lixeiras/${id}`, undefined, signal)).lixeira,
      staleTime: STALE_COORDENADAS_MS,
      // Só latitude e longitude interessam aqui; o cache continua guardando o detalhe inteiro.
      select: (d: { latitude: number; longitude: number }): Coordenadas => ({ latitude: d.latitude, longitude: d.longitude }),
    })),
    combine,
  })
}
