import { Link } from 'react-router'
import { CircleCheck, Crosshair, ExternalLink, FlaskConical, MapPin, MapPinOff, RadioTower, SearchX, Waypoints } from 'lucide-react'
import { Moldura } from '@/components/dominio/Moldura'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { ROTULO_ESTADO } from '@/features/lixeiras/apresentacao'
import { cn } from '@/lib/utils'
import { formatarDiaHora } from '@/lib/tempo'
import type { SituacaoLocal } from './pontos'
import { type GrupoFila, type ItemFila, dividirFila } from './prioridades'

/**
 * Prioridades de coleta (Etapa 25; dois grupos na Etapa 31): a ordem em que os pontos com alerta ABERTO
 * merecem atenção, separados em "Precisam de coleta" (dispositivo online, com comunicação recente) e
 * "Precisam de verificação" (offline, nunca comunicou ou sem dispositivo). O grupo vem da conectividade e
 * não prova que a última medição seja recente. Não é rota, trajeto, sequência de paradas nem ETA: o RenVia
 * não calcula nada disso. As regras de agrupamento e ordenação estão em prioridades.ts.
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
  ...comum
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
        titulo="Nenhum alerta aberto exige atenção no momento"
        texto="A fila é montada só com alertas abertos de nível atenção ou crítico. O RenVia continuará exibindo aqui as novas ocorrências quando forem registradas."
      />
    )
  }

  const grupos = dividirFila(itens)

  return (
    <div role="group" aria-label="Fila de prioridades" className="space-y-6">
      <Grupo
        grupo="coleta"
        titulo="Precisam de coleta"
        descricao="Dispositivo com comunicação recente. Estar online indica comunicação recente do dispositivo, mas não garante que a última medição seja recente. Da mais cheia para a menos cheia."
        vazio="Nenhum ponto com comunicação recente precisa de coleta agora."
        itens={grupos.coleta}
        {...comum}
      />
      <Grupo
        grupo="verificacao"
        titulo="Precisam de verificação"
        descricao="Sem comunicação recente: a ocupação é a última registrada e pode ter mudado. Verifique no local. Da mais cheia para a menos cheia."
        vazio="Nenhum ponto está sem comunicação recente."
        itens={grupos.verificacao}
        {...comum}
      />
    </div>
  )
}

function Grupo({
  grupo,
  titulo,
  descricao,
  vazio,
  itens,
  situacoes,
  selecionadaId,
  destinoId,
  ...acoes
}: Comuns & { grupo: GrupoFila; titulo: string; descricao: string; vazio: string; itens: readonly ItemFila[] }) {
  return (
    <section aria-label={titulo} data-grupo={grupo}>
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-forte">
        {titulo}
        <span className="rounded-full bg-tinta px-2 py-0.5 text-xs font-semibold text-forte tabular-nums" aria-label={`${itens.length} ${itens.length === 1 ? 'ponto' : 'pontos'}`}>
          {itens.length}
        </span>
      </h3>
      <p className="mt-1 mb-3 text-[12.5px] leading-snug text-muted-foreground">{descricao}</p>
      {itens.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-[13px] text-muted-foreground">{vazio}</p>
      ) : (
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
      )}
    </section>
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
  const localizada = situacao === 'localizada'
  const critico = item.prioridade === 'critico'
  const verificacao = item.grupo === 'verificacao'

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
          title="Posição no grupo (ordem de leitura, não rota)"
        >
          {posicao}
        </span>
        <SeloEstado estado={item.prioridade} />
        <span className="text-base font-semibold text-forte">{lixeira.codigo}</span>
        <SeloOrigem origem={item.origem} codigoDispositivo={resumo?.dispositivo?.codigo} />
        {destino && <span className="rounded-full border border-roxo-borda px-2 py-0.5 text-[11px] font-semibold text-roxo-texto">Destino da ligação</span>}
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
          <dt className="text-xs text-muted-foreground">{verificacao ? 'Última ocupação registrada' : 'Última medição'}</dt>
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

      {verificacao && <AvisoDeVerificacao item={item} />}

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
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => aoCentralizar(lixeira.id)}>
              <Crosshair /> Centralizar no mapa
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => aoTracarLigacao(lixeira.id)}
              aria-label={`Traçar ligação até ${lixeira.codigo}${verificacao ? ' (verificação)' : ''}`}
            >
              <Waypoints /> Traçar ligação{verificacao ? ' para verificação' : ''}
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

/**
 * Por que o ponto está em "Precisam de verificação". A ocupação é SEMPRE apresentada como a última
 * registrada (de antes do silêncio), nunca como uma medição atual.
 */
function AvisoDeVerificacao({ item }: { item: ItemFila }) {
  const dispositivo = item.resumo?.dispositivo ?? null
  const motivo =
    item.conectividade === 'offline' ? (
      <>
        Dispositivo offline
        {dispositivo?.ultimo_contato_em && (
          <>
            {' — sem comunicação '}
            <TempoRelativo iso={dispositivo.ultimo_contato_em} detalhe="último contato com o servidor (ultimo_contato_em)" />
          </>
        )}
        .
      </>
    ) : item.conectividade === 'nunca_comunicou' ? (
      <>O dispositivo ainda nunca se comunicou.</>
    ) : (
      <>Esta lixeira está sem dispositivo instalado.</>
    )
  return (
    <p className="mt-2.5 flex items-start gap-1.5 rounded-md bg-status-critico/15 px-2.5 py-1.5 text-[12.5px] leading-snug font-medium text-critico-fg">
      <RadioTower className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        {item.ocupacao !== null ? <>Última ocupação registrada: {item.ocupacao}%. </> : <>Sem ocupação registrada. </>}
        {motivo} É necessário verificar a situação no local: este valor não é uma medição atual.
      </span>
    </p>
  )
}
