import { useId, useState, type ReactNode } from 'react'
import type { ErroDescrito } from '@/api/erros'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AvisoDeErro } from './Campo'

/**
 * Confirmação de ação com consequência. A proporção é decidida por quem chama:
 *  - `perigo`: botão vermelho (rotacionar token, desativar organização…);
 *  - `digitar`: exige digitar um texto (o nome do recurso) para habilitar o botão — só para o que tem
 *    efeito em cascata (desativar organização).
 * O diálogo fica aberto enquanto a requisição roda e mostra a falha NELE (409, 403, 404…).
 */
export function ConfirmarDialogo({
  aberto,
  aoFechar,
  titulo,
  descricao,
  children,
  rotuloConfirmar,
  perigo = false,
  digitar,
  pendente = false,
  erro = null,
  aoConfirmar,
}: {
  aberto: boolean
  aoFechar: () => void
  titulo: string
  descricao: ReactNode
  children?: ReactNode
  rotuloConfirmar: string
  perigo?: boolean
  digitar?: string
  pendente?: boolean
  erro?: ErroDescrito | null
  aoConfirmar: () => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && !pendente && aoFechar()}>
      <DialogContent className="max-w-md">
        {/* O conteúdo só monta aberto: o texto digitado zera a cada abertura. */}
        {aberto && (
          <Corpo
            titulo={titulo}
            descricao={descricao}
            rotuloConfirmar={rotuloConfirmar}
            perigo={perigo}
            digitar={digitar}
            pendente={pendente}
            erro={erro}
            aoConfirmar={aoConfirmar}
            aoFechar={aoFechar}
          >
            {children}
          </Corpo>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Corpo({
  titulo,
  descricao,
  children,
  rotuloConfirmar,
  perigo,
  digitar,
  pendente,
  erro,
  aoConfirmar,
  aoFechar,
}: {
  titulo: string
  descricao: ReactNode
  children?: ReactNode
  rotuloConfirmar: string
  perigo: boolean
  digitar?: string
  pendente: boolean
  erro: ErroDescrito | null
  aoConfirmar: () => void
  aoFechar: () => void
}) {
  const idDigitar = useId()
  const [texto, setTexto] = useState('')
  const liberado = !digitar || texto.trim() === digitar
  return (
    <>
      <DialogHeader>
        <DialogTitle>{titulo}</DialogTitle>
        <DialogDescription>{descricao}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        {children}
        {digitar && (
          <div className="space-y-1.5">
            <Label htmlFor={idDigitar}>
              Para confirmar, digite <strong className="font-semibold text-foreground">{digitar}</strong>
            </Label>
            <Input id={idDigitar} value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off" className="h-10 bg-campo" />
          </div>
        )}
        <AvisoDeErro erro={erro} />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={pendente}>
          Cancelar
        </Button>
        <Button type="button" variant={perigo ? 'destructive' : 'default'} onClick={aoConfirmar} disabled={pendente || !liberado}>
          {pendente ? 'Aguarde…' : rotuloConfirmar}
        </Button>
      </DialogFooter>
    </>
  )
}
