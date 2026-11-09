import type { Papel } from '@/api/tipos'

/**
 * O que cada papel PODE VER ou ACIONAR na interface (contrato-administracao §1).
 * Isto só decide o que OFERECER: esconder botão não é autorização. O servidor decide, e toda ação
 * trata o 403 mesmo assim (api/erros.ts).
 */

/** Cria e edita lixeiras, dispositivos e instalações; administra usuários. Operador só lê. */
export const podeAdministrar = (papel: Papel): boolean => papel === 'superadmin' || papel === 'admin'

/** Organizações: só o superadmin (admin e operador recebem 403 em todas as rotas). */
export const podeAdministrarOrganizacoes = (papel: Papel): boolean => papel === 'superadmin'

/** Usuários: superadmin e admin; operador recebe 403. */
export const podeAdministrarUsuarios = (papel: Papel): boolean => podeAdministrar(papel)
