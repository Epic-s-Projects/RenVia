import { Navigate, Outlet, useLocation } from 'react-router'
import { RefreshCw, ServerCrash } from 'lucide-react'
import { Simbolo } from '@/components/marca/Marca'
import { Button } from '@/components/ui/button'
import { useSessao } from './sessao'

/**
 * Sem sessão → login (guardando o destino para voltar depois).
 * A decisão vem SEMPRE do servidor (GET /auth/me): recarregar a página não perde a sessão,
 * porque o cookie HttpOnly continua no navegador.
 */
export function RotaProtegida() {
  const sessao = useSessao()
  const location = useLocation()

  if (sessao.isPending) return <AbrindoSessao />

  if (sessao.isError) {
    return (
      <div className="grid min-h-dvh place-items-center bg-verde-900 px-4 text-white">
        <div className="max-w-sm text-center animate-entrada">
          <ServerCrash className="mx-auto size-10 text-roxo-claro" aria-hidden />
          <h1 className="mt-5 text-2xl font-semibold">Servidor indisponível</h1>
          <p className="mt-2 text-sm text-white/70">
            Não foi possível confirmar sua sessão porque a API do RenVia não respondeu.
          </p>
          <Button variant="secondary" className="mt-6" onClick={() => sessao.refetch()} disabled={sessao.isFetching}>
            <RefreshCw className="size-4" />
            {sessao.isFetching ? 'Tentando…' : 'Tentar novamente'}
          </Button>
        </div>
      </div>
    )
  }

  if (!sessao.data) return <Navigate to="/login" replace state={{ de: location }} />

  return <Outlet />
}

/** Tela de abertura enquanto o /auth/me responde (normalmente poucos milissegundos). */
function AbrindoSessao() {
  return (
    <div className="grid min-h-dvh place-items-center bg-verde-900" role="status" aria-label="Verificando sessão">
      <Simbolo decorativo className="h-14 opacity-90 animate-entrada" />
    </div>
  )
}
