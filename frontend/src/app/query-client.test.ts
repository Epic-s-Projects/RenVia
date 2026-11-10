import { describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { ErroApi, ErroConexao } from '@/api/cliente'
import { CHAVE_SESSAO } from '@/features/auth/sessao'
import { criarQueryClient } from './query-client'

vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }))

const erro = (status: number, codigo: string, retryAfter: number | null = null) =>
  new ErroApi(status, { codigo, mensagem: 'm', detalhes: {} }, retryAfter)

async function falharConsulta(cliente: ReturnType<typeof criarQueryClient>, e: unknown) {
  await cliente.fetchQuery({ queryKey: ['teste', Math.random()], queryFn: () => Promise.reject(e), retry: false }).catch(() => {})
}

describe('tratamento global de erros', () => {
  it('401 nao_autenticado com sessão: zera a sessão (a RotaProtegida leva ao login) e avisa uma vez', async () => {
    const cliente = criarQueryClient()
    cliente.setQueryData(CHAVE_SESSAO, { id: 1 })
    await falharConsulta(cliente, erro(401, 'nao_autenticado'))
    expect(cliente.getQueryData(CHAVE_SESSAO)).toBeNull()
    expect(toast.info).toHaveBeenCalledTimes(1)
  })

  it('401 sem sessão no cache (tela de login) não dispara aviso de sessão encerrada', async () => {
    const cliente = criarQueryClient()
    await falharConsulta(cliente, erro(401, 'nao_autenticado'))
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('403 mostra aviso e NÃO derruba a sessão', async () => {
    const cliente = criarQueryClient()
    cliente.setQueryData(CHAVE_SESSAO, { id: 1 })
    await falharConsulta(cliente, erro(403, 'acesso_negado'))
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(cliente.getQueryData(CHAVE_SESSAO)).toEqual({ id: 1 })
  })

  // Etapa 24: ponto único do 403 senha_pendente (ex.: um admin redefiniu a senha com a aba aberta).
  it('403 senha_pendente: marca a sessão como "precisa trocar a senha", sem aviso de acesso negado', async () => {
    const cliente = criarQueryClient()
    cliente.setQueryData(CHAVE_SESSAO, { id: 1, papel: 'operador', precisa_trocar_senha: false })
    await falharConsulta(cliente, erro(403, 'senha_pendente'))
    expect(cliente.getQueryData(CHAVE_SESSAO)).toEqual({ id: 1, papel: 'operador', precisa_trocar_senha: true })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('403 senha_pendente também numa AÇÃO (mutação) leva ao primeiro acesso', async () => {
    const cliente = criarQueryClient()
    cliente.setQueryData(CHAVE_SESSAO, { id: 1, precisa_trocar_senha: false })
    await cliente.getMutationCache().build(cliente, { mutationFn: () => Promise.reject(erro(403, 'senha_pendente')) }).execute(undefined).catch(() => {})
    expect(cliente.getQueryData(CHAVE_SESSAO)).toMatchObject({ precisa_trocar_senha: true })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('404 e 422 ficam para a tela: nenhum aviso global', async () => {
    const cliente = criarQueryClient()
    await falharConsulta(cliente, erro(404, 'recurso_nao_encontrado'))
    await falharConsulta(cliente, erro(422, 'validacao_falhou'))
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })
})

describe('política de repetição', () => {
  const retry = criarQueryClient().getDefaultOptions().queries!.retry as (n: number, e: unknown) => boolean
  const espera = criarQueryClient().getDefaultOptions().queries!.retryDelay as (n: number, e: unknown) => number

  it('4xx não repete (404, 403, 422, 401)', () => {
    for (const s of [401, 403, 404, 422]) expect(retry(0, erro(s, 'x'))).toBe(false)
  })

  it('falha de conexão e 5xx repetem até 2 vezes', () => {
    expect(retry(0, new ErroConexao(null))).toBe(true)
    expect(retry(1, new ErroConexao(null))).toBe(true)
    expect(retry(2, new ErroConexao(null))).toBe(false)
    expect(retry(1, erro(500, 'erro_interno'))).toBe(true)
    expect(retry(2, erro(500, 'erro_interno'))).toBe(false)
  })

  it('429 repete uma vez e espera o Retry-After', () => {
    expect(retry(0, erro(429, 'limite_excedido', 30))).toBe(true)
    expect(retry(1, erro(429, 'limite_excedido', 30))).toBe(false)
    expect(espera(0, erro(429, 'limite_excedido', 30))).toBe(30_000)
  })
})
