import type { Papel, Usuario } from '@/api/tipos'
import { NAVEGACAO_INSTITUCIONAL, NAVEGACAO_ORGANIZACIONAL } from '@/components/layout/navegacao'
import { inicioDoPapel } from './permissoes'

/**
 * Para onde ir DEPOIS do login. Funções puras.
 *
 * A `RotaProtegida` guarda, ao mandar alguém sem sessão para o login, a página que ele queria
 * (`state.de`) e de quem era a sessão que acabou (`state.usuarioId`, só quando havia uma). O login pode
 * devolver a pessoa a essa página, mas só se TODAS as condições valerem:
 *
 *  1. não é uma conta com a senha temporária pendente (essa vai ao primeiro acesso, sempre);
 *  2. o destino é uma tela conhecida do app (nunca `/login`, `//outro-site`, URL absoluta ou rota inventada);
 *  3. o PAPEL de quem acabou de entrar pode abrir essa tela;
 *  4. se o destino veio de uma sessão que expirou, quem entrou é a MESMA conta. Outra conta nunca herda
 *     a página da anterior.
 *
 * Qualquer falha → a tela inicial do papel (`inicioDoPapel`). Isto decide só para onde NAVEGAR: quem digita
 * uma URL proibida já autenticado continua vendo o bloqueio (as guardas e o servidor decidem o acesso).
 */

/** Rotas abertas a qualquer papel autenticado e fora do menu. */
const ABERTAS_A_TODOS = ['/minha-senha']

/**
 * Fonte única das telas por papel: o próprio menu (`navegacao.ts`). Uma tela nova no menu passa a valer
 * aqui sem outro cadastro. `/lixeiras/12` casa pelo primeiro segmento (`/lixeiras`).
 */
const ITENS_DO_MENU = [...NAVEGACAO_ORGANIZACIONAL, ...NAVEGACAO_INSTITUCIONAL].flatMap((secao) => secao.itens).filter((item) => item.disponivel)

/** O papel pode abrir esta tela? (Telas fora do menu, como /login e /primeiro-acesso, nunca são destino de retorno.) */
export function rotaPermitida(papel: Papel, pathname: string): boolean {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('\\')) return false
  const base = `/${pathname.split('/')[1] ?? ''}`
  if (ABERTAS_A_TODOS.includes(base)) return true
  return ITENS_DO_MENU.some((item) => item.caminho === base && item.papeis.includes(papel))
}

export function destinoAposLogin(usuario: Pick<Usuario, 'id' | 'papel' | 'precisa_trocar_senha'>, estado: unknown): string {
  if (usuario.precisa_trocar_senha) return '/primeiro-acesso'

  const inicio = inicioDoPapel(usuario.papel)
  // `location.state` vem do histórico do navegador: trate como dado externo, nunca como tipo garantido.
  const bruto = typeof estado === 'object' && estado !== null ? (estado as { de?: unknown; usuarioId?: unknown }) : {}
  const de = bruto.de
  if (typeof de !== 'object' || de === null) return inicio

  const { pathname, search } = de as { pathname?: unknown; search?: unknown }
  if (typeof pathname !== 'string') return inicio
  if (typeof bruto.usuarioId === 'number' && bruto.usuarioId !== usuario.id) return inicio
  if (!rotaPermitida(usuario.papel, pathname)) return inicio

  return `${pathname}${typeof search === 'string' && search.startsWith('?') ? search : ''}`
}
