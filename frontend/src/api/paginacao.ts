import { api } from './cliente'
import type { Paginacao } from './tipos'

/** Máximo da API nas listas administrativas (contrato-administracao §1). */
const POR_PAGINA = 100
/** Trava: 20 páginas × 100 = 2.000 registros. Acima disso, a tela deve passar a filtrar no servidor. */
const MAX_PAGINAS = 20

/**
 * Carrega TODAS as páginas de uma lista administrativa (`{[chave]: T[], paginacao}`).
 * As listas de cadastro são pequenas (dezenas de registros) e as telas filtram e contam no cliente,
 * como a listagem de lixeiras da Etapa 21. O isolamento por organização é do servidor.
 */
export async function buscarTodasPaginas<T>(
  caminho: string,
  chave: string,
  parametros: Record<string, string | number | boolean | undefined> = {},
  signal?: AbortSignal,
): Promise<T[]> {
  const todos: T[] = []
  let pagina = 1
  let ultima = 1
  do {
    const resposta = await api.get<Record<string, unknown> & { paginacao: Paginacao }>(
      caminho,
      { ...parametros, pagina, por_pagina: POR_PAGINA },
      signal,
    )
    todos.push(...(resposta[chave] as T[]))
    ultima = resposta.paginacao.ultima_pagina
    pagina += 1
  } while (pagina <= ultima && pagina <= MAX_PAGINAS)
  return todos
}
