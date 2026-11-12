import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { Alerta, LixeiraResumo } from '@/api/tipos'
import { CHAVE_ALERTAS, INTERVALO_ALERTAS_MS } from '@/features/alertas/consulta'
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
 * Vêm da própria listagem (`GET /lixeiras`, contrato-consultas §3: `latitude` e `longitude` no resumo,
 * acrescentados no ajuste final da Etapa 25). Não há consulta própria: o mapa NÃO pede o detalhe de cada
 * lixeira (antes eram N requisições de detalhe na primeira abertura, N = nº de lixeiras). Consequências:
 *  - atualizar o mapa, o intervalo de 30 s e salvar uma localização (que invalida ['lixeiras']) passam
 *    todos pela UMA consulta da listagem; não existe um segundo cache de coordenadas para ficar velho;
 *  - o estado de carregamento e o de erro são os da listagem (a página já os trata).
 *
 * Defesa: um item sem `latitude`/`longitude` numéricas (resposta de um servidor mais antigo, ou corrompida)
 * NÃO vira (0, 0) nem "sem localização": entra em `falhas` e fica com a localização DESCONHECIDA, como antes
 * acontecia com um detalhe que falhava. Afirmar "sem localização" seria afirmar o que não se verificou.
 */
export interface Localizacoes {
  /** Coordenadas por id da lixeira, só das que a resposta trouxe de forma válida. */
  porId: ReadonlyMap<number, Coordenadas>
  /** Sempre `false`: as coordenadas chegam junto com a listagem (mantido para a tela não depender de como são obtidas). */
  carregando: boolean
  /** Lixeiras cuja resposta veio sem coordenadas numéricas: a localização delas é DESCONHECIDA, não "sem localização". */
  falhas: number
}

const numeroValido = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function localizacoesDe(lixeiras: readonly LixeiraResumo[]): Localizacoes {
  const porId = new Map<number, Coordenadas>()
  let falhas = 0
  for (const l of lixeiras) {
    if (numeroValido(l.latitude) && numeroValido(l.longitude)) porId.set(l.id, { latitude: l.latitude, longitude: l.longitude })
    else falhas += 1
  }
  return { porId, carregando: false, falhas }
}

export function useLocalizacoes(lixeiras: readonly LixeiraResumo[] | undefined): Localizacoes {
  return useMemo(() => localizacoesDe(lixeiras ?? []), [lixeiras])
}
