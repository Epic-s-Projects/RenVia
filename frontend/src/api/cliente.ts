import type { CorpoErro } from './tipos'

/**
 * Cliente HTTP único do RenVia.
 *
 * - Mesma origem: o Vite faz proxy de /api e /sanctum para o Laravel (vite.config.ts), então o
 *   navegador nunca fala com outro host e a armadilha localhost × 127.0.0.1 (CLAUDE.md §9.1) não
 *   existe. Por isso `credentials: 'same-origin'` basta, sem CORS.
 * - Sessão por cookie HttpOnly (Sanctum SPA). Nada é guardado em localStorage/sessionStorage.
 * - CSRF: em requisições que alteram estado, o valor do cookie XSRF-TOKEN vai no cabeçalho
 *   X-XSRF-TOKEN. Um 419 busca um cookie novo e repete a requisição UMA vez.
 * - Toda falha vira ErroApi (resposta no formato único) ou ErroConexao (sem resposta utilizável).
 *   As telas decidem por `status` e `codigo`, nunca pela `mensagem` (contrato-usuarios §3).
 */

export class ErroApi extends Error {
  readonly status: number
  readonly codigo: string
  readonly detalhes: Record<string, unknown>
  /** Segundos do cabeçalho Retry-After (429), quando houver. */
  readonly retryAfter: number | null

  constructor(status: number, corpo: CorpoErro['erro'], retryAfter: number | null) {
    super(corpo.mensagem)
    this.name = 'ErroApi'
    this.status = status
    this.codigo = corpo.codigo
    this.detalhes = corpo.detalhes ?? {}
    this.retryAfter = retryAfter
  }

  /** Mensagens por campo de um 422 (`detalhes: {campo: [mensagens]}`). */
  errosDoCampo(campo: string): string[] {
    const valor = this.detalhes[campo]
    return Array.isArray(valor) ? valor.filter((m): m is string => typeof m === 'string') : []
  }
}

/** Servidor inacessível, proxy sem backend (502/504) ou resposta que não é JSON. */
export class ErroConexao extends Error {
  readonly status: number | null

  constructor(status: number | null) {
    super('Não foi possível falar com o servidor do RenVia.')
    this.name = 'ErroConexao'
    this.status = status
  }
}

export function ehErroApi(erro: unknown, status?: number, codigo?: string): erro is ErroApi {
  return (
    erro instanceof ErroApi &&
    (status === undefined || erro.status === status) &&
    (codigo === undefined || erro.codigo === codigo)
  )
}

export function lerCookie(nome: string): string | null {
  const par = document.cookie.split('; ').find((c) => c.startsWith(`${nome}=`))
  return par ? decodeURIComponent(par.slice(nome.length + 1)) : null
}

/** GET /sanctum/csrf-cookie: grava o cookie XSRF-TOKEN. Antes do login, e de novo após logout ou 419. */
export async function renovarCsrf(): Promise<void> {
  let resposta: Response
  try {
    resposta = await fetch('/sanctum/csrf-cookie', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new ErroConexao(null)
  }
  if (!resposta.ok) throw new ErroConexao(resposta.status)
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH'
type Parametros = Record<string, string | number | boolean | undefined>

interface Opcoes {
  corpo?: unknown
  parametros?: Parametros
  signal?: AbortSignal
}

function montarUrl(caminho: string, parametros?: Parametros): string {
  if (!parametros) return caminho
  const busca = new URLSearchParams()
  for (const [chave, valor] of Object.entries(parametros)) {
    if (valor !== undefined) busca.set(chave, String(valor))
  }
  const texto = busca.toString()
  return texto ? `${caminho}?${texto}` : caminho
}

export interface RespostaHttp<T> {
  dados: T
  /** Status HTTP de sucesso. Importa quando o contrato distingue 200 de 201 (ex.: coleta duplicada). */
  status: number
}

async function requisitar<T>(metodo: Metodo, caminho: string, opcoes: Opcoes = {}): Promise<T> {
  return (await requisitarCompleto<T>(metodo, caminho, opcoes)).dados
}

async function requisitarCompleto<T>(
  metodo: Metodo,
  caminho: string,
  opcoes: Opcoes = {},
  repetida = false,
): Promise<RespostaHttp<T>> {
  const alteraEstado = metodo !== 'GET'
  // Sem o cookie ainda (primeiro POST da sessão, ou antes do login), busca-o: sem o cabeçalho o Laravel responderia 419.
  if (alteraEstado && lerCookie('XSRF-TOKEN') === null) await renovarCsrf()

  const cabecalhos: Record<string, string> = { Accept: 'application/json' }
  if (opcoes.corpo !== undefined) cabecalhos['Content-Type'] = 'application/json'
  if (alteraEstado) {
    const token = lerCookie('XSRF-TOKEN')
    if (token) cabecalhos['X-XSRF-TOKEN'] = token
  }

  let resposta: Response
  try {
    resposta = await fetch(montarUrl(caminho, opcoes.parametros), {
      method: metodo,
      credentials: 'same-origin',
      headers: cabecalhos,
      body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
      signal: opcoes.signal,
    })
  } catch (erro) {
    // Consulta cancelada pelo TanStack (troca de período, desmontagem): não é falha de conexão.
    if (erro instanceof DOMException && erro.name === 'AbortError') throw erro
    throw new ErroConexao(null)
  }

  if (resposta.status === 204) return { dados: undefined as T, status: 204 }

  const corpo: unknown = await resposta.json().catch(() => null)

  if (resposta.ok) {
    if (corpo === null) throw new ErroConexao(resposta.status)
    return { dados: corpo as T, status: resposta.status }
  }

  if (!corpo || typeof corpo !== 'object' || !('erro' in corpo)) {
    // Erro sem o formato único: típico do proxy do Vite com o Laravel desligado (502/504/500 vazio).
    throw new ErroConexao(resposta.status)
  }

  const retry = resposta.headers.get('Retry-After')
  const erro = new ErroApi(resposta.status, (corpo as CorpoErro).erro, retry ? Number.parseInt(retry, 10) || null : null)

  // 419: token CSRF ausente ou expirado. Renova e repete uma única vez (contrato-usuarios §3).
  if (erro.status === 419 && !repetida) {
    await renovarCsrf()
    return requisitarCompleto<T>(metodo, caminho, opcoes, true)
  }

  throw erro
}

export const api = {
  get: <T>(caminho: string, parametros?: Parametros, signal?: AbortSignal) =>
    requisitar<T>('GET', caminho, { parametros, signal }),
  post: <T>(caminho: string, corpo?: unknown) => requisitar<T>('POST', caminho, { corpo }),
  /** POST que devolve também o status HTTP (200 × 201). */
  postCompleto: <T>(caminho: string, corpo?: unknown) => requisitarCompleto<T>('POST', caminho, { corpo }),
  patch: <T>(caminho: string, corpo: unknown) => requisitar<T>('PATCH', caminho, { corpo }),
  put: <T>(caminho: string, corpo: unknown) => requisitar<T>('PUT', caminho, { corpo }),
}
