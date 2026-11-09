import { describe, expect, it, vi } from 'vitest'
import { erroApi, resposta } from '@/test/fabricas'
import { ErroApi, ErroConexao, api } from './cliente'

function simularFetch(...respostas: Array<Response | Error>) {
  const f = vi.fn()
  respostas.forEach((r) => (r instanceof Response ? f.mockResolvedValueOnce(r) : f.mockRejectedValueOnce(r)))
  vi.stubGlobal('fetch', f)
  return f
}

describe('cliente HTTP: erros decididos por status e código', () => {
  it('401 nao_autenticado vira ErroApi com status e código', async () => {
    simularFetch(erroApi(401, 'nao_autenticado'))
    await expect(api.get('/api/v1/lixeiras')).rejects.toMatchObject({ status: 401, codigo: 'nao_autenticado' })
  })

  it('403 acesso_negado', async () => {
    simularFetch(erroApi(403, 'acesso_negado'))
    await expect(api.get('/x')).rejects.toMatchObject({ status: 403, codigo: 'acesso_negado' })
  })

  it('404 recurso_nao_encontrado', async () => {
    simularFetch(erroApi(404, 'recurso_nao_encontrado'))
    await expect(api.get('/x')).rejects.toMatchObject({ status: 404, codigo: 'recurso_nao_encontrado' })
  })

  it('422 expõe as mensagens por campo', async () => {
    simularFetch(erroApi(422, 'validacao_falhou', 'inválido', { ocorrida_em: ['fora da janela'] }))
    const erro = await api.get('/x').catch((e: unknown) => e)
    expect(erro).toBeInstanceOf(ErroApi)
    expect((erro as ErroApi).errosDoCampo('ocorrida_em')).toEqual(['fora da janela'])
    expect((erro as ErroApi).errosDoCampo('outro')).toEqual([])
  })

  it('429 lê o Retry-After', async () => {
    simularFetch(resposta(429, { erro: { codigo: 'limite_excedido', mensagem: 'm', detalhes: {} } }, { 'Retry-After': '42' }))
    await expect(api.get('/x')).rejects.toMatchObject({ status: 429, codigo: 'limite_excedido', retryAfter: 42 })
  })

  it('resposta sem o formato único (proxy sem backend) vira ErroConexao', async () => {
    simularFetch(new Response('Bad Gateway', { status: 502 }))
    await expect(api.get('/x')).rejects.toBeInstanceOf(ErroConexao)
  })

  it('falha de rede vira ErroConexao; cancelamento continua sendo AbortError', async () => {
    simularFetch(new TypeError('Failed to fetch'))
    await expect(api.get('/x')).rejects.toBeInstanceOf(ErroConexao)
    simularFetch(new DOMException('abortado', 'AbortError'))
    await expect(api.get('/x')).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('cliente HTTP: CSRF', () => {
  it('copia o cookie XSRF-TOKEN para X-XSRF-TOKEN nos POST', async () => {
    document.cookie = 'XSRF-TOKEN=abc%3D123; path=/'
    const f = simularFetch(resposta(200, { ok: true }))
    await api.post('/x', { a: 1 })
    const cabecalhos = f.mock.calls[0]![1].headers as Record<string, string>
    expect(cabecalhos['X-XSRF-TOKEN']).toBe('abc=123')
  })

  it('GET não envia X-XSRF-TOKEN', async () => {
    document.cookie = 'XSRF-TOKEN=abc; path=/'
    const f = simularFetch(resposta(200, {}))
    await api.get('/x')
    expect((f.mock.calls[0]![1].headers as Record<string, string>)['X-XSRF-TOKEN']).toBeUndefined()
  })

  it('419: renova o CSRF e repete UMA vez, com sucesso', async () => {
    document.cookie = 'XSRF-TOKEN=velho; path=/'
    const f = simularFetch(erroApi(419, 'csrf_invalido'), new Response(null, { status: 204 }), resposta(200, { ok: 1 }))
    await expect(api.post('/x')).resolves.toEqual({ ok: 1 })
    expect(f).toHaveBeenCalledTimes(3) // POST 419 → GET /sanctum/csrf-cookie → POST
    expect(f.mock.calls[1]![0]).toBe('/sanctum/csrf-cookie')
  })

  it('419 de novo: NÃO entra em laço, desiste depois de uma repetição', async () => {
    document.cookie = 'XSRF-TOKEN=velho; path=/'
    const f = simularFetch(erroApi(419, 'csrf_invalido'), new Response(null, { status: 204 }), erroApi(419, 'csrf_invalido'))
    await expect(api.post('/x')).rejects.toMatchObject({ status: 419, codigo: 'csrf_invalido' })
    expect(f).toHaveBeenCalledTimes(3)
  })
})

describe('cliente HTTP: status de sucesso', () => {
  it('postCompleto distingue 201 (novo) de 200 (já existia)', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularFetch(resposta(201, { coleta: { id: 1 } }), resposta(200, { coleta: { id: 1 } }))
    expect((await api.postCompleto('/x')).status).toBe(201)
    expect((await api.postCompleto('/x')).status).toBe(200)
  })
})
