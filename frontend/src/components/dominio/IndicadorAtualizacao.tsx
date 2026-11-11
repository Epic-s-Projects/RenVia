import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatarRelativo, useAgora } from '@/lib/tempo'

/** "Atualizado há 12 s" + botão "Atualizar agora". Só este componente re-renderiza com o relógio. */
export function IndicadorAtualizacao({
  atualizadoEm,
  atualizando,
  falhou,
  atualizar,
}: {
  atualizadoEm: number
  atualizando: boolean
  falhou: boolean
  atualizar: () => void
}) {
  const agora = useAgora(1000)
  return (
    <div className="flex items-center gap-2 text-sm">
      {falhou && <TriangleAlert className="size-4 text-barra-atencao" aria-label="Falha na última atualização" />}
      <span className={cn('tabular-nums', falhou ? 'text-foreground' : 'text-muted-foreground')}>
        {atualizando ? 'Atualizando…' : `Atualizado ${formatarRelativo(atualizadoEm, agora)}`}
      </span>
      <Button variant="ghost" size="icon-sm" onClick={atualizar} disabled={atualizando} aria-label="Atualizar agora" title="Atualizar agora">
        <RefreshCw className="size-4" />
      </Button>
    </div>
  )
}
