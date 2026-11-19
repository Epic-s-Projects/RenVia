import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { useAcaoAdm } from '@/api/mutacoes'
import type { LixeiraSimulavel, LixeiraSimulavelDetalhe, ResultadoDoEnvio } from '@/api/tipos'

/** Todas as consultas do simulador ficam sob ['simulacao', …]: um envio as busca de novo. */
export const CHAVE_SIMULACAO = ['simulacao'] as const

/**
 * Lixeiras elegíveis AGORA (o servidor decide: da organização do admin, com instalação ativa de um
 * dispositivo simulado e ativo). `retry: false`: a recusa é uma resposta, não uma falha passageira.
 */
export function useLixeirasSimulaveis() {
  return useQuery({
    queryKey: [...CHAVE_SIMULACAO, 'lixeiras'],
    queryFn: ({ signal }) => api.get<{ lixeiras: LixeiraSimulavel[] }>('/api/v1/simulacao/lixeiras', undefined, signal).then((r) => r.lixeiras),
    retry: false,
  })
}

/** Uma lixeira elegível, com o progresso do debounce ANTES de enviar. */
export function useLixeiraSimulavel(id: number | null) {
  return useQuery({
    queryKey: [...CHAVE_SIMULACAO, 'lixeira', id],
    queryFn: ({ signal }) => api.get<{ lixeira: LixeiraSimulavelDetalhe }>(`/api/v1/simulacao/lixeiras/${id}`, undefined, signal).then((r) => r.lixeira),
    enabled: id !== null,
    retry: false,
  })
}

/**
 * Envia UMA leitura. O corpo é SÓ `{ ocupacao_pct }`: boot_count, sequência, horário, dispositivo e origem
 * são decididos pelo servidor (o navegador não os escolhe nem os conhece).
 *
 * Invalida o simulador, as lixeiras e os alertas para a leitura aparecer no dashboard sem recarregar a página.
 */
export function useEnviarLeituraSimulada(id: number) {
  return useAcaoAdm(
    (ocupacaoPct: number) => api.post<ResultadoDoEnvio>(`/api/v1/simulacao/lixeiras/${id}/leituras`, { ocupacao_pct: ocupacaoPct }),
    [CHAVE_SIMULACAO, ['lixeiras'], ['alertas']],
  )
}
