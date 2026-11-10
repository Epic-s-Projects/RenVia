import { Link, Navigate, Outlet } from 'react-router'
import { Landmark } from 'lucide-react'
import { Moldura } from '@/components/dominio/Moldura'
import { Button } from '@/components/ui/button'
import { inicioDoPapel, podeVerOperacao } from './permissoes'
import { useUsuario } from './sessao'

/**
 * Guardas de rota da Etapa 24. Todas vivem DENTRO da RotaProtegida (há sessão). Elas decidem o que
 * MONTAR: uma tela barrada nunca é montada, então nenhuma consulta dela é disparada. A autorização
 * real continua no servidor (403 `senha_pendente`, 403 `acesso_negado`).
 */

/** Conta com a senha temporária: só a tela "Crie sua senha pessoal" (nem o shell é montado). */
export function ExigeSenhaDefinida() {
  const usuario = useUsuario()
  if (usuario.precisa_trocar_senha) return <Navigate to="/primeiro-acesso" replace />
  return <Outlet />
}

/** O inverso: a tela de primeiro acesso só existe enquanto há pendência. */
export function SomenteComSenhaPendente() {
  const usuario = useUsuario()
  if (!usuario.precisa_trocar_senha) return <Navigate to={inicioDoPapel(usuario.papel)} replace />
  return <Outlet />
}

/** "/" leva à tela inicial do papel: organizações (superadmin) ou lixeiras (admin e operador). */
export function InicioDoPapel() {
  return <Navigate to={inicioDoPapel(useUsuario().papel)} replace />
}

/**
 * Área OPERACIONAL (lixeiras, alertas, dispositivos, usuários): admin e operador. O superadmin que
 * digita a URL vê uma explicação, e a tela pedida NÃO é montada (nenhuma consulta operacional sai).
 */
export function SomenteOrganizacional() {
  const usuario = useUsuario()
  if (podeVerOperacao(usuario.papel)) return <Outlet />
  return <AcessoInstitucionalNegado />
}

export function AcessoInstitucionalNegado() {
  return (
    <Moldura
      icone={<Landmark className="size-7" />}
      titulo="Área das organizações"
      texto="Como superadmin, você administra o cadastro institucional das organizações e designa o administrador inicial de cada uma. Lixeiras, alertas, dispositivos, coletas e usuários pertencem às próprias organizações e não ficam visíveis para você."
      acao={
        <Button asChild variant="outline">
          <Link to="/organizacoes">Ir para Organizações</Link>
        </Button>
      }
    />
  )
}
