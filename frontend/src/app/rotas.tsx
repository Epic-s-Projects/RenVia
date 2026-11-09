import { createBrowserRouter, Navigate } from 'react-router'
import { AppShell } from '@/components/layout/AppShell'
import { PaginaNaoEncontrada } from '@/components/layout/PaginaNaoEncontrada'
import { LoginPage } from '@/features/auth/LoginPage'
import { RotaProtegida } from '@/features/auth/RotaProtegida'
import { LixeirasPage } from '@/features/lixeiras/LixeirasPage'

/**
 * Rotas. Tudo sob RotaProtegida exige sessão; o shell (AppShell) envolve as telas autenticadas.
 * Próximas etapas entram como filhas do AppShell (ex.: lixeiras/:id, alertas, dispositivos…),
 * e o item correspondente em components/layout/navegacao.ts passa a `disponivel: true`.
 */
export const rotas = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RotaProtegida />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Navigate to="/lixeiras" replace /> },
          { path: 'lixeiras', element: <LixeirasPage /> },
          { path: '*', element: <PaginaNaoEncontrada /> },
        ],
      },
    ],
  },
])
