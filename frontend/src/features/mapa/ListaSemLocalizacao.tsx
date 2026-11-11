import { Link } from 'react-router'
import { CircleCheck, ExternalLink, Loader, MapPin, MapPinOff, SearchX } from 'lucide-react'
import type { LixeiraResumo } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { SeloEstado, SeloOrigem } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Lixeiras SEM LOCALIZAÇÃO cadastrada (o par (0, 0), a sentinela). É uma lista própria de propósito:
 * ausência de localização não é ausência de lixeira, e elas continuam monitoradas normalmente
 * (ocupação, alertas, histórico). O admin define o ponto daqui; o operador só vê a informação.
 */
export function ListaSemLocalizacao({
  lixeiras,
  totalSemFiltro,
  carregando,
  selecionadaId,
  aoSelecionar,
  podeEditar,
  aoDefinir,
}: {
  lixeiras: readonly LixeiraResumo[]
  /** Quantas há sem localização, ignorando os filtros (distingue "nenhuma" de "nenhuma neste recorte"). */
  totalSemFiltro: number
  /** Coordenadas ainda sendo verificadas: o resultado pode crescer. */
  carregando: boolean
  selecionadaId: number | null
  aoSelecionar: (id: number) => void
  podeEditar: boolean
  aoDefinir: (id: number) => void
}) {
  if (lixeiras.length === 0) {
    if (carregando) {
      return (
        <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Verificando as localizações…
        </p>
      )
    }
    return totalSemFiltro > 0 ? (
      <Moldura compacta icone={<SearchX className="size-6" />} titulo="Nenhuma neste recorte" texto="Há lixeiras sem localização fora dos filtros atuais. Ajuste ou limpe os filtros para vê-las." />
    ) : (
      <Moldura compacta icone={<CircleCheck className="size-6" />} titulo="Todas as lixeiras têm localização" texto="Nenhuma lixeira está com a localização pendente." />
    )
  }

  return (
    <div>
      <p className="mb-3 text-[13px] leading-relaxed text-muted-foreground">
        {podeEditar
          ? 'Estas lixeiras ainda não têm um ponto no mapa. Elas continuam monitoradas normalmente; defina a localização para vê-las aqui.'
          : 'Estas lixeiras ainda não têm um ponto no mapa e continuam monitoradas normalmente. A localização é definida por um administrador da organização.'}
      </p>
      <ul className="space-y-2" aria-label="Lixeiras sem localização">
        {lixeiras.map((l) => {
          const selecionada = l.id === selecionadaId
          return (
            <li key={l.id} className={cn('rounded-xl border bg-card p-3', selecionada ? 'border-roxo shadow-[0_0_0_2px_rgb(155_47_232/0.25)]' : 'border-border')}>
              <button
                type="button"
                onClick={() => aoSelecionar(l.id)}
                aria-label={`Ver resumo de ${l.codigo}`}
                className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className="text-[15px] font-semibold text-verde-900">{l.codigo}</span>
                <SeloOrigem origem={l.origem} codigoDispositivo={l.dispositivo?.codigo} />
                <SeloEstado estado={l.estado} />
              </button>
              <p className="mt-1 truncate text-[13px] text-muted-foreground">{l.descricao}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPinOff className="size-3.5" aria-hidden /> Localização não cadastrada
                </span>
                {podeEditar && (
                  <Button type="button" size="sm" variant="outline" onClick={() => aoDefinir(l.id)} className="ml-auto">
                    <MapPin /> Definir localização
                  </Button>
                )}
                <Button asChild size="sm" variant="ghost" className={cn(!podeEditar && 'ml-auto')}>
                  <Link to={`/lixeiras/${l.id}`}>
                    <ExternalLink /> Detalhe
                  </Link>
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
