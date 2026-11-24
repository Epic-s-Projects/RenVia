import { Suspense, lazy, useMemo } from 'react'
import { ChartNoAxesColumn, CloudOff, RefreshCw, TableProperties } from 'lucide-react'
import type { Leitura, LixeiraDetalhe } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { Segmentado } from '@/components/dominio/Segmentado'
import { SeloOrigem } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatarDataHora, formatarDiaHora, formatarDuracao, formatarRelativo, useAgora } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { Secao } from '../detalhe/componentes/Cartoes'
import { visaoOcupacao } from '../ocupacao'
import { useHistoricoLeituras } from './leituras'
import { FATOR_LACUNA, prepararSerie } from './serie'
import { PERIODOS, type PeriodoGrafico, ROTULO_PERIODO } from './periodos'

// Recharts só é baixado quando este painel aparece (não entra no login nem nas outras telas).
const GraficoOcupacao = lazy(() => import('./GraficoOcupacao'))

function EsqueletoGrafico() {
  return (
    <div aria-busy="true" aria-label="Carregando gráfico" className="h-[260px] w-full sm:h-[320px]">
      <div className="flex h-full gap-3">
        <div className="flex flex-col justify-between py-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-3 w-8" />
          ))}
        </div>
        <Skeleton className="h-full flex-1 rounded-lg" />
      </div>
    </div>
  )
}

/** O relógio vive numa folha: só este texto re-renderiza a cada segundo, nunca o gráfico. */
function AtualizadoHa({ instante, carregando }: { instante: number; carregando: boolean }) {
  const agora = useAgora(1000)
  return <span className="tabular-nums">{carregando ? 'Carregando…' : `Atualizado ${formatarRelativo(instante, agora)}`}</span>
}

export function PainelHistorico({
  lixeira,
  periodo,
  aoMudarPeriodo,
}: {
  lixeira: LixeiraDetalhe
  periodo: PeriodoGrafico
  aoMudarPeriodo: (p: PeriodoGrafico) => void
}) {
  const consulta = useHistoricoLeituras(lixeira.id, periodo)
  const historico = consulta.data

  const serie = useMemo(() => (historico ? prepararSerie(historico.leituras, lixeira.intervalo_envio_s) : null), [historico, lixeira.intervalo_envio_s])
  const carregando = consulta.isFetching
  const emProgresso = carregando && historico !== undefined && historico.ultimaPagina > 1 && historico.paginaAtual < historico.ultimaPagina
  // Etapa 35: uma coleta depois da última medição NÃO é um ponto do gráfico (nem o 0 % operacional): a série só tem leituras do sensor.
  const visao = visaoOcupacao(lixeira)

  return (
    <Secao titulo="Histórico de ocupação" icone={<ChartNoAxesColumn className="size-4" />}>
      <div className="-mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmentado rotulo="Período do gráfico" valor={periodo} onChange={aoMudarPeriodo} opcoes={PERIODOS.map((p) => ({ valor: p, rotulo: ROTULO_PERIODO[p] }))} />
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {consulta.dataUpdatedAt > 0 && <AtualizadoHa instante={consulta.dataUpdatedAt} carregando={carregando} />}
          <Button variant="ghost" size="icon-sm" onClick={() => void consulta.refetch()} disabled={carregando} aria-label="Atualizar histórico" title="Atualizar histórico">
            <RefreshCw className={cn('size-4', carregando && 'motion-safe:animate-spin')} />
          </Button>
        </div>
      </div>

      {(visao.tipo === 'esvaziada' || visao.tipo === 'aguardando') && (
        <p className="mb-3 text-[12px] leading-relaxed text-muted-foreground" data-testid="nota-grafico-coleta">
          O gráfico mostra só medições do sensor. A coleta de {formatarDataHora(visao.coletaEm)} (veja o histórico de coletas) não é uma leitura e não aparece na série
          {visao.tipo === 'esvaziada' ? ': o 0 % operacional também não é um ponto do gráfico.' : '.'}
        </p>
      )}

      {emProgresso && historico && (
        <div className="mb-3" role="status">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-trilho"
            role="progressbar"
            aria-label="Progresso do carregamento das leituras"
            aria-valuemin={0}
            aria-valuemax={historico.ultimaPagina}
            aria-valuenow={historico.paginaAtual}
          >
            <div
              className="h-full origin-left rounded-full bg-verde-700 transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${historico.paginaAtual / historico.ultimaPagina})` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            Carregando leituras: página {historico.paginaAtual} de {historico.ultimaPagina} · {historico.leituras.length.toLocaleString('pt-BR')} de{' '}
            {historico.total.toLocaleString('pt-BR')}. O gráfico já mostra o que chegou.
          </p>
        </div>
      )}

      <Corpo
        lixeira={lixeira}
        periodo={periodo}
        consulta={consulta}
        serie={serie}
        aoMudarPeriodo={aoMudarPeriodo}
      />
    </Secao>
  )
}

