import { ErroApi, ErroConexao } from '@/api/cliente'

/**
 * "2026-11-03T13:50" (campo datetime-local, hora LOCAL de quem digita) → ISO UTC com `Z` e 3 casas,
 * o formato que o contrato aceita para `ocorrida_em`. `null` se o texto não for uma data válida.
 */
export function dataLocalParaIso(valor: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(valor)) return null
  const t = new Date(valor).getTime()
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

export function rotuloOrigemColeta(origem: string): string {
  switch (origem) {
    case 'manual':
      return 'manual'
    case 'rfid':
      return 'RFID'
    case 'inferida':
      return 'inferida'
    default:
      return origem
  }
}

/**
 * Mensagem para falhas que a tela não trata por campo. Decide por status, nunca pelo texto.
 * 401 e 403 também têm aviso global (query-client.ts), mas aqui o formulário explica no lugar.
 */
export function mensagemDeFalha(erro: unknown): string {
  if (erro instanceof ErroApi) {
    if (erro.status === 404) return 'Lixeira não encontrada. Ela pode não estar mais visível para você.'
    if (erro.status === 403) return 'Seu papel não permite registrar coletas nesta lixeira.'
    if (erro.status === 401) return 'Sua sessão terminou. Entre novamente para registrar a coleta.'
    if (erro.status === 429) return `Muitas requisições. Tente de novo em ${erro.retryAfter ?? 60} s.`
    return `O servidor recusou o registro (${erro.status}).`
  }
  if (erro instanceof ErroConexao) return 'Não foi possível conectar ao servidor. A coleta pode não ter sido registrada: confira o histórico antes de tentar de novo.'
  return 'Erro inesperado ao registrar a coleta.'
}

import type { Alerta } from '@/api/tipos'

/**
 * Quais alertas abertos a coleta vai resolver. O servidor (ColetaService) resolve os abertos ATÉ
 * `ocorrida_em`; um alerta aberto depois desse instante (coleta registrada com horário passado)
 * continua aberto. A tela calcula o mesmo critério só para AVISAR antes: o servidor é quem decide.
 */
export function alertasResolvidosPelaColeta(alertas: readonly Alerta[], ocorridaEmMs: number): { resolvidos: Alerta[]; continuamAbertos: Alerta[] } {
  const resolvidos: Alerta[] = []
  const continuamAbertos: Alerta[] = []
  for (const a of alertas) {
    if (a.estado !== 'aberto') continue
    ;(Date.parse(a.aberto_em) <= ocorridaEmMs ? resolvidos : continuamAbertos).push(a)
  }
  return { resolvidos, continuamAbertos }
}
