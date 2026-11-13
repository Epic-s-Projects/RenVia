import { memo, useId, useMemo } from 'react'
import { Area, CartesianGrid, ComposedChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Limiares } from '@/api/tipos'
import { usaMovimentoReduzido } from '@/lib/animacao'
import { formatarDiaHoraSegundos, formatarMarcaEixo } from '@/lib/tempo'
import { type PeriodoGrafico, marcasDoEixo } from './periodos'
import { type PontoSerie, type SerieOcupacao } from './serie'

/*
 * Gráfico de ocupação (Recharts). Carregado sob demanda (React.lazy em PainelHistorico): a biblioteca
 * não entra no bundle do login nem das outras telas.
 *
 * Regras de integridade: o eixo X é `medido_em`; linhas interrompem nas lacunas (sem interpolar);
 * real e simulado são séries separadas (a simulada é tracejada: origem pela FORMA, não só pela cor);
 * os limiares vêm da lixeira, nunca fixos aqui.
 */

/** Acima disto o gráfico é desenhado direto, sem animação de entrada. */
const LIMITE_PONTOS_ANIMADOS = 300

/*
 * Cores = variáveis CSS do tema (index.css), passadas como `var(...)` aos atributos SVG: a troca de
 * tema repinta o gráfico na hora, sem re-render e sem reconstruir nada (o Recharts só repassa o texto).
 */
const COR = {
  real: 'var(--grafico-real)',
  simulado: 'var(--grafico-simulado)',
  atencao: 'var(--grafico-atencao)',
  atencaoTexto: 'var(--grafico-atencao-texto)',
  critico: 'var(--grafico-critico)',
  grade: 'var(--grafico-grade)',
  texto: 'var(--grafico-texto)',
  contorno: 'var(--grafico-contorno)',
}

interface Props {
  serie: SerieOcupacao
  periodo: PeriodoGrafico
  /** Período efetivo devolvido pela API (ms), que define os extremos do eixo X. */
  de: number
  ate: number
  limiares: Limiares
  carregando: boolean
}

interface PropsPonto {
  cx?: number
  cy?: number
  payload?: unknown
}

function PontoIsolado({ cx, cy, payload, stroke }: PropsPonto & { stroke?: string }) {
  if (!(payload as PontoSerie | undefined)?.isolado || cx === undefined || cy === undefined) return <g />
  return <circle cx={cx} cy={cy} r={5.5} fill={stroke} stroke={COR.contorno} strokeWidth={2} />
}

// Constantes de módulo: props estáveis evitam que o Recharts reprocesse (e reinicie a animação) a cada render.
const MARCADOR_REAL = { r: 3.5, fill: COR.real, stroke: COR.contorno, strokeWidth: 1.5 }
const MARCADOR_SIMULADO = { r: 3.5, fill: COR.simulado, stroke: COR.contorno, strokeWidth: 1.5 }
const ATIVO_REAL = { r: 5, fill: COR.real, stroke: COR.contorno, strokeWidth: 2 }
const ATIVO_SIMULADO = { r: 5, fill: COR.simulado, stroke: COR.contorno, strokeWidth: 2 }
const CURSOR = { stroke: COR.simulado, strokeDasharray: '3 3' }
const MARGEM = { top: 12, right: 12, bottom: 0, left: 0 }
const MARCAS_Y = [0, 25, 50, 75, 100]
const DOMINIO_Y: [number, number] = [0, 100]
const formatarY = (v: number) => `${v}%`
const IsoladoReal = (p: PropsPonto) => <PontoIsolado {...p} stroke={COR.real} />
const IsoladoSimulado = (p: PropsPonto) => (
  <PontoIsolado {...p} stroke={COR.simulado} />
)

function DicaDoGrafico({ active, payload }: { active?: boolean; payload?: { payload: PontoSerie }[] }) {
  const ponto = active ? payload?.[0]?.payload : undefined
  const leitura = ponto?.leitura
  if (!ponto || !leitura) return null
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2.5 text-xs shadow-lg">
      <p className="font-semibold text-forte tabular-nums">{formatarDiaHoraSegundos(ponto.t)}</p>
      <p className="mt-1 text-[22px] leading-none font-semibold text-forte tabular-nums">
        {leitura.derivado.ocupacao_pct}
        <span className="ml-0.5 text-sm font-medium text-muted-foreground">%</span>
      </p>
      <dl className="mt-2 space-y-0.5 text-muted-foreground">
        <div className="flex justify-between gap-4">
          <dt>Dispositivo</dt>
          <dd className="font-medium text-foreground">
            {leitura.dispositivo.codigo} · {leitura.dispositivo.tipo === 'real' ? 'real' : 'simulado'}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>Distância</dt>
          <dd className="font-medium text-foreground tabular-nums">{leitura.bruto.distancia_mm} mm</dd>
        </div>
      </dl>
    </div>
  )
}

