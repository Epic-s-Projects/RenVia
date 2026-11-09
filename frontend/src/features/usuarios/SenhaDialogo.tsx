import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { UsuarioAdm } from '@/api/tipos'
import { AvisoDeErro, Campo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useRedefinirSenha } from './consulta'
import { validarNovaSenha } from './validacao'

/** Redefinição administrativa (PUT /usuarios/{id}/senha): não pede a senha atual e encerra as outras sessões da pessoa. */
export function SenhaDialogo({ usuario, aoFechar }: { usuario: UsuarioAdm | null; aoFechar: () => void }) {
  return (
    <Dialog open={usuario !== null} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-md">{usuario && <Corpo usuario={usuario} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

function Corpo({ usuario, aoFechar }: { usuario: UsuarioAdm; aoFechar: () => void }) {
  const redefinir = useRedefinirSenha(usuario.id)
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [locais, setLocais] = useState<Record<string, string>>({})

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (redefinir.isPending) return
    const problemas = validarNovaSenha(senha, confirmacao)
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return
    redefinir.mutate(
      { password: senha, password_confirmation: confirmacao },
      {
        onSuccess: () => {
          toast.success(`Senha de ${usuario.name} redefinida.`, { description: 'As outras sessões dela foram encerradas. Passe a nova senha por um canal seguro.' })
          aoFechar()
        },
      },
    )
  }

  const erro = (campo: string) => locais[campo] ?? erroDoCampo(redefinir.erro, campo)

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>Redefinir senha de {usuario.name}</DialogTitle>
        <DialogDescription>Não há recuperação por e-mail: o administrador define uma nova senha e a repassa. A pessoa é desconectada dos outros navegadores.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={redefinir.erro} extras={camposSemLugar(redefinir.erro, ['password', 'password_confirmation'])} />
        <Campo rotulo="Nova senha" obrigatorio erro={erro('password')} dica="Mínimo de 8 caracteres.">
          {(p) => <Input {...p} type="password" autoComplete="new-password" autoFocus value={senha} onChange={(e) => setSenha(e.target.value)} className="h-10 bg-white" />}
        </Campo>
        <Campo rotulo="Confirmar nova senha" obrigatorio erro={erro('password_confirmation')}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} className="h-10 bg-white" />}
        </Campo>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={redefinir.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={redefinir.isPending}>
          {redefinir.isPending ? 'Salvando…' : 'Redefinir senha'}
        </Button>
      </DialogFooter>
    </form>
  )
}
