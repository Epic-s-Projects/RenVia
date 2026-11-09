import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import type { LixeiraResumo, ListaLixeiras } from '@/api/tipos'

export const CHAVE_LIXEIRAS = ['lixeiras'] as const

/** Atualização automática da listagem. O ESP32 envia a cada 15 min; o simulador contínuo, mais rápido. */
export const INTERVALO_ATUALIZACAO_MS = 30_000

/** Máximo permitido pela API (contrato-consultas §3). Pedir mais daria 422, não um ajuste silencioso. */
const POR_PAGINA = 100
/** Trava de segurança: 20 páginas × 100 = 2.000 lixeiras. Acima disso, mudar para filtros no servidor. */
const MAX_PAGINAS = 20

/**
 * Carrega TODAS as lixeiras visíveis ao usuário (o isolamento por organização é do servidor).
 *
 * Por que tudo de uma vez, e filtrar/buscar no cliente: a API não tem busca textual, e os
 * contadores do resumo (críticas, offline, reais…) precisam do conjunto inteiro. Com 20 lixeiras
 * isso é 1 requisição. Os filtros `estado`/`origem`/`ativo` do servidor ficam para quando o volume
 * pedir paginação de verdade (ver pendências da Etapa 21).
 */
export async function buscarTodasLixeiras(signal?: AbortSignal): Promise<LixeiraResumo[]> {
  const todas: LixeiraResumo[] = []
  let pagina = 1
  let ultima = 1
  do {
    const resposta = await api.get<ListaLixeiras>('/api/v1/lixeiras', { pagina, por_pagina: POR_PAGINA }, signal)
    todas.push(...resposta.lixeiras)
    ultima = resposta.paginacao.ultima_pagina
    pagina += 1
  } while (pagina <= ultima && pagina <= MAX_PAGINAS)
  return todas
}

export function useLixeiras() {
  return useQuery({
    queryKey: CHAVE_LIXEIRAS,
    queryFn: ({ signal }) => buscarTodasLixeiras(signal),
    refetchInterval: INTERVALO_ATUALIZACAO_MS,
    refetchIntervalInBackground: false,
  })
}
