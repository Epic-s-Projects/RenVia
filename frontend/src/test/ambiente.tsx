import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'

/** Renderiza com tudo que as telas esperam: cache de consultas (sem repetição), rotas e tooltips. */
export function renderizar(elemento: ReactElement, rota = '/') {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } } })
  const resultado = render(
    <QueryClientProvider client={cliente}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[rota]}>{elemento}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { ...resultado, cliente }
}

export interface RequisicaoVista {
  metodo: string
  url: string
  corpo: unknown
}

type Manipulador = (req: RequisicaoVista) => Response | Promise<Response> | undefined

/**
 * Substitui o `fetch` por um roteador de respostas simuladas. Nenhuma requisição sai da máquina,
 * então nenhum teste toca o banco `renvia`. Devolve o registro das requisições feitas.
 */
export function simularRede(manipuladores: Manipulador[]) {
  const vistas: RequisicaoVista[] = []
  const f = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const req: RequisicaoVista = {
      metodo: (init?.method ?? 'GET').toUpperCase(),
      url: String(entrada),
      corpo: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    vistas.push(req)
    for (const m of manipuladores) {
      const r = await m(req)
      if (r) return r
    }
    return new Response(JSON.stringify({ erro: { codigo: 'sem_simulacao', mensagem: req.url, detalhes: {} } }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', f)
  return vistas
}
