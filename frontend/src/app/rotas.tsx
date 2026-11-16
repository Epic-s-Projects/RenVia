import type { ComponentType } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { AppShell } from '@/components/layout/AppShell'
import { PaginaNaoEncontrada } from '@/components/layout/PaginaNaoEncontrada'
import { ExigeSenhaDefinida, InicioDoPapel, SomenteComSenhaPendente, SomenteOrganizacional } from '@/features/auth/guardas'
import { RotaProtegida } from '@/features/auth/RotaProtegida'

/**
 * Rotas. Tudo sob RotaProtegida exige sessão; o shell (AppShell) envolve as telas autenticadas.
 * Cada tela é um chunk separado (`lazy` do React Router): o login não baixa o código das listagens,
 * e o Recharts só chega junto com o detalhe da lixeira.
 *
 * Etapa 24, guardas (decidem o que MONTAR; a autorização real é do servidor):
 * - senha temporária pendente → só /primeiro-acesso, sem o shell (ExigeSenhaDefinida);
 * - "/" → tela inicial do papel (organizações para o superadmin, lixeiras para os demais);
 * - área OPERACIONAL e de usuários → SomenteOrganizacional: o superadmin vê uma explicação e a tela
 *   pedida não é montada (nenhuma consulta operacional sai);
 * - organizações → ExigePapel dentro da própria tela (só o superadmin).
 */
const tela = (carregar: () => Promise<{ Component: ComponentType }>) => ({ lazy: carregar })

/** A árvore de rotas, exportada para os testes montarem o MESMO roteador em memória. */
export const ROTAS: RouteObject[] = [
  { path: '/login', lazy: async () => ({ Component: (await import('@/features/auth/LoginPage')).LoginPage }) },
  {
    element: <RotaProtegida />,
    children: [
      {
        element: <SomenteComSenhaPendente />,
        children: [{ path: 'primeiro-acesso', ...tela(async () => ({ Component: (await import('@/features/auth/PrimeiroAcessoPage')).PrimeiroAcessoPage })) }],
      },
      {
        element: <ExigeSenhaDefinida />,
        children: [
          {
            element: <AppShell />,
            children: [
              { index: true, element: <InicioDoPapel /> },
              { path: 'minha-senha', ...tela(async () => ({ Component: (await import('@/features/auth/MinhaSenhaPage')).MinhaSenhaPage })) },
              { path: 'organizacoes', ...tela(async () => ({ Component: (await import('@/features/organizacoes/OrganizacoesPage')).OrganizacoesPage })) },
              {
                element: <SomenteOrganizacional />,
                children: [
                  { path: 'lixeiras', ...tela(async () => ({ Component: (await import('@/features/lixeiras/LixeirasPage')).LixeirasPage })) },
                  { path: 'lixeiras/:id', ...tela(async () => ({ Component: (await import('@/features/lixeiras/detalhe/DetalheLixeiraPage')).DetalheLixeiraPage })) },
                  { path: 'dispositivos', ...tela(async () => ({ Component: (await import('@/features/dispositivos/DispositivosPage')).DispositivosPage })) },
                  { path: 'usuarios', ...tela(async () => ({ Component: (await import('@/features/usuarios/UsuariosPage')).UsuariosPage })) },
                  { path: 'simulacao', ...tela(async () => ({ Component: (await import('@/features/simulacao/SimulacaoPage')).SimulacaoPage })) },
                  { path: 'alertas', ...tela(async () => ({ Component: (await import('@/features/alertas/AlertasPage')).AlertasPage })) },
                  // Etapa 25: o Leaflet só é baixado aqui (chunk próprio), nunca no pacote inicial.
                  { path: 'mapa', ...tela(async () => ({ Component: (await import('@/features/mapa/MapaPage')).MapaPage })) },
                ],
              },
              { path: '*', element: <PaginaNaoEncontrada /> },
            ],
          },
        ],
      },
    ],
  },
]

export const rotas = createBrowserRouter(ROTAS)
