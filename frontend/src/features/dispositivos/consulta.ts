import { useCallback, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { type ErroDescrito, descreverErro } from '@/api/erros'
import { useAcaoAdm } from '@/api/mutacoes'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { DispositivoAdm, RespostaTokenEmitido, TipoDispositivo } from '@/api/tipos'

export const CHAVE_DISPOSITIVOS = ['dispositivos'] as const

/** Todos os dispositivos visíveis. Qualquer papel lê; só admin e superadmin criam e alteram. */
export function useDispositivos() {
  return useQuery({
    queryKey: CHAVE_DISPOSITIVOS,
    queryFn: ({ signal }) => buscarTodasPaginas<DispositivoAdm>('/api/v1/dispositivos', 'dispositivos', {}, signal),
  })
}

/** `tipo` não muda depois da criação (define a plausibilidade temporal e o significado de `boot_count`). */
export interface CorpoNovoDispositivo {
  codigo: string
  tipo: TipoDispositivo
  /** Só o superadmin envia (obrigatório para ele); admin: 422. */
  organizacao_id?: number
}

/** O PATCH só aceita `codigo`. */
export function useRenomearDispositivo(id: number) {
  return useAcaoAdm((codigo: string) => api.patch<{ dispositivo: DispositivoAdm }>(`/api/v1/dispositivos/${id}`, { codigo }), [CHAVE_DISPOSITIVOS, ['lixeiras']])
}

/** Desativado: a API do dispositivo responde 403 `dispositivo_inativo`. */
export function useAlternarDispositivo() {
  return useAcaoAdm(
    ({ id, ativo }: { id: number; ativo: boolean }) => api.post<{ dispositivo: DispositivoAdm }>(`/api/v1/dispositivos/${id}/${ativo ? 'ativar' : 'desativar'}`),
    [CHAVE_DISPOSITIVOS, ['lixeiras']],
  )
}

/**
 * CRIAR e ROTACIONAR devolvem o token EM CLARO, uma única vez. Por isso NÃO usam `useMutation`: o
 * resultado de uma mutação fica no cache de mutações do TanStack (global ao app) e sobrevive ao
 * componente. Aqui o segredo existe só no argumento de `aoEmitir` (quem chama o guarda num `useState`
 * local do modal e o descarta ao fechar), nunca em cache, `localStorage` ou URL.
 */
export function useEmissaoDeToken<V>(executar: (variaveis: V) => Promise<RespostaTokenEmitido>) {
  const cliente = useQueryClient()
  const [pendente, setPendente] = useState(false)
  const [erro, setErro] = useState<ErroDescrito | null>(null)

  const emitir = useCallback(
    async (variaveis: V): Promise<RespostaTokenEmitido | null> => {
      setPendente(true)
      setErro(null)
      try {
        const resposta = await executar(variaveis)
        await Promise.all([cliente.invalidateQueries({ queryKey: CHAVE_DISPOSITIVOS }), cliente.invalidateQueries({ queryKey: ['lixeiras'] })])
        return resposta
      } catch (e) {
        setErro(descreverErro(e))
        return null
      } finally {
        setPendente(false)
      }
    },
    [executar, cliente],
  )

  return { emitir, pendente, erro, limparErro: () => setErro(null) }
}

export const criarDispositivo = async (corpo: CorpoNovoDispositivo): Promise<RespostaTokenEmitido> =>
  (await api.postCompleto<RespostaTokenEmitido>('/api/v1/dispositivos', corpo)).dados

export const rotacionarToken = async (id: number): Promise<RespostaTokenEmitido> =>
  (await api.postCompleto<RespostaTokenEmitido>(`/api/v1/dispositivos/${id}/token`)).dados
