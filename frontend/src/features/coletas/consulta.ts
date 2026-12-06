import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import type { Coleta, ListaColetas, RespostaColeta } from '@/api/tipos'
import { CHAVE_ALERTAS } from '@/features/alertas/consulta'
import { CHAVE_LIXEIRAS } from '@/features/lixeiras/consulta'

export const POR_PAGINA_COLETAS = 8

export function useColetas(lixeiraId: number, pagina: number) {
  return useQuery({
    queryKey: [...CHAVE_LIXEIRAS, 'detalhe', lixeiraId, 'coletas', pagina],
    queryFn: ({ signal }) =>
      api.get<ListaColetas>(`/api/v1/lixeiras/${lixeiraId}/coletas`, { pagina, por_pagina: POR_PAGINA_COLETAS }, signal),
    placeholderData: keepPreviousData,
    // Coletas por RFID nascem no servidor, sem ação na tela: o histórico se atualiza sozinho (só com a aba visível).
    refetchInterval: 10_000,
  })
}

export interface ResultadoColeta {
  coleta: Coleta
  /**
   * `true` = 201, coleta nova. `false` = 200: já existia uma coleta da mesma lixeira a até 60 s
   * (deduplicação, CLAUDE.md §11.5). Não é erro: nada foi gravado de novo.
   */
  nova: boolean
}

/**
 * Registra uma coleta MANUAL. `ocorridaEm` (ISO UTC com `Z`) é opcional: sem ele, "agora".
 * Efeitos no servidor (ColetaService): resolve os alertas abertos até `ocorrida_em` com motivo
 * `coleta`. A tela não presume isso: invalida lixeiras e alertas e mostra o que o servidor devolve.
 */
export function useRegistrarColeta(lixeiraId: number) {
  const cliente = useQueryClient()
  return useMutation({
    mutationFn: async (ocorridaEm?: string): Promise<ResultadoColeta> => {
      const { dados, status } = await api.postCompleto<RespostaColeta>(
        `/api/v1/lixeiras/${lixeiraId}/coletas`,
        ocorridaEm ? { ocorrida_em: ocorridaEm } : undefined,
      )
      return { coleta: dados.coleta, nova: status === 201 }
    },
    onSuccess: async () => {
      await Promise.all([
        cliente.invalidateQueries({ queryKey: CHAVE_LIXEIRAS }),
        cliente.invalidateQueries({ queryKey: CHAVE_ALERTAS }),
      ])
    },
  })
}
