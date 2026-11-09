import type { ReactNode } from 'react'
import { CircleCheck, CircleOff, Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** Título de página das telas administrativas, com a ação principal (CTA roxo) à direita. */
export function CabecalhoPagina({ titulo, descricao, acao }: { titulo: string; descricao?: ReactNode; acao?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-[34px] leading-none font-semibold text-verde-900 sm:text-[38px]">{titulo}</h1>
        {descricao && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{descricao}</p>}
      </div>
      {acao}
    </header>
  )
}

/** Ativo/inativo. Desativar é lógico (nada é excluído): o registro e o histórico continuam. */
export function SeloAtivo({ ativo, className }: { ativo: boolean; className?: string }) {
  return ativo ? (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full bg-verde-100 pr-2.5 pl-2 text-xs font-semibold text-verde-900', className)}>
      <CircleCheck className="size-3.5" aria-hidden /> Ativo
    </span>
  ) : (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full border border-border bg-muted pr-2.5 pl-2 text-xs font-semibold text-muted-foreground', className)}>
      <CircleOff className="size-3.5" aria-hidden /> Inativo
    </span>
  )
}

export interface AcaoMenu {
  rotulo: string
  aoAcionar: () => void
  /** Motivo quando a ação existe mas não está disponível: aparece como texto, não some em silêncio. */
  desabilitadaPor?: string
  perigo?: boolean
  separadorAntes?: boolean
}

/**
 * Menu "⋯" da linha. Ação indisponível continua listada, esmaecida, com o motivo ao lado:
 * explicar vale mais que sumir (ex.: "não é possível desativar o último administrador").
 */
export function MenuAcoes({ rotuloAcessivel, acoes }: { rotuloAcessivel: string; acoes: AcaoMenu[] }) {
  if (acoes.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={rotuloAcessivel} className="shrink-0">
          <Ellipsis className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {acoes.map((a) => (
          <div key={a.rotulo}>
            {a.separadorAntes && <DropdownMenuSeparator />}
            <DropdownMenuItem
              disabled={Boolean(a.desabilitadaPor)}
              onSelect={a.aoAcionar}
              className={cn('flex-col items-start gap-0.5 py-2', a.perigo && 'text-destructive focus:text-destructive')}
            >
              <span>{a.rotulo}</span>
              {a.desabilitadaPor && <span className="text-xs font-normal whitespace-normal text-muted-foreground">{a.desabilitadaPor}</span>}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Dica ao passar o mouse ou focar, para rótulos curtos que precisam de explicação. */
export function Dica({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="max-w-64">{texto}</TooltipContent>
    </Tooltip>
  )
}
