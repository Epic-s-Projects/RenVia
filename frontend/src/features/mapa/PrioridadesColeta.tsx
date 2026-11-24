import { Link } from 'react-router'
import { CircleCheck, Crosshair, ExternalLink, MapPin, MapPinOff, SearchX, Waypoints } from 'lucide-react'
import { Moldura } from '@/components/dominio/Moldura'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { RotuloOcupacao } from '@/features/lixeiras/componentes/OcupacaoOperacional'
import { TEXTO_AGUARDANDO } from '@/features/lixeiras/ocupacao'
import { cn } from '@/lib/utils'
import type { SituacaoLocal } from './pontos'
import type { ItemFila } from './prioridades'

/**
 * Prioridades de coleta (Etapa 25; UMA lista só na Etapa 36): todos os pontos com alerta ABERTO, da maior
 * ocupação operacional para a menor, online ou offline. A conectividade é informação de cada cartão, não
 * separa a lista. Não é rota, trajeto, sequência de paradas nem ETA. Ordenação e elegibilidade: prioridades.ts.
 */

interface Comuns {
  situacoes: ReadonlyMap<number, SituacaoLocal>
  selecionadaId: number | null
  aoSelecionar: (id: number) => void
  podeEditar: boolean
  aoEditarLocalizacao: (id: number) => void
  aoCentralizar: (id: number) => void
  /** "Traçar ligação": escolhe esta lixeira como destino da ligação indicativa (Etapa 31). */
  aoTracarLigacao: (id: number) => void
  /** A lixeira que é o destino da ligação atual, se houver. */
  destinoId: number | null
}

export function PrioridadesColeta({
  itens,
  filtrado,
  situacoes,
  selecionadaId,
  destinoId,
  ...acoes
}: Comuns & {
  itens: readonly ItemFila[]
  /** Há filtro ativo: a fila vazia pode ser só o recorte, não a ausência de alertas. */
  filtrado: boolean
}) {
  if (itens.length === 0) {
    return filtrado ? (
      <Moldura
        compacta
        icone={<SearchX className="size-6" />}
        titulo="Nenhum item corresponde aos filtros"
        texto="Há alertas abertos fora do recorte atual. Ajuste ou limpe os filtros para ver a fila inteira."
      />
    ) : (
      <Moldura
        compacta
        icone={<CircleCheck className="size-6" />}
        titulo="Nenhuma lixeira precisa de coleta no momento."
        texto={null}
      />
    )
  }

  const titulo = 'Prioridades de coleta'
  const total = `${itens.length} ${itens.length === 1 ? 'lixeira' : 'lixeiras'}`

  return (
    <div role="group" aria-label="Fila de prioridades">
      <h3 className="text-[15px] font-semibold text-forte">
        {titulo} — {total}
      </h3>
      <p className="mt-1 mb-3 text-[12.5px] leading-snug text-muted-foreground">Da maior para a menor ocupação.</p>
      <ol className="space-y-3" aria-label={titulo}>
        {itens.map((item, indice) => (
          <Linha
            key={item.lixeira.id}
            item={item}
            posicao={indice + 1}
            situacao={situacoes.get(item.lixeira.id) ?? 'desconhecida'}
            selecionada={item.lixeira.id === selecionadaId}
            destino={item.lixeira.id === destinoId}
            {...acoes}
          />
        ))}
      </ol>
    </div>
  )
}

