import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/cliente'
import { useEmissaoDeSegredo } from '@/api/emissaoDeSegredo'
import { useAcaoAdm } from '@/api/mutacoes'
import { buscarTodasPaginas } from '@/api/paginacao'
import type { DispositivoAdm, RespostaCriacaoDispositivo, RespostaTokenEmitido, TipoDispositivo } from '@/api/tipos'

export const CHAVE_DISPOSITIVOS = ['dispositivos'] as const

/** Dispositivos da organização. Admin e operador leem; só o admin cria e altera (Etapa 24: superadmin, nada). */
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
  // Sem organizacao_id: é sempre a do admin logado (enviar = 422, Etapa 24).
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
 * CRIAR e ROTACIONAR devolvem o token EM CLARO, uma única vez. Por isso NÃO usam `useMutation`
 * (o cache de mutações reteria o segredo): a regra está em useEmissaoDeSegredo, compartilhada com a
 * senha temporária de usuário (Etapa 24).
 */
const AFETADAS_PELO_TOKEN = [CHAVE_DISPOSITIVOS, ['lixeiras']] as const

export function useEmissaoDeToken<V, R extends { token?: string }>(executar: (variaveis: V) => Promise<R>) {
  return useEmissaoDeSegredo(executar, AFETADAS_PELO_TOKEN)
}

/** Real: a resposta traz o token. Simulado: não traz (o simulador manual usa a sessão do admin). */
export const criarDispositivo = async (corpo: CorpoNovoDispositivo): Promise<RespostaCriacaoDispositivo> =>
  (await api.postCompleto<RespostaCriacaoDispositivo>('/api/v1/dispositivos', corpo)).dados

export const rotacionarToken = async (id: number): Promise<RespostaTokenEmitido> =>
  (await api.postCompleto<RespostaTokenEmitido>(`/api/v1/dispositivos/${id}/token`)).dados
