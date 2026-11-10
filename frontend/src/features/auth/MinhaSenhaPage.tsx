import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { CabecalhoPagina } from '@/components/dominio/admin'
import { useTituloPagina } from '@/lib/titulo'
import { FormularioSenhaPropria } from './FormularioSenhaPropria'
import { inicioDoPapel } from './permissoes'
import { useUsuario } from './sessao'

/** Troca VOLUNTÁRIA da própria senha (PUT /auth/senha), para qualquer papel com a senha já definida. */
export function MinhaSenhaPage() {
  useTituloPagina('Alterar minha senha')
  const usuario = useUsuario()
  const navigate = useNavigate()

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Alterar minha senha"
        descricao="Informe a senha atual e escolha uma nova. As suas outras sessões (outros navegadores) são encerradas; esta continua."
      />
      <div className="max-w-md rounded-xl border border-border bg-card p-5 sm:p-6">
        <FormularioSenhaPropria
          modo="voluntaria"
          rotuloEnviar="Alterar senha"
          aoConcluir={() => {
            toast.success('Senha alterada.', { description: 'As suas outras sessões foram encerradas.' })
            navigate(inicioDoPapel(usuario.papel))
          }}
        />
      </div>
    </div>
  )
}
