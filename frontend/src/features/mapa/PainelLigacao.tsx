import { Crosshair, Eraser, Flag, Info, MapPin, Waypoints } from 'lucide-react'
import type { LixeiraResumo } from '@/api/tipos'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatarDistancia } from './distancia'
import { AVISO_LIGACAO, type DestinoEscolhido, type Ligacao } from './ligacao'
import { type Coordenadas, formatarCoordenadas } from './localizacao'
import { TEXTO_AGUARDANDO, valorOperacional, visaoOcupacao } from '@/features/lixeiras/ocupacao'
import type { ItemFila } from './prioridades'

/**
 * Painel da LIGAÇÃO INDICATIVA (Etapa 31): escolher o ponto de partida, traçar a ligação até a lixeira mais
 * prioritária (ou até a escolhida na fila) e ver o que a linha representa. É uma linha reta e um número
 * (distância em linha reta, Haversine): NÃO é percurso, não tem tempo de caminhada e não promete rota.
 * Tudo aqui é estado do React; nada é gravado.
 */
export function PainelLigacao({
  origem,
  escolhendoOrigem,
  aoAlternarEscolha,
  prioritaria,
  aoTracarPrioritaria,
  destino,
  resumoDoDestino,
  itemDoDestino,
  ehPrioritario,
  ligacao,
  aviso,
  aoLimpar,
  className,
}: {
  origem: Coordenadas | null
  escolhendoOrigem: boolean
  aoAlternarEscolha: () => void
  /** O destino prioritário da fila INTEIRA (sem filtros): o primeiro da lista de prioridades. */
  prioritaria: ItemFila | null
  aoTracarPrioritaria: () => void
  destino: DestinoEscolhido | null
  resumoDoDestino: LixeiraResumo | null
  /** A entrada atual da fila para o destino, ou `null` se ele já não está na fila (alerta resolvido). */
  itemDoDestino: ItemFila | null
  ehPrioritario: boolean
  ligacao: Ligacao | null
  aviso: string | null
  aoLimpar: () => void
  className?: string
}) {
  const ocupacao = resumoDoDestino ? valorOperacional(visaoOcupacao(resumoDoDestino)) : null
  const leitura = resumoDoDestino?.ultima_leitura ?? null

  return (
    <section aria-label="Ligação até a lixeira" className={cn('rounded-xl border border-border bg-card p-4', className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-forte">
          <Waypoints className="size-4 text-roxo-texto" aria-hidden /> Ligação até a lixeira
        </h2>
        <p className="text-[12.5px] text-muted-foreground">Linha reta indicativa, não um percurso.</p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" aria-pressed={escolhendoOrigem} onClick={aoAlternarEscolha}>
          <MapPin /> {escolhendoOrigem ? 'Cancelar escolha do ponto de partida' : origem ? 'Alterar ponto de partida' : 'Selecionar ponto de partida'}
        </Button>
        <Button type="button" size="sm" variant="default" onClick={aoTracarPrioritaria} disabled={prioritaria === null}>
          <Flag /> Traçar ligação até a mais prioritária
        </Button>
        {destino && (
          <Button type="button" size="sm" variant="ghost" onClick={aoLimpar}>
            <Eraser /> Limpar ligação
          </Button>
        )}
      </div>

      <p className="mt-2 text-[12.5px] text-muted-foreground">
        {prioritaria ? (
          <>
            Mais prioritária agora: <strong className="font-semibold text-foreground">{prioritaria.lixeira.codigo}</strong> (
            {prioritaria.ocupacao !== null ? <>{prioritaria.ocupacao}% de ocupação</> : 'ocupação não confirmada'}).
          </>
        ) : (
          'Não há pontos na fila de prioridades: nenhuma lixeira para ligar.'
        )}
      </p>

      {origem && (
        <p className="mt-2 text-[13px]">
          <span className="text-muted-foreground">Ponto de partida:</span> <span className="font-mono text-[12px] font-medium tabular-nums">{formatarCoordenadas(origem)}</span>
          {!destino && <span className="text-muted-foreground"> (mantido para a próxima ligação)</span>}
        </p>
      )}

      {escolhendoOrigem && (
        <p role="status" className="mt-2 flex items-start gap-1.5 rounded-md border-l-4 border-roxo-borda bg-tinta px-3 py-2 text-[13px] font-medium text-forte">
          <MapPin className="mt-0.5 size-4 shrink-0 text-roxo-texto" aria-hidden />
          <span>
            {destino && resumoDoDestino && <>Destino: {resumoDoDestino.codigo}. </>}
            Clique no mapa para escolher o ponto de partida, ou use “Usar o centro do mapa”.
          </span>
        </p>
      )}
      {aviso && (
        <p role="status" className="mt-2 flex items-start gap-1.5 rounded-md border-l-4 border-status-atencao bg-status-atencao/20 px-3 py-2 text-[13px] font-semibold text-atencao-fg">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {aviso}
        </p>
      )}

      {destino && !escolhendoOrigem && !origem && !aviso && (
        <p role="status" className="mt-2 text-[13px] font-medium text-forte">
          Destino: {resumoDoDestino?.codigo ?? 'lixeira'}. Falta o ponto de partida: selecione-o no mapa para ver a ligação.
        </p>
      )}

      {destino && resumoDoDestino && (
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 border-t border-border pt-3 text-[13px] sm:grid-cols-2" aria-label="Dados da ligação">
          <div>
            <dt className="text-xs text-muted-foreground">Destino</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[15px] font-semibold text-forte">{resumoDoDestino.codigo}</span>
              <SeloOrigem origem={resumoDoDestino.origem} codigoDispositivo={resumoDoDestino.dispositivo?.codigo} />
            </dd>
            <dd className="mt-1 text-xs text-muted-foreground">
              {ehPrioritario ? 'Destino prioritário.' : destino.manual ? 'Escolhido na fila.' : 'Já não é o mais prioritário (a fila mudou).'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Finalidade</dt>
            <dd className="mt-0.5 font-medium">
              {itemDoDestino === null ? <span className="font-normal text-muted-foreground">Sem alerta aberto na fila no momento</span> : 'Coleta'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Estado</dt>
            <dd className="mt-1">
              <SeloEstado estado={resumoDoDestino.estado} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Ocupação</dt>
            <dd className="mt-0.5 flex items-center gap-2 font-medium">
              {ocupacao !== null ? (
                <>
                  <span className="tabular-nums">{ocupacao}%</span>
                  <BarraOcupacao valor={ocupacao} estado={resumoDoDestino.estado} className="w-24" />
                </>
              ) : (
                <span className="font-normal text-muted-foreground">{leitura ? TEXTO_AGUARDANDO : 'Sem leitura'}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Dado</dt>
            <dd className="mt-0.5 font-medium">
              {leitura ? (
                <>
                  Última medição:{' '}
                  <TempoRelativo iso={leitura.medido_em} className="font-normal text-muted-foreground" detalhe="quando o dispositivo mediu (medido_em)" />
                </>
              ) : (
                <span className="font-normal text-muted-foreground">—</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Conectividade</dt>
            <dd className="mt-0.5">
              <IndicadorConectividade dispositivo={resumoDoDestino.dispositivo} />
            </dd>
          </div>
          {ligacao && ligacao.distanciaM !== null && (
            <div>
              <dt className="text-xs text-muted-foreground">Distância em linha reta</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 text-[15px] font-semibold text-forte tabular-nums">
                <Crosshair className="size-4 text-roxo-texto" aria-hidden />
                {formatarDistancia(ligacao.distanciaM)}
              </dd>
            </div>
          )}
        </dl>
      )}

      {(destino || ligacao) && (
        <p className="mt-3 flex items-start gap-1.5 rounded-md bg-tinta-fraca px-3 py-2 text-[12.5px] leading-snug text-forte">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden />
          {AVISO_LIGACAO}
        </p>
      )}
    </section>
  )
}
