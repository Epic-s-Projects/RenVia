import { createBrowserRouter, Navigate } from 'react-router'
import { AppShell } from '@/components/layout/AppShell'
import { PaginaNaoEncontrada } from '@/components/layout/PaginaNaoEncontrada'
import { RotaProtegida } from '@/features/auth/RotaProtegida'

/**
 * Rotas. Tudo sob RotaProtegida exige sessão; o shell (AppShell) envolve as telas autenticadas.
 * Cada tela é um chunk separado (`lazy` do React Router): o login não baixa o código das listagens,
 * e o Recharts só chega junto com o detalhe da lixeira.
 * Próximas etapas entram como filhas do AppShell (ex.: lixeiras/:id, alertas, dispositivos…),
 * e o item correspondente em components/layout/navegacao.ts passa a `disponivel: true`.
 */
export const rotas = createBrowserRouter([
  { path: '/login', lazy: async () => ({ Component: (await import('@/features/auth/LoginPage')).LoginPage }) },
  {
    element: <RotaProtegida />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Navigate to="/lixeiras" replace /> },
          { path: 'lixeiras', lazy: async () => ({ Component: (await import('@/features/lixeiras/LixeirasPage')).LixeirasPage }) },
          {
            path: 'lixeiras/:id',
            lazy: async () => ({ Component: (await import('@/features/lixeiras/detalhe/DetalheLixeiraPage')).DetalheLixeiraPage }),
          },
          { path: 'dispositivos', lazy: async () => ({ Component: (await import('@/features/dispositivos/DispositivosPage')).DispositivosPage }) },
          { path: 'usuarios', lazy: async () => ({ Component: (await import('@/features/usuarios/UsuariosPage')).UsuariosPage }) },
          { path: 'organizacoes', lazy: async () => ({ Component: (await import('@/features/organizacoes/OrganizacoesPage')).OrganizacoesPage }) },
          { path: 'alertas', lazy: async () => ({ Component: (await import('@/features/alertas/AlertasPage')).AlertasPage }) },
          { path: '*', element: <PaginaNaoEncontrada /> },
        ],
      },
    ],
  },
])
