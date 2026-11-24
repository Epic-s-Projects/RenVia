import type { Papel } from '@/api/tipos'

/**
 * O que cada papel PODE VER ou ACIONAR na interface (contrato-administracao §1, Etapa 24).
 * Isto só decide o que OFERECER: esconder botão não é autorização. O servidor decide, e toda ação
 * trata o 403 mesmo assim (api/erros.ts).
 *
 * Etapa 24: o superadmin é administrador INSTITUCIONAL. Ele não vê nada operacional nem administra
 * usuários; só organizações e o administrador inicial de cada uma. A decisão é sempre pelo PAPEL,
 * nunca por `organizacao` ser `null`.
 */

/** Monitoramento e operação (lixeiras, alertas, coletas, dispositivos): admin e operador. Superadmin: não. */
export const podeVerOperacao = (papel: Papel): boolean => papel === 'admin' || papel === 'operador'

/** Cria e edita lixeiras, dispositivos e instalações. Só o admin da organização. */
export const podeAdministrar = (papel: Papel): boolean => papel === 'admin'

/** Tela e menu de Dispositivos: só o admin (o operador não os vê; mesma regra de quem os administra). */
export const podeVerDispositivos = (papel: Papel): boolean => papel === 'admin'

/** Organizações e administrador inicial: só o superadmin (admin e operador recebem 403). */
export const podeAdministrarOrganizacoes = (papel: Papel): boolean => papel === 'superadmin'

/** Usuários da organização: só o admin (operador e superadmin recebem 403). */
export const podeAdministrarUsuarios = (papel: Papel): boolean => papel === 'admin'

/** Tela inicial de cada papel. */
export const inicioDoPapel = (papel: Papel): string => (papel === 'superadmin' ? '/organizacoes' : '/lixeiras')
