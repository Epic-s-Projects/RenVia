import { useId } from 'react'
import { cn } from '@/lib/utils'

export interface OpcaoSegmentada<T extends string> {
  valor: T
  rotulo: string
  /** Contagem opcional exibida ao lado do rótulo. */
  contagem?: number
}

/**
 * Controle segmentado (grupo de opções excludentes). Marcado com role="radiogroup": leitores de
 * tela anunciam "1 de 3". Verde, não roxo: o roxo é só do CTA e da navegação ativa.
 */
export function Segmentado<T extends string>({
  rotulo,
  valor,
  opcoes,
  onChange,
  className,
}: {
  rotulo: string
  valor: T
  opcoes: readonly OpcaoSegmentada<T>[]
  onChange: (valor: T) => void
  className?: string
}) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={rotulo} className={cn('inline-flex h-10 max-w-full items-center overflow-x-auto rounded-lg border border-border bg-card p-1', className)}>
      {opcoes.map((o) => {
        const ativo = o.valor === valor
        return (
          <button
            key={o.valor}
            id={`${id}-${o.valor}`}
            type="button"
            role="radio"
            aria-checked={ativo}
            onClick={() => onChange(o.valor)}
            className={cn(
              'flex h-full items-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
              ativo ? 'bg-verde-900 text-white shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-verde-900',
            )}
          >
            {o.rotulo}
            {o.contagem !== undefined && (
              <span className={cn('rounded-full px-1.5 text-xs tabular-nums', ativo ? 'bg-white/20' : 'bg-verde-100 text-verde-800')}>{o.contagem}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
