import { useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import { AvisoDeErro, Campo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTrocaDaPropriaSenha, validarSenhaPropria } from './senhaPropria'

const CAMPOS = ['senha_atual', 'password', 'password_confirmation'] as const

/**
 * Formulário da PRÓPRIA senha (Etapa 24), usado no primeiro acesso e na troca voluntária.
 * As senhas vivem só no estado deste componente: não vão a cache, storage nem URL, e somem quando ele
 * é desmontado (ao concluir, a tela muda).
 */
export function FormularioSenhaPropria({
  modo,
  aoConcluir,
  rotuloEnviar,
}: {
  modo: 'primeiro_acesso' | 'voluntaria'
  aoConcluir: () => void
  rotuloEnviar: string
}) {
  const troca = useTrocaDaPropriaSenha()
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [locais, setLocais] = useState<Record<string, string>>({})

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (troca.pendente) return
    const problemas = validarSenhaPropria({ atual, nova, confirmacao })
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return
    const ok = await troca.trocar({ senha_atual: atual, password: nova, password_confirmation: confirmacao })
    if (ok) {
      setAtual('')
      setNova('')
      setConfirmacao('')
      aoConcluir()
    }
  }

  // A senha atual errada: mensagem própria, sem repetir o texto do servidor (que é técnico).
  const erroAtual = erroDoCampo(troca.erro, 'senha_atual')
    ? modo === 'primeiro_acesso'
      ? 'A senha temporária não confere. Use exatamente a que você recebeu.'
      : 'A senha atual não confere.'
    : undefined
  const erro = (campo: string) => locais[campo] ?? (campo === 'senha_atual' ? erroAtual : erroDoCampo(troca.erro, campo))
  const tipo = mostrar ? 'text' : 'password'

  return (
    <form noValidate onSubmit={(e) => void enviar(e)} className="space-y-5">
      <AvisoDeErro erro={troca.erro?.classe === 'validacao' ? null : troca.erro} extras={camposSemLugar(troca.erro, CAMPOS)} />

      <Campo
        rotulo={modo === 'primeiro_acesso' ? 'Senha temporária' : 'Senha atual'}
        obrigatorio
        erro={erro('senha_atual')}
        dica={modo === 'primeiro_acesso' ? 'A que você recebeu de quem criou (ou redefiniu) a sua conta.' : undefined}
      >
        {(p) => <Input {...p} type={tipo} autoComplete="current-password" autoFocus value={atual} onChange={(e) => setAtual(e.target.value)} className="h-11 bg-white" />}
      </Campo>

      <Campo rotulo="Nova senha" obrigatorio erro={erro('password')} dica="Mínimo de 8 caracteres, diferente da atual. Só você vai conhecê-la.">
        {(p) => (
          <div className="relative">
            <Input {...p} type={tipo} autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} className="h-11 bg-white pr-11" />
            <button
              type="button"
              onClick={() => setMostrar((m) => !m)}
              aria-label={mostrar ? 'Ocultar senhas' : 'Mostrar senhas'}
              aria-pressed={mostrar}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-verde-900 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {mostrar ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        )}
      </Campo>

      <Campo rotulo="Confirmar nova senha" obrigatorio erro={erro('password_confirmation')}>
        {(p) => <Input {...p} type={tipo} autoComplete="new-password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} className="h-11 bg-white" />}
      </Campo>

      <Button type="submit" variant="cta" disabled={troca.pendente} className="h-11 w-full text-[15px]">
        {troca.pendente ? 'Salvando…' : rotuloEnviar}
      </Button>
    </form>
  )
}
