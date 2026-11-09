import { Eye } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { avisoDeFalhaAoReconhecer } from '../mensagens'
import { useReconhecerAlerta } from '../consulta'

export function BotaoReconhecer({ alertaId, codigoLixeira }: { alertaId: number; codigoLixeira: string }) {
  const reconhecer = useReconhecerAlerta()

  function acionar() {
    if (reconhecer.isPending) return
    reconhecer.mutate(alertaId, {
      onSuccess: () =>
        toast.success(`Alerta de ${codigoLixeira} reconhecido.`, {
          description: 'Reconhecer não resolve: o alerta continua aberto até a ocupação baixar ou uma coleta ser registrada.',
        }),
      onError: (erro) => {
        const aviso = avisoDeFalhaAoReconhecer(erro)
        if (!aviso) return
        if (aviso.tipo === 'info') toast.info(aviso.texto)
        else toast.error(aviso.texto)
      },
    })
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={acionar}
      disabled={reconhecer.isPending}
      className="h-8 gap-1.5 bg-card"
      title="Indica que você viu o alerta. Não o resolve."
    >
      <Eye className="size-3.5" />
      {reconhecer.isPending ? 'Reconhecendo…' : 'Reconhecer'}
      <span className="sr-only"> alerta de {codigoLixeira}; não o resolve</span>
    </Button>
  )
}
