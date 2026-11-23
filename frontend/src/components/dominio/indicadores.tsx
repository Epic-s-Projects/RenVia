import { memo, useEffect, useState } from 'react'
import { CircleCheck, Cpu, FlaskConical, OctagonAlert, TriangleAlert, Unplug, WifiOff } from 'lucide-react'
import type { DispositivoInstalado, EstadoLixeira, Origem } from '@/api/tipos'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ROTULO_ESTADO, ROTULO_ORIGEM } from '@/features/lixeiras/apresentacao'
import { cn } from '@/lib/utils'
import { formatarDataHora, formatarRelativo, useAgora } from '@/lib/tempo'

/*
 * Indicadores de domínio. Regra visual:
 *  - ESTADO usa a cor de status, sempre como PREENCHIMENTO com texto escuro;
 *  - CONECTIVIDADE usa outra linguagem (ponto/ícone, cores neutras), para não ser lida como estado;
 *  - ORIGEM usa forma, não cor: real = selo sólido; simulado = selo tracejado e hachurado.
 */

// ── Estado ──────────────────────────────────────────────────────────────────

const ESTILO_ESTADO: Record<EstadoLixeira, { classe: string; Icone: typeof CircleCheck }> = {
  normal: { classe: 'bg-status-normal text-status-normal-texto ring-1 ring-inset ring-selo-borda-normal', Icone: CircleCheck },
  atencao: { classe: 'bg-status-atencao text-status-atencao-texto ring-1 ring-inset ring-selo-borda-atencao', Icone: TriangleAlert },
  critico: { classe: 'bg-status-critico text-status-critico-texto ring-1 ring-inset ring-selo-borda-critico', Icone: OctagonAlert },
}

export function SeloEstado({ estado, className }: { estado: EstadoLixeira; className?: string }) {
  const { classe, Icone } = ESTILO_ESTADO[estado]
  return (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full pr-2.5 pl-2 text-xs font-semibold', classe, className)}>
      <Icone className="size-3.5" strokeWidth={2.4} aria-hidden />
      {ROTULO_ESTADO[estado]}
    </span>
  )
}

// ── Origem ──────────────────────────────────────────────────────────────────

const ESTILO_ORIGEM: Record<Origem, { classe: string; Icone: typeof Cpu }> = {
  real: { classe: 'bg-solido text-white border border-solido', Icone: Cpu },
  simulado: { classe: 'hachura border border-dashed border-marca-suave/70 text-marca-suave bg-card', Icone: FlaskConical },
  sem_dispositivo: { classe: 'border border-border text-muted-foreground bg-card', Icone: Unplug },
}

export function SeloOrigem({ origem, codigoDispositivo, className }: { origem: Origem; codigoDispositivo?: string; className?: string }) {
  const { classe, Icone } = ESTILO_ORIGEM[origem]
  const explicacao =
    origem === 'real'
      ? `Dispositivo físico${codigoDispositivo ? ` ${codigoDispositivo}` : ''}: dados medidos pelo sensor.`
      : origem === 'simulado'
        ? `Dispositivo simulado${codigoDispositivo ? ` ${codigoDispositivo}` : ''}: dados gerados pelo simulador, pela mesma API do ESP32.`
        : 'Nenhum dispositivo instalado nesta lixeira.'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className={cn(
            'inline-flex h-6 shrink-0 cursor-default items-center gap-1 rounded-md px-2 text-[11px] font-semibold tracking-wide uppercase focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            classe,
            className,
          )}
        >
          <Icone className="size-3.5" aria-hidden />
          {ROTULO_ORIGEM[origem]}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-60">{explicacao}</TooltipContent>
    </Tooltip>
  )
}

// ── Conectividade ───────────────────────────────────────────────────────────

