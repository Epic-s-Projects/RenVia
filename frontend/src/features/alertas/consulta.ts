import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import type { Alerta, ListaAlertas, RespostaAlerta, SeveridadeAlerta, SituacaoAlerta } from '@/api/tipos'

/** Todas as consultas de alerta vivem sob ['alertas', ...]: uma invalidação do prefixo atualiza lista, contador e detalhe. */
export const CHAVE_ALERTAS = ['alertas'] as const

export const INTERVALO_ALERTAS_MS = 30_000

export interface FiltrosAlertas {
  lixeiraId?: number
  severidade?: SeveridadeAlerta
  situacao?: SituacaoAlerta
  /** Filtram `aberto_em`, `[de, ate)` (contrato-consultas §6). */
  de?: string
  ate?: string
  pagina?: number
  porPagina?: number
}

function parametros(f: FiltrosAlertas) {
  return {
    pagina: f.pagina ?? 1,
    por_pagina: f.porPagina ?? 20,
    lixeira_id: f.lixeiraId,
    severidade: f.severidade,
    situacao: f.situacao,
    de: f.de,
    ate: f.ate,
  }
}

export function useAlertas(filtros: FiltrosAlertas) {
  return useQuery({
    queryKey: [...CHAVE_ALERTAS, 'lista', filtros],
    queryFn: ({ signal }) => api.get<ListaAlertas>('/api/v1/alertas', parametros(filtros), signal),
    placeholderData: keepPreviousData,
    refetchInterval: INTERVALO_ALERTAS_MS,
    refetchIntervalInBackground: false,
  })
}

/**
 * Alertas ABERTOS (até 100). Alimenta o contador da navegação, o resumo da central e o detalhe de
 * uma lixeira. "Nenhum alerta aberto" é 200 com lista vazia, não erro (contrato-consultas §6).
 */
export function useAlertasAbertos(lixeiraId?: number) {
  return useQuery({
    queryKey: [...CHAVE_ALERTAS, 'abertos', lixeiraId ?? 'todas'],
    queryFn: ({ signal }) =>
      api.get<ListaAlertas>('/api/v1/alertas', parametros({ situacao: 'aberto', lixeiraId, porPagina: 100 }), signal),
    refetchInterval: INTERVALO_ALERTAS_MS,
    refetchIntervalInBackground: false,
  })
}

/**
 * Reconhecer = "eu vi". NÃO resolve (contrato-administracao §2): o alerta continua aberto e só fecha
 * por histerese ou por coleta. Por isso NÃO se altera o cache à mão: invalida e deixa o servidor
 * dizer o que mudou. Reconhecimento repetido é 200 (idempotente); 409 `alerta_resolvido` quando o
 * alerta fechou nesse meio tempo (a tela mostra o estado real depois de recarregar).
 */
export function useReconhecerAlerta() {
  const cliente = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<RespostaAlerta>(`/api/v1/alertas/${id}/reconhecer`),
    onSettled: () => cliente.invalidateQueries({ queryKey: CHAVE_ALERTAS }),
  })
}

export type { Alerta }
