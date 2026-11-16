import { api } from '@/api/cliente'
import { useAcaoAdm } from '@/api/mutacoes'
import type { InstalacaoAdm } from '@/api/tipos'
import { CHAVE_DISPOSITIVOS } from '@/features/dispositivos/consulta'

/**
 * `iniciada_em` é sempre agora (servidor). O formulário comum NÃO envia calibração de peso (MVP só com ocupação): o
 * contrato continua aceitando `peso_offset`/`peso_escala` (juntos ou nenhum), mas nenhuma tela os preenche hoje.
 */
export interface CorpoNovaInstalacao {
  dispositivo_id: number
  lixeira_id: number
  /** Juntos ou nenhum. `peso_escala` positiva, até 4 casas. */
  peso_offset?: number
  peso_escala?: number
  observacao?: string
}

const AFETADAS = [['lixeiras'], CHAVE_DISPOSITIVOS] as const

export function useCriarInstalacao() {
  return useAcaoAdm((corpo: CorpoNovaInstalacao) => api.post<{ instalacao: InstalacaoAdm }>('/api/v1/instalacoes', corpo), AFETADAS)
}

/** Depois de encerrar, o dispositivo recebe 409 `sem_instalacao_ativa`: encerre depois que ele descarregar a fila. */
export function useEncerrarInstalacao() {
  return useAcaoAdm((id: number) => api.post<{ instalacao: InstalacaoAdm }>(`/api/v1/instalacoes/${id}/encerrar`), AFETADAS)
}
