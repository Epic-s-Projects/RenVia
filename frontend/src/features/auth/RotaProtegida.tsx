import { useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { RefreshCw, ServerCrash } from 'lucide-react'
import { Simbolo } from '@/components/marca/Marca'
import { Button } from '@/components/ui/button'
import { CHAVE_SAIDA_EXPLICITA, useSessao } from './sessao'

/**
 * Sem sessão → login.
 * A decisão vem SEMPRE do servidor (GET /auth/me): recarregar a página não perde a sessão,
 * porque o cookie HttpOnly continua no navegador.
 *
 * Destino de retorno (`state`), decidido em `retorno.ts`:
 * - Quem ABRIU uma URL protegida sem sessão (link, favorito): guarda a página para voltar a ela.
 * - Sessão que EXPIROU com a pessoa dentro: guarda a página E de quem era a sessão (`usuarioId`), para
 *   que só a mesma conta volte a ela. Outra conta que entre no mesmo navegador nunca herda a página.
 * - Logout EXPLÍCITO: não guarda nada. A pessoa saiu de propósito, e a página da conta que saiu não é
 *   destino de ninguém (este era o bug: o login seguinte abria `/usuarios` para um operador).
 */
export function RotaProtegida() {
  const sessao = useSessao()
  const location = useLocation()
  const cliente = useQueryClient()
  // Quem estava logado por último neste layout (para saber de quem era a sessão que acabou). É estado,
  // não ref: ajustar o estado durante a renderização é o padrão do React para "derivar do que mudou".
  const [ultimoUsuarioId, setUltimoUsuarioId] = useState<number | undefined>(undefined)
  if (sessao.data && sessao.data.id !== ultimoUsuarioId) setUltimoUsuarioId(sessao.data.id)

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

  if (!sessao.data) {
    const saiuDeProposito = cliente.getQueryData(CHAVE_SAIDA_EXPLICITA) === true
    const retorno = saiuDeProposito
      ? null
      : { de: { pathname: location.pathname, search: location.search }, usuarioId: ultimoUsuarioId }
    return <Navigate to="/login" replace state={retorno} />
  }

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
