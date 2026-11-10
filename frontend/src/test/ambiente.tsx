import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import type { Usuario } from '@/api/tipos'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CHAVE_SESSAO } from '@/features/auth/sessao'

/** Renderiza com tudo que as telas esperam: cache de consultas (sem repetição), rotas e tooltips. */
export function renderizar(elemento: ReactElement, rota = '/', opcoes: { usuario?: Usuario } = {}) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } } })
  // Sessão pronta no cache (como dentro da RotaProtegida): useUsuario() funciona sem chamar /auth/me.
  if (opcoes.usuario) cliente.setQueryData(CHAVE_SESSAO, opcoes.usuario)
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

const FHO = { id: 1, nome: 'FHO' }

/**
 * Usuários de teste por papel, com a senha já definida. `organizacao: null` do superadmin não é erro:
 * desde a Etapa 24 ele é administrador institucional (não vê dados operacionais de ninguém).
 */
export const USUARIOS: Record<'superadmin' | 'admin' | 'operador', Usuario> = {
  superadmin: { id: 1, name: 'Super', email: 'super@x', papel: 'superadmin', precisa_trocar_senha: false, organizacao: null },
  admin: { id: 2, name: 'Admin FHO', email: 'admin@x', papel: 'admin', precisa_trocar_senha: false, organizacao: FHO },
  operador: { id: 3, name: 'Operador FHO', email: 'op@x', papel: 'operador', precisa_trocar_senha: false, organizacao: FHO },
}
