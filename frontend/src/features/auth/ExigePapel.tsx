import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ShieldAlert } from 'lucide-react'
import { Moldura } from '@/components/dominio/Moldura'
import { Button } from '@/components/ui/button'
import type { Papel } from '@/api/tipos'
import { inicioDoPapel } from './permissoes'
import { useUsuario } from './sessao'

/**
 * Protege uma tela pelo papel. Quem digita a URL à mão vê uma explicação em vez de uma tela que
 * só devolveria 403, e o conteúdo (com as consultas dele) não é montado. (A navegação já nem mostra o item.)
 */
export function ExigePapel({ permite, children }: { permite: (papel: Papel) => boolean; children: ReactNode }) {
  const usuario = useUsuario()
  if (permite(usuario.papel)) return <>{children}</>
  return (
    <Moldura
      icone={<ShieldAlert className="size-7" />}
      titulo="Você não tem acesso a esta tela"
      texto="O seu papel não permite administrar este cadastro. Fale com o administrador da sua organização."
      acao={
        <Button asChild variant="outline">
          <Link to={inicioDoPapel(usuario.papel)}>Voltar ao início</Link>
        </Button>
      }
    />
  )
}
