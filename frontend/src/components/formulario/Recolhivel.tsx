import { useId, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Seção recolhível de formulário (botão + painel), acessível por teclado e leitor de tela:
 * `aria-expanded` e `aria-controls` no botão, o painel com `hidden` (continua no DOM, então os campos
 * mantêm o valor e os rótulos seguem associados, mas ninguém tabula nem lê enquanto está recolhido).
 *
 * `forcarAberta` mantém aberta uma seção em que há erro a mostrar (não faz sentido esconder o problema).
 */
export function Recolhivel({
  titulo,
  resumo,
  aberta,
  aoAlternar,
  forcarAberta = false,
  children,
}: {
  titulo: string
  /** Uma linha curta, visível com a seção recolhida (o que há lá dentro, em poucas palavras). */
  resumo?: ReactNode
  aberta: boolean
  aoAlternar: (aberta: boolean) => void
  forcarAberta?: boolean
  children: ReactNode
}) {
  const id = useId()
  const visivel = aberta || forcarAberta
  return (
    <section className="rounded-lg border border-border bg-card">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={visivel}
          aria-controls={`${id}-painel`}
          onClick={() => aoAlternar(!visivel)}
          className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-forte">{titulo}</span>
            {!visivel && resumo && <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{resumo}</span>}
          </span>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', visivel && 'rotate-180')} aria-hidden />
        </button>
      </h3>
      <div id={`${id}-painel`} hidden={!visivel} className="space-y-5 border-t border-border px-4 py-4">
        {children}
      </div>
    </section>
  )
}
