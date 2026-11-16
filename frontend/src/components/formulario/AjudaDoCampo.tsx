import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/**
 * Ícone de ajuda de um campo. NÃO é tooltip de hover: é um botão que abre um popover por CLIQUE, TOQUE ou
 * TECLADO (Enter e Espaço), e fecha com Esc, com um novo clique ou tocando fora. Funciona no celular.
 *
 * Acessibilidade: o botão tem nome ("Ajuda: <campo>"), `aria-expanded` e `aria-controls` (do Radix), e o foco
 * volta a ele ao fechar. A área de toque é de 28 px, maior que o ícone.
 */
export function AjudaDoCampo({ campo, children }: { campo: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Ajuda: ${campo}`}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-marca-suave transition-colors hover:bg-tinta hover:text-forte focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Info className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={`Ajuda sobre ${campo}`}>{children}</PopoverContent>
    </Popover>
  )
}