function Corpo({
  lixeira,
  periodo,
  consulta,
  serie,
  aoMudarPeriodo,
}: {
  lixeira: LixeiraDetalhe
  periodo: PeriodoGrafico
  consulta: ReturnType<typeof useHistoricoLeituras>
  serie: ReturnType<typeof prepararSerie> | null
  aoMudarPeriodo: (p: PeriodoGrafico) => void
}) {
  const historico = consulta.data

  if (consulta.isPending || !historico || !serie) {
    if (consulta.isError) {
      return (
        <Moldura
          compacta
          icone={<CloudOff className="size-6" />}
          titulo="Não foi possível carregar o histórico"
          texto="A consulta de leituras falhou. Os demais dados da lixeira continuam disponíveis."
          acao={
            <Button variant="outline" onClick={() => void consulta.refetch()} disabled={consulta.isFetching}>
              <RefreshCw className="size-4" /> Tentar novamente
            </Button>
          }
        />
      )
    }
    return <EsqueletoGrafico />
  }

  // Falha ao ATUALIZAR com dados já na tela: mantém o gráfico e avisa.
  const avisoDeFalha = consulta.isError ? (
    <p role="alert" className="mb-3 rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 px-3 py-2 text-sm text-atencao-fg">
      Não foi possível atualizar o histórico. O gráfico mostra o que foi carregado antes.
    </p>
  ) : null

  if (serie.quantidade === 0 && !consulta.isFetching) {
    const ultima = lixeira.ultima_leitura
    return (
      <>
        {avisoDeFalha}
        <Moldura
          compacta
          icone={<ChartNoAxesColumn className="size-6" />}
          titulo="Nenhuma leitura neste período"
          texto={
            ultima ? (
              <>
                A última leitura desta lixeira é de <strong className="font-medium text-foreground">{formatarDataHora(ultima.medido_em)}</strong>
                {periodo !== '31d' ? '. Experimente um período maior.' : ', fora dos últimos 31 dias.'}
              </>
            ) : (
              'Esta lixeira ainda não recebeu nenhuma medição. O gráfico aparece quando o primeiro dispositivo enviar dados.'
            )
          }
          acao={
            periodo !== '31d' ? (
              <Button variant="outline" onClick={() => aoMudarPeriodo(periodo === '24h' ? '7d' : '31d')}>
                Ver {periodo === '24h' ? '7 dias' : '31 dias'}
              </Button>
            ) : undefined
          }
        />
      </>
    )
  }

  const de = historico.periodo ? Date.parse(historico.periodo.de) : (serie.pontos[0]?.t ?? 0)
  const ate = historico.periodo ? Date.parse(historico.periodo.ate) : (serie.pontos.at(-1)?.t ?? 0)
  const somenteSimulado = serie.tipos.length === 1 && serie.tipos[0] === 'simulado'
  const somenteReal = serie.tipos.length === 1 && serie.tipos[0] === 'real'
  const misturado = serie.tipos.length > 1

  return (
    <>
      {avisoDeFalha}
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted-foreground">
        <span className="tabular-nums">
          <strong className="font-semibold text-foreground">{serie.quantidade.toLocaleString('pt-BR')}</strong>{' '}
          {serie.quantidade === 1 ? 'leitura' : 'leituras'} · {formatarDiaHora(historico.periodo?.de ?? new Date(de).toISOString())} →{' '}
          {formatarDiaHora(historico.periodo?.ate ?? new Date(ate).toISOString())}
        </span>
        {somenteSimulado && (
          <span className="inline-flex items-center gap-1.5">
            <SeloOrigem origem="simulado" /> dados gerados pelo simulador
          </span>
        )}
        {somenteReal && (
          <span className="inline-flex items-center gap-1.5">
            <SeloOrigem origem="real" /> dados medidos por sensor físico
          </span>
        )}
        {misturado && (
          <span className="flex items-center gap-4" aria-label="Legenda">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-5 rounded bg-[var(--grafico-real)]" aria-hidden /> Dispositivo real
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-5 border-t-2 border-dashed border-[var(--grafico-simulado)]" aria-hidden /> Dispositivo simulado
            </span>
          </span>
        )}
      </div>

      <Suspense fallback={<EsqueletoGrafico />}>
        <GraficoOcupacao serie={serie} periodo={periodo} de={de} ate={ate} limiares={lixeira.limiares} carregando={consulta.isFetching} />
      </Suspense>

      <ul className="mt-4 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
        <li>
          Faixas coloridas: o alerta <strong className="font-medium text-foreground">abre</strong> na linha cheia ({lixeira.limiares.atencao.abre}% atenção,{' '}
          {lixeira.limiares.critico.abre}% crítico) e só <strong className="font-medium text-foreground">fecha</strong> abaixo do limite inferior da faixa (
          {lixeira.limiares.atencao.fecha}% e {lixeira.limiares.critico.fecha}%).
        </li>
        {serie.quantidade === 1 && (
          <li className="rounded-md bg-muted px-3 py-2">
            Há apenas <strong className="font-medium text-foreground">1 leitura</strong> neste período; ela é o único ponto do gráfico. Nada foi
            interpolado nem preenchido.
          </li>
        )}
        {serie.lacunas > 0 && (
          <li>
            {serie.lacunas === 1 ? '1 intervalo' : `${serie.lacunas} intervalos`} sem leituras por mais de{' '}
            {formatarDuracao(FATOR_LACUNA * lixeira.intervalo_envio_s)} {serie.lacunas === 1 ? 'aparece' : 'aparecem'} como quebra na linha. Nada foi
            preenchido.
          </li>
        )}
        {misturado && (
          <li>Neste período a lixeira teve dispositivos reais e simulados. Cada tipo é uma série própria e as duas nunca se ligam.</li>
        )}
      </ul>

      <TabelaDoGrafico leituras={historico.leituras} />
    </>
  )
}

/** Alternativa em tabela ao gráfico (acessibilidade): as 100 leituras mais recentes do período. */
function TabelaDoGrafico({ leituras }: { leituras: Leitura[] }) {
  const recentes = leituras.slice(-100).reverse()
  if (recentes.length === 0) return null
  return (
    <details className="group mt-4 rounded-lg border border-border">
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium text-marca-media select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <TableProperties className="size-4" aria-hidden />
        Ver como tabela
        <span className="text-xs font-normal text-muted-foreground">(até 100 mais recentes)</span>
      </summary>
      <div className="max-h-72 overflow-auto border-t border-border">
        <table className="w-full text-[13px] tabular-nums">
          <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-1.5 text-left font-medium">Medido em</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">Ocupação</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">Distância</th>
              <th scope="col" className="px-3 py-1.5 text-left font-medium">Dispositivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {recentes.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-1.5">{formatarDataHora(l.medido_em)}</td>
                <td className="px-3 py-1.5 text-right">{l.derivado.ocupacao_pct}%</td>
                <td className="px-3 py-1.5 text-right">{l.bruto.distancia_mm} mm</td>
                <td className="px-3 py-1.5">
                  {l.dispositivo.codigo} <span className="text-muted-foreground">({l.dispositivo.tipo})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