export function IndicadorConectividade({ dispositivo, className }: { dispositivo: DispositivoInstalado | null; className?: string }) {
  const agora = useAgora(30_000)

  if (!dispositivo) {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-muted-foreground', className)}>
        <Unplug className="size-3.5" aria-hidden />
        Sem dispositivo
      </span>
    )
  }

  const { conectividade, ultimo_contato_em: contato } = dispositivo
  const conteudo =
    conectividade === 'online' ? (
      <>
        <span className="relative flex size-2.5 items-center justify-center" aria-hidden>
          <span className="absolute inset-0 rounded-full bg-online/25 scale-[1.8]" />
          <span className="size-2 rounded-full bg-online" />
        </span>
        <span className="font-medium text-foreground">Online</span>
      </>
    ) : conectividade === 'offline' ? (
      <>
        <WifiOff className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="font-medium text-foreground/80">Offline</span>
      </>
    ) : (
      <>
        <span className="size-2.5 rounded-full border-[1.5px] border-dashed border-muted-foreground" aria-hidden />
        <span className="text-muted-foreground">Nunca comunicou</span>
      </>
    )

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={cn('inline-flex cursor-default items-center gap-1.5 rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', className)}>
          {conteudo}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {contato
          ? `${dispositivo.codigo} · último contato ${formatarRelativo(contato, agora)} (${formatarDataHora(contato)})`
          : `${dispositivo.codigo} ainda não enviou nenhuma requisição.`}
      </TooltipContent>
    </Tooltip>
  )
}

// ── Ocupação ────────────────────────────────────────────────────────────────

const COR_BARRA: Record<EstadoLixeira, string> = {
  normal: 'bg-barra-normal',
  atencao: 'bg-barra-atencao',
  critico: 'bg-barra-critico',
}

/**
 * Barra de ocupação. Anima do valor anterior para o novo (e de 0 na primeira exibição).
 * A cor segue o ESTADO devolvido pela API (com histerese), não um limiar fixo no
 * frontend: os limiares são configuráveis por lixeira e não vêm na listagem.
 */
export const BarraOcupacao = memo(function BarraOcupacao({
  valor,
  estado,
  className,
  rotuloSemValor = 'Sem leitura de ocupação',
}: {
  valor: number | null
  estado: EstadoLixeira
  className?: string
  /** Nome acessível quando não há valor válido (sem leitura, ou ocupação aguardando confirmação). */
  rotuloSemValor?: string
}) {
  const [exibido, setExibido] = useState(0)
  useEffect(() => {
    const quadro = requestAnimationFrame(() => setExibido(valor ?? 0))
    return () => cancelAnimationFrame(quadro)
  }, [valor])

  if (valor === null) {
    return <div className={cn('hachura h-2 rounded-full bg-trilho/60', className)} role="img" aria-label={rotuloSemValor} />
  }

  return (
    <div
      className={cn('h-2 overflow-hidden rounded-full bg-trilho', className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={valor}
      aria-label="Ocupação"
    >
      <div
        className={cn('h-full w-full origin-left rounded-full transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)]', COR_BARRA[estado])}
        style={{ transform: `scaleX(${exibido / 100})` }}
      />
    </div>
  )
})

// ── Tempo relativo ──────────────────────────────────────────────────────────

/** "há 6 dias", com o instante absoluto no tooltip. Só este componente re-renderiza com o relógio. */
export function TempoRelativo({ iso, prefixo, detalhe, className }: { iso: string; prefixo?: string; detalhe?: string; className?: string }) {
  const agora = useAgora(30_000)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time
          dateTime={iso}
          tabIndex={0}
          className={cn('cursor-default rounded tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', className)}
        >
          {prefixo ? `${prefixo} ${formatarRelativo(iso, agora)}` : formatarRelativo(iso, agora)}
        </time>
      </TooltipTrigger>
      <TooltipContent>
        {formatarDataHora(iso)}
        {detalhe ? ` · ${detalhe}` : ''}
      </TooltipContent>
    </Tooltip>
  )
}
