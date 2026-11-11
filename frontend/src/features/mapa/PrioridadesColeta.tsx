import { Link } from 'react-router'
import { CircleCheck, Crosshair, ExternalLink, FlaskConical, MapPin, MapPinOff, RadioTower, SearchX } from 'lucide-react'
import { Moldura } from '@/components/dominio/Moldura'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { ROTULO_ESTADO } from '@/features/lixeiras/apresentacao'
import { cn } from '@/lib/utils'
import { formatarDiaHora } from '@/lib/tempo'
import type { SituacaoLocal } from './pontos'
import type { ItemFila } from './prioridades'

/**
 * Prioridades de coleta (Etapa 25): a ordem em que os pontos com alerta ABERTO merecem atenção. Não é
 * rota, trajeto, sequência de paradas nem ETA: o RenVia não calcula nada disso. As regras de agrupamento
 * e ordenação estão em prioridades.ts.
 */
export function PrioridadesColeta({
  itens,
  situacoes,
  selecionadaId,
  aoSelecionar,
  podeEditar,
  aoEditarLocalizacao,
  aoCentralizar,
  filtrado,
}: {
  itens: readonly ItemFila[]
  situacoes: ReadonlyMap<number, SituacaoLocal>
  selecionadaId: number | null
  aoSelecionar: (id: number) => void
  podeEditar: boolean
  aoEditarLocalizacao: (id: number) => void
  aoCentralizar: (id: number) => void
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
        titulo="Nenhum alerta aberto exige atenção no momento"
        texto="A fila é montada só com alertas abertos de nível atenção ou crítico. O RenVia continuará exibindo aqui as novas ocorrências quando forem registradas."
      />
    )
  }

  return (
    <ol className="space-y-3" aria-label="Fila de prioridades de coleta">
      {itens.map((item, indice) => (
        <Linha
          key={item.lixeira.id}
          item={item}
          posicao={indice + 1}
          situacao={situacoes.get(item.lixeira.id) ?? 'desconhecida'}
          selecionada={item.lixeira.id === selecionadaId}
          aoSelecionar={aoSelecionar}
          podeEditar={podeEditar}
          aoEditarLocalizacao={aoEditarLocalizacao}
          aoCentralizar={aoCentralizar}
        />
      ))}
    </ol>
  )
}

function Linha({
  item,
  posicao,
  situacao,
  selecionada,
  aoSelecionar,
  podeEditar,
  aoEditarLocalizacao,
  aoCentralizar,
}: {
  item: ItemFila
  posicao: number
  situacao: SituacaoLocal
  selecionada: boolean
  aoSelecionar: (id: number) => void
  podeEditar: boolean
  aoEditarLocalizacao: (id: number) => void
  aoCentralizar: (id: number) => void
}) {
  const { lixeira, alertas, resumo } = item
  const localizada = situacao === 'localizada'
  const critico = item.prioridade === 'critico'

  return (
    <li
      data-prioridade={item.prioridade}
      aria-current={selecionada ? 'true' : undefined}
      className={cn(
        'rounded-xl border bg-card p-3.5 transition-shadow',
        selecionada ? 'border-roxo shadow-[0_0_0_2px_rgb(155_47_232/0.25)]' : 'border-border',
        critico && !selecionada && 'border-barra-critico/40',
      )}
    >
      {/* Selecionar = destacar o marcador e centralizar o mapa. */}
      <button
        type="button"
        onClick={() => aoSelecionar(lixeira.id)}
        aria-label={`Selecionar ${lixeira.codigo} no mapa`}
        className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-verde-100 text-xs font-semibold text-verde-900 tabular-nums"
          title="Posição na fila (ordem de leitura, não rota)"
        >
          {posicao}
        </span>
        <SeloEstado estado={item.prioridade} />
        <span className="text-base font-semibold text-verde-900">{lixeira.codigo}</span>
        <SeloOrigem origem={item.origem} codigoDispositivo={resumo?.dispositivo?.codigo} />
      </button>

      {/* Contexto: um item por alerta aberto (o de maior severidade primeiro). Uma lixeira, uma entrada. */}
      <ul className="mt-2.5 space-y-0.5 text-[13px]">
        {alertas.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline gap-x-1.5 text-muted-foreground">
            <span className="font-medium text-foreground">{ROTULO_ESTADO[a.severidade]}</span>
            aberto em {formatarDiaHora(a.aberto_em)}
            <span>
              (<TempoRelativo iso={a.aberto_em} detalhe="medido_em da leitura que confirmou o alerta" />)
            </span>
            {a.reconhecido_em && <span className="text-xs">· reconhecido</span>}
          </li>
        ))}
      </ul>

      {/* A última medição e a comunicação são coisas diferentes. A ocupação é SEMPRE a da última medição, com a idade dela. */}
      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
        <div>
          <dt className="text-xs text-muted-foreground">Última medição</dt>
          <dd className="mt-0.5 flex items-center gap-2 font-medium">
            {item.ocupacao !== null && item.medidoEm ? (
              <>
                <span className="tabular-nums">{item.ocupacao}%</span>
                <TempoRelativo iso={item.medidoEm} className="font-normal text-muted-foreground" detalhe="quando o dispositivo mediu (medido_em)" />
              </>
            ) : (
              <span className="font-normal text-muted-foreground">Sem leitura</span>
            )}
          </dd>
          {item.ocupacao !== null && resumo && <BarraOcupacao valor={item.ocupacao} estado={resumo.estado} className="mt-1.5" />}
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Conectividade</dt>
          <dd className="mt-0.5">{resumo ? <IndicadorConectividade dispositivo={resumo.dispositivo} /> : <span className="text-muted-foreground">Verificando…</span>}</dd>
        </div>
      </dl>

      {item.precisaVerificar && (
        <p className="mt-2.5 flex items-start gap-1.5 rounded-md bg-status-critico/15 px-2.5 py-1.5 text-[12.5px] leading-snug font-medium text-status-critico-texto">
          <RadioTower className="mt-px size-3.5 shrink-0" aria-hidden />
          Sem telemetria recente: o alerta continua aberto e o ponto precisa de verificação. A ocupação acima é a de antes do silêncio, não uma medição atual.
        </p>
      )}

      {item.origem === 'simulado' && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-snug text-muted-foreground">
          <FlaskConical className="mt-px size-3.5 shrink-0" aria-hidden />
          Dados simulados: não é uma demanda física confirmada.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="default">
          <Link to={`/lixeiras/${lixeira.id}`}>
            <ExternalLink /> Abrir detalhe
          </Link>
        </Button>
        {localizada ? (
          <Button type="button" size="sm" variant="outline" onClick={() => aoCentralizar(lixeira.id)}>
            <Crosshair /> Centralizar no mapa
          </Button>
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
