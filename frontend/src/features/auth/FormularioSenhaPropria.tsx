import { useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import { AvisoDeErro, Campo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTrocaDaPropriaSenha, validarPrimeiroAcesso, validarSenhaPropria } from './senhaPropria'

const CAMPOS = ['senha_atual', 'password', 'password_confirmation'] as const
const CAMPOS_PRIMEIRO_ACESSO = ['password', 'password_confirmation'] as const

/**
 * Formulário da PRÓPRIA senha, usado no primeiro acesso e na troca voluntária.
 *
 * - `primeiro_acesso` (Etapa 27): SÓ nova senha e confirmação. A temporária já foi conferida no login;
 *   o servidor identifica a conta pela sessão.
 * - `voluntaria`: pede também a senha atual.
 *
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
  const troca = useTrocaDaPropriaSenha(modo)
  const primeiroAcesso = modo === 'primeiro_acesso'
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [locais, setLocais] = useState<Record<string, string>>({})

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (troca.pendente) return
    const problemas = primeiroAcesso ? validarPrimeiroAcesso({ nova, confirmacao }) : validarSenhaPropria({ atual, nova, confirmacao })
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return
    const ok = await troca.trocar(primeiroAcesso ? { password: nova, password_confirmation: confirmacao } : { senha_atual: atual, password: nova, password_confirmation: confirmacao })
    if (ok) {
      setAtual('')
      setNova('')
      setConfirmacao('')
      aoConcluir()
    }
  }

  // A senha atual errada (só na troca voluntária): mensagem própria, sem repetir o texto técnico do servidor.
  const erroAtual = !primeiroAcesso && erroDoCampo(troca.erro, 'senha_atual') ? 'A senha atual não confere.' : undefined
  const erro = (campo: string) => locais[campo] ?? (campo === 'senha_atual' ? erroAtual : erroDoCampo(troca.erro, campo))
  const tipo = mostrar ? 'text' : 'password'

  return (
    <form noValidate onSubmit={(e) => void enviar(e)} className="space-y-5">
      <AvisoDeErro erro={troca.erro?.classe === 'validacao' ? null : troca.erro} extras={camposSemLugar(troca.erro, primeiroAcesso ? CAMPOS_PRIMEIRO_ACESSO : CAMPOS)} />

      {!primeiroAcesso && (
        <Campo rotulo="Senha atual" obrigatorio erro={erro('senha_atual')}>
          {(p) => <Input {...p} type={tipo} autoComplete="current-password" autoFocus value={atual} onChange={(e) => setAtual(e.target.value)} className="h-11 bg-campo" />}
        </Campo>
      )}

      <Campo rotulo="Nova senha" obrigatorio erro={erro('password')} dica={primeiroAcesso ? 'Mínimo de 8 caracteres e diferente da senha temporária. Só você vai conhecê-la.' : 'Mínimo de 8 caracteres, diferente da atual. Só você vai conhecê-la.'}>
        {(p) => (
          <div className="relative">
            <Input {...p} type={tipo} autoComplete="new-password" autoFocus={primeiroAcesso} value={nova} onChange={(e) => setNova(e.target.value)} className="h-11 bg-campo pr-11" />
            <button
              type="button"
              onClick={() => setMostrar((m) => !m)}
              aria-label={mostrar ? 'Ocultar senhas' : 'Mostrar senhas'}
              aria-pressed={mostrar}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-forte focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {mostrar ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        )}
      </Campo>

      <Campo rotulo="Confirmar nova senha" obrigatorio erro={erro('password_confirmation')}>
        {(p) => <Input {...p} type={tipo} autoComplete="new-password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} className="h-11 bg-campo" />}
      </Campo>

      <Button type="submit" variant="cta" disabled={troca.pendente} className="h-11 w-full text-[15px]">
        {troca.pendente ? 'Salvando…' : rotuloEnviar}
      </Button>
    </form>
  )
}
