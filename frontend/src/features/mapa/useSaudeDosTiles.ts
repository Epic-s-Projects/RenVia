import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Saúde do MAPA BASE (tiles do OpenStreetMap). Etapa 25.
 *
 * Só ERROS REAIS de carregamento contam (`tileerror` do Leaflet): um tile LENTO não dispara nada, então
 * uma conexão ruim não vira "mapa indisponível". A falha só é declarada depois de `LIMITE` erros SEGUIDOS
 * (um erro isolado de um tile não assusta ninguém), e qualquer tile carregado zera a contagem: o aviso
 * some sozinho quando o mapa volta.
 *
 * Quando os tiles falham, NADA mais quebra: os marcadores continuam sobre o fundo liso, e a lista, os
 * filtros, a fila e os links seguem funcionando (este aviso é só informativo). Não há mapa offline.
 */
export const LIMITE_ERROS_DE_TILE = 4

interface Estado {
  /** Erros de tile desde o último tile carregado. */
  seguidas: number
  indisponivel: boolean
  /** Muda a cada nova tentativa: usado como `key` do TileLayer para recarregá-lo do zero. */
  tentativa: number
}

export function useSaudeDosTiles(limite: number = LIMITE_ERROS_DE_TILE) {
  const [estado, setEstado] = useState<Estado>({ seguidas: 0, indisponivel: false, tentativa: 0 })

  const aoFalhar = useCallback(() => {
    setEstado((e) => {
      const seguidas = e.seguidas + 1
      return { ...e, seguidas, indisponivel: seguidas >= limite }
    })
  }, [limite])

  const aoCarregar = useCallback(() => {
    setEstado((e) => (e.seguidas === 0 && !e.indisponivel ? e : { ...e, seguidas: 0, indisponivel: false }))
  }, [])

  const tentarNovamente = useCallback(() => {
    setEstado((e) => ({ seguidas: 0, indisponivel: false, tentativa: e.tentativa + 1 }))
  }, [])

  // A rede voltou: se o mapa estava indisponível, recarrega os tiles sem o usuário precisar fazer nada.
  const indisponivel = useRef(estado.indisponivel)
  useEffect(() => {
    indisponivel.current = estado.indisponivel
  })
  useEffect(() => {
    const aoVoltarARede = () => {
      if (indisponivel.current) tentarNovamente()
    }
    window.addEventListener('online', aoVoltarARede)
    return () => window.removeEventListener('online', aoVoltarARede)
  }, [tentarNovamente])

  return { indisponivel: estado.indisponivel, tentativa: estado.tentativa, aoFalhar, aoCarregar, tentarNovamente }
}
