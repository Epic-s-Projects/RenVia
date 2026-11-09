import { toast } from 'sonner'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { useEncerrarInstalacao } from './consulta'

export interface InstalacaoParaEncerrar {
  id: number
  codigoLixeira: string
  codigoDispositivo: string
}

/**
 * Encerrar é irreversível para ESTA instalação (o histórico fica e liga cada leitura antiga ao
 * dispositivo que a produziu). Depois dele o dispositivo recebe 409 `sem_instalacao_ativa`, e leituras
 * ainda na fila não têm mais onde entrar: o aviso diz isso.
 */
export function EncerrarInstalacaoDialogo({ instalacao, aoFechar }: { instalacao: InstalacaoParaEncerrar | null; aoFechar: () => void }) {
  const encerrar = useEncerrarInstalacao()

  function confirmar() {
    if (!instalacao) return
    encerrar.mutate(instalacao.id, {
      onSuccess: () => {
        toast.success(`${instalacao.codigoDispositivo} desinstalado de ${instalacao.codigoLixeira}.`, { description: 'A instalação foi encerrada e continua no histórico.' })
        aoFechar()
      },
    })
  }

  return (
    <ConfirmarDialogo
      aberto={instalacao !== null}
      aoFechar={() => {
        encerrar.reset()
        aoFechar()
      }}
      titulo={`Encerrar a instalação de ${instalacao?.codigoDispositivo ?? ''}?`}
      descricao={
        <>
          <strong className="font-semibold text-foreground">{instalacao?.codigoDispositivo}</strong> deixa de ser o dispositivo de{' '}
          <strong className="font-semibold text-foreground">{instalacao?.codigoLixeira}</strong> a partir de agora.
        </>
      }
      rotuloConfirmar="Encerrar instalação"
      perigo
      pendente={encerrar.isPending}
      erro={encerrar.erro}
      aoConfirmar={confirmar}
    >
      <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
        <li>
          Depois de encerrada, o dispositivo passa a receber <strong className="font-medium text-foreground">409</strong> ao enviar telemetria. Leituras que ele ainda tenha na fila
          não têm mais onde entrar: <strong className="font-medium text-foreground">encerre depois que ele descarregar a fila</strong>.
        </li>
        <li>O histórico não é apagado: as leituras antigas continuam ligadas a este dispositivo.</li>
        <li>Para trocar o dispositivo, encerre e instale o novo em seguida.</li>
      </ul>
    </ConfirmarDialogo>
  )
}