function GraficoOcupacaoBase({ serie, periodo, de, ate, limiares, carregando }: Props) {
  const idGradiente = useId().replace(/:/g, '')
  const marcas = useMemo(() => marcasDoEixo(de, ate, periodo), [de, ate, periodo])
  const temReal = serie.tipos.includes('real')
  const temSimulado = serie.tipos.includes('simulado')
  // Pouco dado: marcadores em todos os pontos, para a série não parecer vazia.
  const poucos = serie.quantidade <= 40
  // Sem animação: enquanto as páginas chegam (reanimaria a cada página), com movimento reduzido e com
  // séries longas (o Recharts recalcula o traçado a cada quadro; com ~2 mil pontos tracejados a aba trava).
  const animar = !carregando && !usaMovimentoReduzido() && serie.quantidade <= LIMITE_PONTOS_ANIMADOS

  return (
    <div className="h-[260px] w-full sm:h-[320px]" role="img" aria-label={`Gráfico de ocupação com ${serie.quantidade} leituras no período`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={serie.pontos} margin={MARGEM}>
          <defs>
            <linearGradient id={`g-${idGradiente}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COR.real} stopOpacity={0.22} />
              <stop offset="100%" stopColor={COR.real} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={COR.grade} strokeOpacity={0.7} vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={[de, ate]}
            ticks={marcas}
            tickFormatter={(t: number) => formatarMarcaEixo(t, periodo === '24h')}
            tick={{ fill: COR.texto, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: COR.grade }}
            allowDataOverflow
            minTickGap={24}
          />
          <YAxis
            domain={DOMINIO_Y}
            ticks={MARCAS_Y}
            tickFormatter={formatarY}
            tick={{ fill: COR.texto, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={42}
          />

          {/* Histerese: o alerta abre na linha cheia e só fecha abaixo do limite da faixa. */}
          <ReferenceArea y1={limiares.atencao.fecha} y2={limiares.atencao.abre} fill={COR.atencao} fillOpacity={0.1} ifOverflow="hidden" />
          <ReferenceArea y1={limiares.critico.fecha} y2={limiares.critico.abre} fill={COR.critico} fillOpacity={0.09} ifOverflow="hidden" />
          <ReferenceLine
            y={limiares.atencao.abre}
            stroke={COR.atencao}
            strokeWidth={1.25}
            label={{ value: `Atenção ${limiares.atencao.abre}%`, position: 'insideTopLeft', fill: COR.atencaoTexto, fontSize: 11, fontWeight: 600 }}
          />
          <ReferenceLine
            y={limiares.critico.abre}
            stroke={COR.critico}
            strokeWidth={1.25}
            label={{ value: `Crítico ${limiares.critico.abre}%`, position: 'insideTopLeft', fill: COR.critico, fontSize: 11, fontWeight: 600 }}
          />

          <Tooltip content={<DicaDoGrafico />} cursor={CURSOR} isAnimationActive={false} />

          {temReal && (
            <Area
              dataKey="real"
              name="Dispositivo real"
              type="linear"
              stroke={COR.real}
              strokeWidth={2}
              fill={`url(#g-${idGradiente})`}
              connectNulls={false}
              dot={poucos ? MARCADOR_REAL : IsoladoReal}
              activeDot={ATIVO_REAL}
              isAnimationActive={animar}
              animationDuration={600}
            />
          )}
          {temSimulado && (
            <Area
              dataKey="simulado"
              name="Dispositivo simulado"
              type="linear"
              stroke={COR.simulado}
              strokeWidth={2}
              strokeDasharray="6 4"
              fill={COR.simulado}
              fillOpacity={0.07}
              connectNulls={false}
              dot={poucos ? MARCADOR_SIMULADO : IsoladoSimulado}
              activeDot={ATIVO_SIMULADO}
              isAnimationActive={animar}
              animationDuration={600}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

/** `memo`: o painel re-renderiza com frequência (relógio, progresso); o gráfico só quando seus dados mudam. */
export const GraficoOcupacao = memo(GraficoOcupacaoBase)

export default GraficoOcupacao
