import type { ReactNode } from 'react'
import { Cpu, FlaskConical, Unplug, WifiOff } from 'lucide-react'
import type { Conectividade, EstadoLixeira, Origem } from '@/api/tipos'
import { cn } from '@/lib/utils'
import { type Filtros, type Resumo, ROTULO_CONECTIVIDADE, ROTULO_ESTADO, ROTULO_ORIGEM } from '../apresentacao'

/**
 * Resumo da frota que também é filtro: cada número é um botão. Os contadores vêm do conjunto
 * inteiro devolvido pela API (não do recorte filtrado), como facetas.
 */
export function ResumoFrota({
  resumo,
  filtros,
  alternar,
}: {
  resumo: Resumo
  filtros: Filtros
  alternar: <K extends 'estado' | 'conectividade' | 'origem'>(campo: K, valor: NonNullable<Filtros[K]>) => void
}) {
  return (
    <section aria-label="Resumo e filtros" className="grid gap-3 md:grid-cols-3">
      <Grupo titulo="Estado" ajuda="Derivado dos alertas abertos">
        {(['critico', 'atencao', 'normal'] as EstadoLixeira[]).map((e) => (
          <Faceta
            key={e}
            rotulo={ROTULO_ESTADO[e]}
            valor={resumo.estado[e]}
            ativo={filtros.estado === e}
            onClick={() => alternar('estado', e)}
            marcador={<span className={cn('size-2.5 rounded-full', { critico: 'bg-status-critico', atencao: 'bg-status-atencao', normal: 'bg-status-normal' }[e])} />}
          />
        ))}
      </Grupo>

      <Grupo titulo="Comunicação" ajuda={`${resumo.comDispositivo} com dispositivo instalado`}>
        {(['online', 'offline', 'nunca_comunicou'] as Conectividade[]).map((c) => (
          <Faceta
            key={c}
            rotulo={c === 'nunca_comunicou' ? 'Nunca' : ROTULO_CONECTIVIDADE[c]}
            titulo={ROTULO_CONECTIVIDADE[c]}
            valor={resumo.conectividade[c]}
            ativo={filtros.conectividade === c}
            onClick={() => alternar('conectividade', c)}
            marcador={
              c === 'online' ? (
                <span className="size-2.5 rounded-full bg-online" />
              ) : c === 'offline' ? (
                <WifiOff className="size-3 text-muted-foreground" />
              ) : (
                <span className="size-2.5 rounded-full border-[1.5px] border-dashed border-muted-foreground" />
              )
            }
          />
        ))}
      </Grupo>

      <Grupo titulo="Origem" ajuda="Tipo do dispositivo instalado">
        {(['real', 'simulado', 'sem_dispositivo'] as Origem[]).map((o) => (
          <Faceta
            key={o}
            rotulo={o === 'sem_dispositivo' ? 'Sem disp.' : ROTULO_ORIGEM[o]}
            titulo={ROTULO_ORIGEM[o]}
            valor={resumo.origem[o]}
            ativo={filtros.origem === o}
            onClick={() => alternar('origem', o)}
            marcador={
              o === 'real' ? (
                <Cpu className="size-3 text-verde-900" />
              ) : o === 'simulado' ? (
                <FlaskConical className="size-3 text-verde-700" />
              ) : (
                <Unplug className="size-3 text-muted-foreground" />
              )
            }
          />
        ))}
      </Grupo>
    </section>
  )
}

function Grupo({ titulo, ajuda, children }: { titulo: string; ajuda: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={titulo} className="rounded-xl border border-border bg-card p-1.5 shadow-[0_1px_2px_rgb(16_35_27/0.05)]">
      <div className="flex items-baseline justify-between gap-2 px-2.5 pt-1.5 pb-1">
        <h2 className="font-sans text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{titulo}</h2>
        <span className="truncate text-[11px] text-muted-foreground/80">{ajuda}</span>
      </div>
      <div className="grid grid-cols-3 gap-1">{children}</div>
    </div>
  )
}

function Faceta({
  rotulo,
  titulo,
  valor,
  ativo,
  onClick,
  marcador,
}: {
  rotulo: string
  titulo?: string
  valor: number
  ativo: boolean
  onClick: () => void
  marcador: ReactNode
}) {
  const vazio = valor === 0 && !ativo
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      disabled={vazio}
      title={titulo ?? rotulo}
      className={cn(
        'flex flex-col items-start rounded-lg px-2.5 py-2 text-left transition-[background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
        ativo ? 'bg-verde-900 text-white shadow-sm' : 'hover:bg-verde-50',
        vazio && 'cursor-default opacity-55',
      )}
    >
      <span className={cn('text-[26px] leading-none font-semibold tracking-tight tabular-nums', ativo ? 'text-white' : 'text-verde-900')}>{valor}</span>
      <span className={cn('mt-1.5 flex items-center gap-1.5 text-xs font-medium whitespace-nowrap', ativo ? 'text-white/85' : 'text-muted-foreground')}>
        <span className={cn('flex size-3 items-center justify-center', ativo && '[&_*]:!text-white')} aria-hidden>
          {marcador}
        </span>
        {rotulo}
      </span>
    </button>
  )
}
