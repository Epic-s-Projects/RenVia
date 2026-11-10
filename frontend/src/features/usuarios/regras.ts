import type { Papel, Usuario, UsuarioAdm } from '@/api/tipos'

/**
 * Regras de papel da administração de usuários (CLAUDE.md §8). O SERVIDOR é a garantia (403/409);
 * aqui só se decide o que OFERECER e o que EXPLICAR antes de o servidor recusar.
 *
 * Etapa 24: só o ADMIN administra usuários, e só os da própria organização (a lista nunca traz
 * superadmins). O superadmin não chega a esta tela.
 */

/**
 * Papéis que um formulário pode atribuir. NUNCA inclui `superadmin`: nenhum superadmin é criado nem
 * promovido pela API (o único caminho é o seeder).
 */
export const PAPEIS_ATRIBUIVEIS = ['admin', 'operador'] as const satisfies readonly Papel[]

export const ROTULO_PAPEL_ADM: Record<Papel, string> = {
  superadmin: 'Superadmin',
  admin: 'Administrador',
  operador: 'Operador',
}

/** É um admin ativo e o ÚNICO ativo da sua organização: desativá-lo ou rebaixá-lo daria 409 `ultimo_admin`. */
export function ehUltimoAdminAtivo(alvo: UsuarioAdm, todos: readonly UsuarioAdm[]): boolean {
  if (alvo.papel !== 'admin' || !alvo.ativo || alvo.organizacao === null) return false
  const organizacaoId = alvo.organizacao.id
  return todos.filter((u) => u.papel === 'admin' && u.ativo && u.organizacao?.id === organizacaoId).length === 1
}

export interface PermissoesSobreUsuario {
  /** `null` = permitido; texto = motivo de NÃO oferecer. */
  editar: string | null
  editarPapel: string | null
  desativar: string | null
  redefinirSenha: string | null
}

const SEM_SUPERADMIN = 'Superadmins não são administrados por esta tela (nem pela API).'

export function permissoesSobre(alvo: UsuarioAdm, ator: Usuario, todos: readonly UsuarioAdm[]): PermissoesSobreUsuario {
  const proprio = alvo.id === ator.id
  // Defensivo: a lista do admin nunca traz superadmin (o scope do servidor o esconde).
  const superadmin = alvo.papel === 'superadmin'
  return {
    editar: superadmin ? SEM_SUPERADMIN : null,
    editarPapel: proprio ? 'Ninguém muda o próprio papel.' : superadmin ? SEM_SUPERADMIN : null,
    desativar: proprio
      ? 'Você não pode desativar a si mesmo.'
      : superadmin
        ? SEM_SUPERADMIN
        : ehUltimoAdminAtivo(alvo, todos)
          ? `É o último administrador ativo de ${alvo.organizacao?.nome}. Ative ou crie outro administrador antes.`
          : null,
    // Redefinição administrativa: nunca a própria conta (a troca da própria senha exige a senha atual).
    redefinirSenha: proprio
      ? 'A redefinição administrativa não vale para a sua conta: use "Alterar minha senha", que exige a senha atual.'
      : superadmin
        ? SEM_SUPERADMIN
        : null,
  }
}
