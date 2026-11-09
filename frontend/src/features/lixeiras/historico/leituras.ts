import { experimental_streamedQuery as streamedQuery, useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import type { Leitura, ListaLeituras, PeriodoEfetivo } from '@/api/tipos'
import { type Janela, type PeriodoGrafico, janelaDoPeriodo } from './periodos'
import { ordenarCronologico } from './serie'

/** Máximo do contrato (§5). Pedir mais daria 422, não um ajuste silencioso. */
export const POR_PAGINA_LEITURAS = 500
/** Trava: 31 dias a cada 15 min são ~3 mil leituras (6 páginas). Acima de 40 páginas, algo está errado. */
export const MAX_PAGINAS_LEITURAS = 40

export type BuscarPaginaLeituras = (p: { pagina: number; janela: Janela; signal?: AbortSignal }) => Promise<ListaLeituras>

export function buscarPaginaDaLixeira(lixeiraId: number): BuscarPaginaLeituras {
  return ({ pagina, janela, signal }) =>
    api.get<ListaLeituras>(
      `/api/v1/lixeiras/${lixeiraId}/leituras`,
      { pagina, por_pagina: POR_PAGINA_LEITURAS, ordem: 'asc', de: janela.de, ate: janela.ate },
      signal,
    )
}

/**
 * Lê o período página a página. Cada página é entregue assim que chega (o gráfico cresce
 * enquanto carrega). A primeira página fixa o período EFETIVO; as seguintes o reutilizam, para
 * a lista não "andar" enquanto chegam leituras novas (contrato §5). O cancelamento vem do `signal`
 * da consulta: trocar de período cancela a requisição em voo.
 */
export async function* paginasDeLeituras(
  buscar: BuscarPaginaLeituras,
  janelaInicial: Janela,
  signal?: AbortSignal,
): AsyncGenerator<ListaLeituras> {
  let janela = janelaInicial
  let pagina = 1
  let ultima = 1
  do {
    const resposta = await buscar({ pagina, janela, signal })
    if (pagina === 1) janela = resposta.periodo
    ultima = resposta.paginacao.ultima_pagina
    yield resposta
    pagina += 1
  } while (pagina <= ultima && pagina <= MAX_PAGINAS_LEITURAS)
}

export interface HistoricoLeituras {
  /** Em ordem cronológica por `medido_em`, sem ids repetidos. */
  leituras: Leitura[]
  /** Período efetivo devolvido pela API (eixo do gráfico). */
  periodo: PeriodoEfetivo | null
  /** Total do período, segundo a API. */
  total: number
  paginaAtual: number
  ultimaPagina: number
}

export const HISTORICO_VAZIO: HistoricoLeituras = { leituras: [], periodo: null, total: 0, paginaAtual: 0, ultimaPagina: 0 }

export function acumularPagina(acc: HistoricoLeituras, pagina: ListaLeituras): HistoricoLeituras {
  return {
    leituras: ordenarCronologico([...acc.leituras, ...pagina.leituras]),
    periodo: acc.periodo ?? pagina.periodo,
    total: pagina.paginacao.total,
    paginaAtual: pagina.paginacao.pagina,
    ultimaPagina: pagina.paginacao.ultima_pagina,
  }
}

/** 24 h se atualiza sozinho; 7 e 31 dias só sob demanda (baixar 6 páginas por minuto seria desperdício). */
const ATUALIZACAO_MS: Record<PeriodoGrafico, number | false> = { '24h': 60_000, '7d': false, '31d': false }

/**
 * Histórico de ocupação da lixeira. `streamedQuery`: a consulta fica `success` já na 1ª página e
 * `isFetching` até a última, então o gráfico aparece logo e o progresso é real (páginas lidas ÷
 * páginas informadas pela API). Uma atualização (`replace`) só troca os dados quando termina.
 */
export function useHistoricoLeituras(lixeiraId: number, periodo: PeriodoGrafico) {
  return useQuery({
    queryKey: ['leituras', lixeiraId, periodo],
    queryFn: streamedQuery<ListaLeituras, HistoricoLeituras>({
      streamFn: ({ signal }) => paginasDeLeituras(buscarPaginaDaLixeira(lixeiraId), janelaDoPeriodo(periodo, Date.now()), signal),
      reducer: acumularPagina,
      initialValue: HISTORICO_VAZIO,
      refetchMode: 'replace',
    }),
    refetchInterval: ATUALIZACAO_MS[periodo],
    staleTime: 30_000,
  })
}
