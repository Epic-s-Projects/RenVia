import { useState, type ReactNode } from 'react'
import { Check, Copy, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/**
 * Exibe um SEGREDO uma única vez (Etapas 23 e 24): o token do dispositivo e a senha temporária de
 * usuário usam este mesmo comportamento, com textos próprios (ModalToken, ModalSenhaTemporaria).
 *
 * Como o segredo não vaza:
 *  - chega por props de um `useState` local de quem abre o modal e NUNCA vai a cache de consultas,
 *    cache de mutações, `localStorage`, `sessionStorage` ou URL (testado em cada uso);
 *  - o conteúdo só é montado enquanto há segredo: ao concluir, o pai zera o estado e o texto some do DOM;
 *  - Esc e clique fora NÃO fecham (um clique errado não pode queimar o único exemplo do segredo):
 *    fecha-se só pelo botão, liberado depois de copiar (ou de confirmar que guardou).
 */
export interface ConteudoSegredo {
  icone: ReactNode
  titulo: string
  descricao: ReactNode
  /** Rótulo acima do segredo ("Token de ESP32-001", "Senha temporária de Ana"). */
  rotulo: string
  segredo: string
  rotuloCopiar: string
  /** Orientações em destaque (onde usar, o que acontece se perder). */
  avisos: ReactNode
  confirmacao: string
  testId: string
}

export function ModalSegredoUnico({ conteudo, aoConcluir }: { conteudo: ConteudoSegredo | null; aoConcluir: () => void }) {
  return (
    <Dialog open={conteudo !== null}>
      <DialogContent
        showCloseButton={false}
        className="max-w-xl"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        {conteudo && <Corpo conteudo={conteudo} aoConcluir={aoConcluir} />}
      </DialogContent>
    </Dialog>
  )
}

function Corpo({ conteudo, aoConcluir }: { conteudo: ConteudoSegredo; aoConcluir: () => void }) {
  const [copiado, setCopiado] = useState(false)
  const [guardei, setGuardei] = useState(false)
  const [falhouCopiar, setFalhouCopiar] = useState(false)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(conteudo.segredo)
      setCopiado(true)
      setFalhouCopiar(false)
    } catch {
      // Sem permissão de área de transferência: o texto está selecionável e há a confirmação manual.
      setFalhouCopiar(true)
    }
  }

  return (
    <>
      <DialogHeader>
        <span className="mb-1 flex size-11 items-center justify-center rounded-xl bg-verde-900 text-white" aria-hidden>
          {conteudo.icone}
        </span>
        <DialogTitle>{conteudo.titulo}</DialogTitle>
        <DialogDescription>{conteudo.descricao}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="rounded-xl border-2 border-verde-900 bg-verde-950 p-4">
          <p className="text-[11px] font-medium tracking-wider text-white/60 uppercase">{conteudo.rotulo}</p>
          <code
            data-testid={conteudo.testId}
            className="mt-2 block font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere] break-all text-roxo-claro select-all"
          >
            {conteudo.segredo}
          </code>
        </div>

        <Button type="button" variant={copiado ? 'outline' : 'cta'} onClick={() => void copiar()} className="h-10 w-full">
          {copiado ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copiado ? 'Copiado para a área de transferência' : conteudo.rotuloCopiar}
        </Button>
        {falhouCopiar && (
          <p role="alert" className="text-[13px] text-destructive">
            Não foi possível copiar automaticamente. Selecione o texto acima e copie à mão.
          </p>
        )}

        <div className="flex gap-2.5 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-[13px] leading-relaxed text-status-atencao-texto">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1">{conteudo.avisos}</div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" checked={guardei} onChange={(e) => setGuardei(e.target.checked)} className="mt-0.5 size-4 accent-verde-900" />
          <span>{conteudo.confirmacao}</span>
        </label>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="default" onClick={aoConcluir} disabled={!copiado && !guardei}>
          Concluir e apagar da tela
        </Button>
      </DialogFooter>
    </>
  )
}
