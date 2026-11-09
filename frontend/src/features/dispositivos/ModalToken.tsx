import { useState } from 'react'
import { Check, Copy, KeyRound, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export interface TokenEmitido {
  codigo: string
  /** O segredo em claro. Vive só no estado local de quem abre o modal e some quando ele fecha. */
  token: string
  motivo: 'criado' | 'rotacionado'
}

/**
 * Exibe o token do dispositivo UMA vez (contrato-administracao §5).
 *
 * Como o segredo não vaza:
 *  - o `token` chega por props de um `useState` local da página e NUNCA vai a cache de consultas,
 *    cache de mutações, `localStorage`, `sessionStorage` ou URL (testado);
 *  - o conteúdo só é montado enquanto há token: ao fechar, o pai zera o estado e o texto some do DOM;
 *  - Esc e clique fora NÃO fecham (um clique errado não pode queimar o único exemplo do segredo):
 *    fecha-se só pelo botão, liberado depois de copiar (ou de confirmar que guardou).
 */
export function ModalToken({ emissao, aoConcluir }: { emissao: TokenEmitido | null; aoConcluir: () => void }) {
  return (
    <Dialog open={emissao !== null}>
      <DialogContent
        showCloseButton={false}
        className="max-w-xl"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        {emissao && <Corpo emissao={emissao} aoConcluir={aoConcluir} />}
      </DialogContent>
    </Dialog>
  )
}

function Corpo({ emissao, aoConcluir }: { emissao: TokenEmitido; aoConcluir: () => void }) {
  const [copiado, setCopiado] = useState(false)
  const [guardei, setGuardei] = useState(false)
  const [falhouCopiar, setFalhouCopiar] = useState(false)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(emissao.token)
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
          <KeyRound className="size-5" />
        </span>
        <DialogTitle>{emissao.motivo === 'criado' ? 'Dispositivo criado' : 'Token rotacionado'}: copie o token agora</DialogTitle>
        <DialogDescription>
          Este é o token de <strong className="font-semibold text-foreground">{emissao.codigo}</strong>. Ele <strong className="font-semibold text-foreground">não será mostrado de novo</strong>: o
          servidor guarda só um resumo irreversível.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="rounded-xl border-2 border-verde-900 bg-verde-950 p-4">
          <p className="text-[11px] font-medium tracking-wider text-white/60 uppercase">Token de {emissao.codigo}</p>
          <code
            data-testid="token-em-claro"
            className="mt-2 block font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere] break-all text-roxo-claro select-all"
          >
            {emissao.token}
          </code>
        </div>

        <Button type="button" variant={copiado ? 'outline' : 'cta'} onClick={() => void copiar()} className="h-10 w-full">
          {copiado ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copiado ? 'Copiado para a área de transferência' : 'Copiar token'}
        </Button>
        {falhouCopiar && (
          <p role="alert" className="text-[13px] text-destructive">
            Não foi possível copiar automaticamente. Selecione o texto acima e copie à mão.
          </p>
        )}

        <div className="flex gap-2.5 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-[13px] leading-relaxed text-status-atencao-texto">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1">
            <p>
              Coloque-o no <code className="font-mono">secrets.h</code> do firmware (ou na configuração do simulador). Se perder, o caminho é <strong>rotacionar</strong>: o token atual
              deixa de valer na hora e o ESP32 precisa ser regravado.
            </p>
            {emissao.motivo === 'rotacionado' && (
              <p>
                O token <strong>anterior já não funciona</strong>: o dispositivo fica sem autenticar até receber este.
              </p>
            )}
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" checked={guardei} onChange={(e) => setGuardei(e.target.checked)} className="mt-0.5 size-4 accent-verde-900" />
          <span>Guardei o token em local seguro e sei que não poderei vê-lo de novo.</span>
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
