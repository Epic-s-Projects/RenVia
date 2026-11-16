import { SeloEstado } from '@/components/dominio/indicadores'
import type { ProgressoAlertas, ProgressoNivel } from '@/api/tipos'
import { cn } from '@/lib/utils'
import { descreverProgresso, etapasCumpridas, resumoDosPontos } from './progresso'

/**
 * Progresso do debounce: transforma "enviei 95 % e nada aconteceu" na regra funcionando. Quem abre e fecha o
 * alerta é o Laravel, depois de N leituras SEGUIDAS; a ocupação pedida não é o estado.
 */
export function ProgressoDoDebounce({ alertas }: { alertas: ProgressoAlertas }) {
  const n = alertas.debounce_n
  return (
    <section aria-label="Progresso dos alertas" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-forte">Progresso dos alertas</h3>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          Estado segundo os alertas abertos <SeloEstado estado={alertas.estado} />
        </span>
      </div>
      <Nivel titulo="Crítico" nivel={alertas.nivel_critico} n={n} />
      <Nivel titulo="Atenção" nivel={alertas.nivel_atencao} n={n} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Um alerta só abre depois de {n} leituras seguidas a partir do limiar, e só fecha depois de {n} seguidas abaixo do limiar de fechamento (histerese). Enviar uma leitura alta uma vez não abre alerta: é o
        debounce, e não um erro.
      </p>
    </section>
  )
}

function Nivel({ titulo, nivel, n }: { titulo: string; nivel: ProgressoNivel; n: number }) {
  const cumpridas = etapasCumpridas(nivel)
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-forte">
          {titulo}{' '}
          <span className="font-normal text-muted-foreground tabular-nums">
            abre em {nivel.limiar_abre} %, fecha abaixo de {nivel.limiar_fecha} %
          </span>
        </p>
        <span
          className={cn(
            'inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-semibold',
            nivel.aberto ? 'border-status-atencao bg-status-atencao/15 text-atencao-fg' : 'border-border bg-muted text-muted-foreground',
          )}
        >
          {nivel.aberto ? 'Aberto' : 'Fechado'}
        </span>
      </div>
      {/* Pontos: preenchido = etapa cumprida. O texto e o aria-label dizem o mesmo, sem depender da cor. */}
      <div role="img" aria-label={resumoDosPontos(nivel, n)} className="mt-2.5 flex gap-1.5">
        {Array.from({ length: n }, (_, i) => (
          <span key={i} aria-hidden className={cn('size-3.5 rounded-full border', i < cumpridas ? 'border-solido bg-solido' : 'border-border bg-background')} />
        ))}
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{descreverProgresso(nivel, n)}</p>
    </div>
  )
}