function Linha({
  item,
  posicao,
  situacao,
  selecionada,
  destino,
  aoSelecionar,
  podeEditar,
  aoEditarLocalizacao,
  aoCentralizar,
  aoTracarLigacao,
}: Pick<Comuns, 'aoSelecionar' | 'podeEditar' | 'aoEditarLocalizacao' | 'aoCentralizar' | 'aoTracarLigacao'> & {
  item: ItemFila
  posicao: number
  situacao: SituacaoLocal
  selecionada: boolean
  destino: boolean
}) {
  const { lixeira, alertas, resumo } = item
  const primeiro = alertas[0] ?? null // o de maior severidade; a severidade já está no selo
  const localizada = situacao === 'localizada'
  const critico = item.prioridade === 'critico'

  return (
    <li
      data-prioridade={item.prioridade}
      data-destino={destino ? 'true' : undefined}
      aria-current={selecionada ? 'true' : undefined}
      className={cn(
        'rounded-xl border bg-card p-3.5 transition-shadow',
        selecionada ? 'border-roxo-borda shadow-[0_0_0_2px_var(--roxo-halo)]' : 'border-border',
        critico && !selecionada && 'border-barra-critico/40',
      )}
    >
      {/* Selecionar = destacar o marcador e centralizar o mapa. */}
      <button
        type="button"
        onClick={() => aoSelecionar(lixeira.id)}
        aria-label={`Selecionar ${lixeira.codigo} no mapa`}
        className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-tinta text-xs font-semibold text-forte tabular-nums"
          title="Posição na lista (ordem de leitura, não rota)"
        >
          {posicao}
        </span>
        <SeloEstado estado={item.prioridade} />
        <span className="text-base font-semibold text-forte">{lixeira.codigo}</span>
        <SeloOrigem origem={item.origem} codigoDispositivo={resumo?.dispositivo?.codigo} />
        {destino && <span className="rounded-full border border-roxo-borda px-2 py-0.5 text-[11px] font-semibold text-roxo-texto">Destino da ligação</span>}
      </button>

      {/* O essencial: a ocupação operacional (a do Laravel) com a barra; embaixo, idade da leitura, idade do alerta e
          conectividade, esta discreta (o detalhe do último contato fica no tooltip). Sem caixa de aviso de offline. */}
      <div className="mt-2.5 flex items-center gap-3">
        {item.ocupacao !== null ? (
          <>
            <span className="text-xl leading-none font-semibold text-forte tabular-nums">{item.ocupacao}%</span>
            {resumo && <BarraOcupacao valor={item.ocupacao} estado={resumo.estado} className="flex-1" />}
          </>
        ) : (
          <span className="text-[13px] text-muted-foreground">{item.visao.tipo === 'aguardando' ? TEXTO_AGUARDANDO : 'Sem leitura'}</span>
        )}
      </div>
      <RotuloOcupacao visao={item.visao} className="mt-1" />

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {item.ocupacao !== null && item.medidoEm && item.visao.tipo === 'medida' && (
            <>
              <TempoRelativo iso={item.medidoEm} prefixo="Leitura" detalhe="quando o dispositivo mediu (medido_em)" />
              {primeiro && ' · '}
            </>
          )}
          {primeiro && <TempoRelativo iso={primeiro.aberto_em} prefixo="Alerta" detalhe="medido_em da leitura que confirmou o alerta" />}
          {primeiro?.reconhecido_em && ' · reconhecido'}
        </span>
        {resumo ? <IndicadorConectividade dispositivo={resumo.dispositivo} className="text-xs" /> : <span>Verificando…</span>}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="default">
          <Link to={`/lixeiras/${lixeira.id}`} aria-label="Abrir detalhe">
            <ExternalLink /> Detalhe
          </Link>
        </Button>
        {localizada ? (
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => aoCentralizar(lixeira.id)} aria-label="Centralizar no mapa">
              <Crosshair /> Centralizar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => aoTracarLigacao(lixeira.id)}
              aria-label={`Traçar ligação até ${lixeira.codigo}`}
            >
              <Waypoints /> Traçar ligação
            </Button>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPinOff className="size-3.5" aria-hidden />
            {situacao === 'desconhecida' ? 'Verificando localização…' : 'Localização não cadastrada'}
          </span>
        )}
        {podeEditar && situacao === 'sem_localizacao' && (
          <Button type="button" size="sm" variant="outline" onClick={() => aoEditarLocalizacao(lixeira.id)}>
            <MapPin /> Definir localização
          </Button>
        )}
      </div>
    </li>
  )
}
