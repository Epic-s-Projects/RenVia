import type { DispositivoAdm, LixeiraResumo } from '@/api/tipos'

/**
 * Quem pode ser instalado em quem. O servidor garante (422/409); aqui só se EXPLICA antes:
 * a opção indisponível continua na lista, esmaecida, com o motivo.
 * Dispositivo e lixeira precisam ser da MESMA organização (regra de aplicação, CLAUDE.md §7): quem
 * é de outra organização nem entra na lista.
 */

export function motivoLixeiraIndisponivel(l: LixeiraResumo): string | null {
  if (!l.ativo) return 'lixeira desativada'
  if (l.dispositivo) return `já tem ${l.dispositivo.codigo} instalado`
  return null
}

export function motivoDispositivoIndisponivel(d: DispositivoAdm): string | null {
  if (!d.ativo) return 'dispositivo desativado'
  if (d.instalacao_ativa) return `já instalado em ${d.instalacao_ativa.lixeira.codigo}`
  return null
}

/** Mantém só o que combina com a organização da outra ponta (quando já escolhida). */
export function daMesmaOrganizacao<T extends { organizacao: { id: number } }>(itens: readonly T[], organizacaoId: number | null): T[] {
  return organizacaoId === null ? [...itens] : itens.filter((i) => i.organizacao.id === organizacaoId)
}
