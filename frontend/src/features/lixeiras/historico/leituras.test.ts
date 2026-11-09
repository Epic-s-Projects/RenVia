import { describe, expect, it, vi } from 'vitest'
import type { Leitura, ListaLeituras } from '@/api/tipos'
import { leitura } from '@/test/fabricas'
import { HISTORICO_VAZIO, MAX_PAGINAS_LEITURAS, acumularPagina, paginasDeLeituras } from './leituras'
import { type Janela, janelaDoPeriodo } from './periodos'

const JANELA = janelaDoPeriodo('31d', Date.parse('2026-11-09T12:00:00.000Z'))
// Período EFETIVO devolvido pela API (um pouco diferente do pedido, como acontece de verdade).
const EFETIVO = { de: '2026-10-09T12:00:00.200Z', ate: '2026-11-09T12:00:00.200Z' }

function pagina(n: number, ultima: number, leituras: Leitura[], total = 1000): ListaLeituras {
  return { leituras, periodo: EFETIVO, ordem: 'asc', paginacao: { pagina: n, por_pagina: 500, total, ultima_pagina: ultima } }
}

async function coletar(gerador: AsyncGenerator<ListaLeituras>) {
  const paginas: ListaLeituras[] = []
  for await (const p of gerador) paginas.push(p)
  return paginas
}

describe('paginasDeLeituras (carga do período em várias páginas)', () => {
  it('lê da página 1 até a última informada pela API, e para', async () => {
    const buscar = vi.fn(async ({ pagina: n }: { pagina: number }) => pagina(n, 3, [leitura({ id: n })]))
    const paginas = await coletar(paginasDeLeituras(buscar, JANELA))
    expect(paginas.map((p) => p.paginacao.pagina)).toEqual([1, 2, 3])
    expect(buscar).toHaveBeenCalledTimes(3)
  })

  it('a 1ª página usa a janela pedida; as seguintes reutilizam o período EFETIVO da 1ª (a lista não "anda")', async () => {
    const buscar = vi.fn(async (p: { pagina: number; janela: Janela }) => pagina(p.pagina, 3, []))
    await coletar(paginasDeLeituras(buscar, JANELA))
    expect(buscar.mock.calls[0]![0].janela).toEqual(JANELA)
    expect(buscar.mock.calls[1]![0].janela).toEqual(EFETIVO)
    expect(buscar.mock.calls[2]![0].janela).toEqual(EFETIVO)
  })

  it('período sem leituras: uma única requisição', async () => {
    const buscar = vi.fn(async ({ pagina: n }: { pagina: number }) => pagina(n, 1, [], 0))
    const paginas = await coletar(paginasDeLeituras(buscar, JANELA))
    expect(paginas).toHaveLength(1)
    expect(buscar).toHaveBeenCalledTimes(1)
  })

  it('entrega cada página assim que chega (renderização progressiva), sem esperar as demais', async () => {
    const buscar = vi.fn(async ({ pagina: n }: { pagina: number }) => pagina(n, 2, [leitura({ id: n })]))
    const gerador = paginasDeLeituras(buscar, JANELA)
    const primeira = await gerador.next()
    expect(primeira.value?.paginacao.pagina).toBe(1)
    expect(buscar).toHaveBeenCalledTimes(1) // a 2ª ainda não foi pedida
    await gerador.return(undefined)
  })

  it('cancelar (trocar de período) interrompe a carga: nenhuma requisição nova depois do abort', async () => {
    const controle = new AbortController()
    const buscar = vi.fn(async ({ pagina: n, signal }: { pagina: number; signal?: AbortSignal }) => {
      if (signal?.aborted) throw new DOMException('abortado', 'AbortError')
      return pagina(n, 6, [leitura({ id: n })])
    })
    const gerador = paginasDeLeituras(buscar, JANELA, controle.signal)
    await gerador.next()
    controle.abort()
    await expect(gerador.next()).rejects.toMatchObject({ name: 'AbortError' })
    expect(buscar).toHaveBeenCalledTimes(2) // a 2ª foi pedida já abortada e recusou
  })

  it('trava de segurança: nunca passa de MAX_PAGINAS_LEITURAS, mesmo que a API informe mais', async () => {
    const buscar = vi.fn(async ({ pagina: n }: { pagina: number }) => pagina(n, 9999, []))
    const paginas = await coletar(paginasDeLeituras(buscar, JANELA))
    expect(paginas).toHaveLength(MAX_PAGINAS_LEITURAS)
  })
})

describe('acumularPagina (o que o gráfico recebe)', () => {
  it('junta as páginas em ordem cronológica por medido_em, mesmo que cheguem fora de ordem', () => {
    const p1 = pagina(1, 2, [leitura({ id: 1, medido_em: '2026-11-02T10:00:00.000Z' }), leitura({ id: 3, medido_em: '2026-11-02T12:00:00.000Z' })])
    const p2 = pagina(2, 2, [leitura({ id: 2, medido_em: '2026-11-02T11:00:00.000Z', recebido_em: '2026-11-09T00:00:00.000Z' })])
    const acc = acumularPagina(acumularPagina(HISTORICO_VAZIO, p1), p2)
    expect(acc.leituras.map((l) => l.id)).toEqual([1, 2, 3])
  })

  it('guarda o período efetivo da 1ª página e o progresso real (página atual de total de páginas)', () => {
    const acc = acumularPagina(HISTORICO_VAZIO, pagina(1, 6, [leitura({ id: 1 })], 2870))
    expect(acc).toMatchObject({ periodo: EFETIVO, total: 2870, paginaAtual: 1, ultimaPagina: 6 })
  })

  it('não duplica leituras que apareceram em duas páginas', () => {
    const l = leitura({ id: 4 })
    const acc = acumularPagina(acumularPagina(HISTORICO_VAZIO, pagina(1, 2, [l])), pagina(2, 2, [l]))
    expect(acc.leituras).toHaveLength(1)
  })
})
