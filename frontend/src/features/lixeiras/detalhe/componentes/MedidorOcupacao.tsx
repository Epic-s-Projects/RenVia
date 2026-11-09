import { memo, useEffect, useState } from 'react'
import type { EstadoLixeira, Limiares } from '@/api/tipos'
import { useNumeroAnimado } from '@/lib/animacao'
import { cn } from '@/lib/utils'

const COR: Record<EstadoLixeira, string> = {
  normal: 'bg-barra-normal',
  atencao: 'bg-barra-atencao',
  critico: 'bg-barra-critico',
}

/**
 * Ocupação em destaque: número grande que transita entre leituras e barra com os limiares da lixeira
 * marcados (abre e fecha). Cor pelo ESTADO da API, não por um limiar fixo. Sem leitura: "Sem leitura".
 */
export const MedidorOcupacao = memo(function MedidorOcupacao({
  valor,
  estado,
  limiares,
}: {
  valor: number | null
  estado: EstadoLixeira
  limiares: Limiares
}) {
  const [exibido, setExibido] = useState(0)
  useEffect(() => {
    const quadro = requestAnimationFrame(() => setExibido(valor ?? 0))
    return () => cancelAnimationFrame(quadro)
  }, [valor])
  const numero = useNumeroAnimado(valor ?? 0, 700)

  const marcas = [
    { v: limiares.atencao.fecha, rotulo: 'fecha', cor: 'bg-barra-atencao' },
    { v: limiares.atencao.abre, rotulo: 'atenção', cor: 'bg-barra-atencao' },
    { v: limiares.critico.fecha, rotulo: 'fecha', cor: 'bg-barra-critico' },
    { v: limiares.critico.abre, rotulo: 'crítico', cor: 'bg-barra-critico' },
  ]

  return (
    <div>
      {valor === null ? (
        <p className="flex flex-col leading-tight">
          <span className="text-[34px] font-semibold text-verde-700">Sem leitura</span>
          <span className="mt-1 text-sm text-muted-foreground">ocupação desconhecida</span>
        </p>
      ) : (
        <p className="leading-none text-verde-900">
          <span className="font-heading text-[64px] font-semibold tracking-tight tabular-nums sm:text-[76px]">{numero}</span>
          <span className="ml-1 text-2xl font-medium text-muted-foreground">%</span>
          <span className="sr-only"> de ocupação</span>
        </p>
      )}

      <div className="relative mt-5 pb-5">
        <div
          className={cn('h-3.5 overflow-hidden rounded-full bg-trilho', valor === null && 'hachura')}
          role={valor === null ? 'img' : 'meter'}
          aria-label={valor === null ? 'Sem leitura de ocupação' : 'Ocupação'}
          aria-valuemin={valor === null ? undefined : 0}
          aria-valuemax={valor === null ? undefined : 100}
          aria-valuenow={valor ?? undefined}
        >
          {valor !== null && (
            <div
              className={cn('h-full w-full origin-left rounded-full transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)]', COR[estado])}
              style={{ transform: `scaleX(${exibido / 100})` }}
            />
          )}
        </div>
        {/* Marcas dos limiares: linhas cheias = abre; tracejadas (mais curtas) = fecha */}
        {marcas.map((m, i) => (
          <span
            key={i}
            aria-hidden
            className={cn('absolute top-[-3px] h-5 w-[2px] -translate-x-1/2 rounded-full ring-1 ring-card', m.cor, m.rotulo === 'fecha' && 'opacity-55')}
            style={{ left: `${m.v}%` }}
          />
        ))}
        {[marcas[1], marcas[3]].map((m) => (
          <span key={m.rotulo} aria-hidden className="absolute bottom-0 -translate-x-1/2 text-[11px] font-medium text-muted-foreground tabular-nums" style={{ left: `${m.v}%` }}>
            {m.v}%
          </span>
        ))}
      </div>
    </div>
  )
})
