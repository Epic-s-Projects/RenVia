import { CloudOff, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Aviso do mapa base indisponível. A lógica de saúde dos tiles está em `useSaudeDosTiles.ts`. */
export function AvisoMapaBase({ aoTentarNovamente, className }: { aoTentarNovamente: () => void; className?: string }) {
  return (
    <div
      role="status"
      className={
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 px-3.5 py-2.5 text-[13px] leading-snug text-atencao-fg ' +
        (className ?? '')
      }
    >
      <CloudOff className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 basis-56">
        <strong className="font-semibold">Mapa base indisponível.</strong> Não foi possível carregar o mapa do OpenStreetMap. As lixeiras, os filtros e as prioridades continuam
        funcionando; os pontos aparecem sobre um fundo liso.
      </p>
      <Button type="button" size="sm" variant="outline" onClick={aoTentarNovamente} className="bg-card">
        <RefreshCw className="size-3.5" />
        Tentar novamente
      </Button>
    </div>
  )
}
