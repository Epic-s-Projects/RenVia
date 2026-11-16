import { Link } from 'react-router'
import { CircleCheck } from 'lucide-react'
import type { DispositivoAdm } from '@/api/tipos'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/**
 * Confirmação simples de um dispositivo SIMULADO recém-criado. A resposta da API NÃO traz token para este
 * tipo: o Simulador manual usa a sessão do admin. Aqui não há segredo nenhum, então fechar é livre (Esc e
 * clique fora fecham, ao contrário do ModalToken).
 */
export function DispositivoSimuladoCriado({
  dispositivo,
  aoFechar,
  aoInstalar,
}: {
  dispositivo: DispositivoAdm | null
  aoFechar: () => void
  aoInstalar: (dispositivo: DispositivoAdm) => void
}) {
  return (
    <Dialog open={dispositivo !== null} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-md">
        {dispositivo && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CircleCheck className="size-5 text-marca-media" aria-hidden /> Dispositivo criado
              </DialogTitle>
              <DialogDescription>
                O dispositivo simulado <strong className="font-semibold text-foreground">{dispositivo.codigo}</strong> foi criado. Nenhum token é necessário para usá-lo no dashboard.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-2 text-[13px] leading-relaxed text-muted-foreground">
              <p>Próximos passos:</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Instale-o em uma lixeira.</li>
                <li>
                  Abra o <strong className="font-medium text-foreground">Simulador manual</strong> e envie leituras.
                </li>
              </ol>
              <p>Só o simulador Python precisa de token: gere um quando for usá-lo, no menu de ações do dispositivo.</p>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={aoFechar}>
                Fechar
              </Button>
              <Button asChild variant="outline">
                <Link to="/simulacao" onClick={aoFechar}>
                  Abrir o Simulador
                </Link>
              </Button>
              <Button type="button" variant="cta" onClick={() => aoInstalar(dispositivo)}>
                Instalar em uma lixeira
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
