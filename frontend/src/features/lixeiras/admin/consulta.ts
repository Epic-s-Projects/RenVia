import { api } from '@/api/cliente'
import { useAcaoAdm } from '@/api/mutacoes'
import type { LixeiraDetalhe } from '@/api/tipos'
import { CHAVE_LIXEIRAS } from '../consulta'

/** Sob ['lixeiras', …]: a listagem, o detalhe e as dependentes são buscados de novo. */
export function useCriarLixeira() {
  return useAcaoAdm(
    // Sem `organizacao_id`: é sempre a do admin logado (enviar = 422, Etapa 24).
    (corpo: Record<string, string | number>) => api.post<{ lixeira: LixeiraDetalhe }>('/api/v1/lixeiras', corpo),
    [CHAVE_LIXEIRAS],
  )
}

export function useAtualizarLixeira(id: number, opcoes: { aguardarAtualizacao?: boolean } = {}) {
  return useAcaoAdm((corpo: Record<string, string | number>) => api.patch<{ lixeira: LixeiraDetalhe }>(`/api/v1/lixeiras/${id}`, corpo), [CHAVE_LIXEIRAS], opcoes)
}

/** Uma lixeira desativada CONTINUA recebendo telemetria (CLAUDE.md §11.6). */
export function useAlternarLixeira() {
  return useAcaoAdm(
    ({ id, ativo }: { id: number; ativo: boolean }) => api.post<{ lixeira: LixeiraDetalhe }>(`/api/v1/lixeiras/${id}/${ativo ? 'ativar' : 'desativar'}`),
    [CHAVE_LIXEIRAS],
  )
}
