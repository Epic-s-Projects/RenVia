import { ErroApi, ErroConexao } from '@/api/cliente'

/** Traduz a falha do reconhecimento. Decide por status e código, nunca pelo texto (contrato-usuarios §3). */
export function avisoDeFalhaAoReconhecer(erro: unknown): { texto: string; tipo: 'info' | 'erro' } | null {
  if (erro instanceof ErroApi) {
    if (erro.status === 409 && erro.codigo === 'alerta_resolvido') {
      return { texto: 'Este alerta já foi resolvido. A lista foi atualizada.', tipo: 'info' }
    }
    if (erro.status === 404) return { texto: 'Alerta não encontrado. Ele pode não estar mais visível para você.', tipo: 'erro' }
    // 401 e 403 têm aviso global (query-client.ts).
    if (erro.status === 401 || erro.status === 403) return null
    return { texto: `Não foi possível reconhecer o alerta (${erro.status}).`, tipo: 'erro' }
  }
  if (erro instanceof ErroConexao) return { texto: 'Sem conexão com o servidor. Tente de novo em instantes.', tipo: 'erro' }
  return { texto: 'Erro inesperado ao reconhecer o alerta.', tipo: 'erro' }
}
