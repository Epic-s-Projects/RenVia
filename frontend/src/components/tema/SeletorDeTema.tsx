import { useRef, type KeyboardEvent } from 'react'
import { Moon, Sun } from 'lucide-react'
import { type Tema, TEMAS, useTema } from '@/lib/tema'
import { cn } from '@/lib/utils'

const OPCOES: Record<Tema, { rotulo: string; Icone: typeof Sun }> = {
  claro: { rotulo: 'Tema claro', Icone: Sun },
  escuro: { rotulo: 'Tema escuro', Icone: Moon },
}

/**
 * Seletor de tema (Etapa 26): duas opções, Claro e Escuro (não há "Sistema", decisão da equipe).
 * Grupo de opções (radiogroup) com uma só parada de Tab; setas trocam e movem o foco. O tema vale na hora
 * e fica salvo no navegador (lib/tema.ts).
 *
 * `sobre`: onde ele aparece. "cromo" = no cabeçalho verde (sempre escuro); "conteudo" = sobre o fundo da
 * página (tela de login e de primeiro acesso).
 */
export function SeletorDeTema({ sobre = 'cromo', className }: { sobre?: 'cromo' | 'conteudo'; className?: string }) {
  const { tema, definir } = useTema()
  const botoes = useRef<Partial<Record<Tema, HTMLButtonElement | null>>>({})

  function aoTeclar(e: KeyboardEvent<HTMLButtonElement>, atual: Tema) {
    const passo = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (passo === 0) return
    e.preventDefault()
    const proximo = TEMAS[(TEMAS.indexOf(atual) + passo + TEMAS.length) % TEMAS.length]!
    definir(proximo)
    botoes.current[proximo]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label="Tema da interface"
      data-slot="seletor-de-tema"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full p-0.5',
        sobre === 'cromo' ? 'border border-white/12 bg-white/[0.05]' : 'border border-border bg-card',
        className,
      )}
    >
      {TEMAS.map((t) => {
        const { rotulo, Icone } = OPCOES[t]
        const ativo = tema === t
        return (
          <button
            key={t}
            ref={(el) => {
              botoes.current[t] = el
            }}
            type="button"
            role="radio"
            aria-checked={ativo}
            aria-label={rotulo}
            title={rotulo}
            tabIndex={ativo ? 0 : -1}
            onClick={() => definir(t)}
            onKeyDown={(e) => aoTeclar(e, t)}
            className={cn(
              'flex size-8 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none',
              sobre === 'cromo'
                ? cn('focus-visible:ring-roxo-claro', ativo ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white')
                : cn('focus-visible:ring-ring', ativo ? 'bg-solido text-white' : 'text-muted-foreground hover:text-foreground'),
            )}
          >
            <Icone className="size-4" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
