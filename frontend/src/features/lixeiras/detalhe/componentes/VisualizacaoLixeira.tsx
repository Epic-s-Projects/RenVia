import { useEffect, useId, useState } from 'react'
import { Info, Ruler, TriangleAlert } from 'lucide-react'
import type { EstadoLixeira, LixeiraDetalhe } from '@/api/tipos'
import { TempoRelativo } from '@/components/dominio/indicadores'
import { usaMovimentoReduzido } from '@/lib/animacao'
import { formatarDataHora } from '@/lib/tempo'
import { type Esquema, LARGURA_TOPO, calcularEsquema, larguraEm, ySuperficieDe } from '../geometria2d'
import { Dado, Secao } from './Cartoes'

/**
 * Esquema 2D da lixeira em corte lateral (Etapa 25): MOSTRA como o HC-SR04, na tampa, mede a distância
 * até a superfície do conteúdo, e como essa distância vira a ocupação que o Laravel calculou.
 *
 *  - O Laravel calcula a ocupação (CLAUDE.md §11.4). O esquema só a REPRESENTA: a altura do
 *    preenchimento vem de `ocupacao_pct`; nada é recalculado aqui.
 *  - A distância bruta é exibida COMO FOI RECEBIDA e não move o desenho. Fora da faixa útil, o esquema
 *    avisa em vez de ajustar o desenho para a distância "caber".
 *  - Sem leitura: a estrutura aparece vazia e o texto diz "Sem leitura" (nunca 0 %).
 *  - É um ESQUEMA: a CF10 é afunilada e a silhueta é simplificada. A ocupação é por ALTURA, não por
 *    volume (texto explicativo ao lado do desenho).
 */

const COR_ESTADO: Record<EstadoLixeira, string> = {
  normal: 'var(--barra-normal)',
  atencao: 'var(--barra-atencao)',
  critico: 'var(--barra-critico)',
}
/*
 * Cores do esquema = variáveis CSS do tema (index.css), lidas direto nos atributos SVG: trocar o tema
 * repinta o desenho na hora, sem re-render. No tema claro cada uma vale o que valia antes da Etapa 26.
 */
const VERDE = 'var(--forte)' // texto de destaque
const VERDE_CLARO = 'var(--marca-suave)' // rótulos, cotas, linhas auxiliares
const CONTORNO = 'var(--esquema-contorno)' // contorno do corpo da lixeira
const CAIXA_SENSOR = 'var(--esquema-sensor-corpo)' // tampa e corpo do sensor
const ROXO = 'var(--esquema-feixe)' // feixe do sensor e seus destaques
const ATENCAO = 'var(--barra-atencao)'
const ATENCAO_TEXTO = 'var(--esquema-fora-texto)' // texto "fora da faixa útil": 4,5:1 sobre a caixa âmbar

/** Onde o sensor encosta na tampa (o feixe sai daqui). */
const Y_FACE_DO_SENSOR = 38
const X_CENTRO = 180

/** Caminho do contorno do corpo (trapézio afunilado), da altura `de` até `ate`. */
function caminhoDoCorpo(esquema: Pick<Esquema, 'yTopo' | 'yFundo'>, de: number, ate: number): string {
  const eixo = X_CENTRO
  const l1 = larguraEm(esquema, de) / 2
  const l2 = larguraEm(esquema, ate) / 2
  return `M ${eixo - l1} ${de} L ${eixo + l1} ${de} L ${eixo + l2} ${ate} L ${eixo - l2} ${ate} Z`
}

/** Onda de 480 px (8 períodos de 60): o grupo desliza 60 px e recomeça, sem emenda. */
const ONDA = 'M -120 0 ' + Array.from({ length: 10 }, () => 'q 15 -4 30 0 t 30 0').join(' ')

export function VisualizacaoLixeira({ lixeira }: { lixeira: Pick<LixeiraDetalhe, 'codigo' | 'altura_util_mm' | 'zona_morta_mm' | 'ultima_leitura' | 'estado'> }) {
  const leitura = lixeira.ultima_leitura
  const ocupacao = leitura?.derivado.ocupacao_pct ?? null
  const distancia = leitura?.bruto.distancia_mm ?? null
  const esquema = calcularEsquema({ alturaUtilMm: lixeira.altura_util_mm, zonaMortaMm: lixeira.zona_morta_mm, ocupacaoPct: ocupacao, distanciaMm: distancia })

  const uid = useId().replace(/:/g, '')
  const movimentoReduzido = usaMovimentoReduzido()
  // Anima do valor anterior para o novo (e de vazio na primeira exibição); movimento reduzido: troca direta.
  const alvo = esquema.fracao ?? 0
  const [exibida, setExibida] = useState(movimentoReduzido ? alvo : 0)
  useEffect(() => {
    const quadro = requestAnimationFrame(() => setExibida(alvo))
    return () => cancelAnimationFrame(quadro)
  }, [alvo])

  const ySuperficie = ySuperficieDe(esquema, exibida)
  const razaoDoFeixe = (ySuperficie - Y_FACE_DO_SENSOR) / (esquema.yFundo - Y_FACE_DO_SENSOR)
  const cor = COR_ESTADO[lixeira.estado]
  const transicao = 'transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none'
  const fora = esquema.foraDaFaixa

  const titulo =
    leitura === null
      ? `Esquema da lixeira ${lixeira.codigo}: sem leitura`
      : `Esquema da lixeira ${lixeira.codigo}: ocupação de ${ocupacao} %, distância medida de ${distancia} mm`
  const descricao = esquema.valido
    ? `Corte lateral. Altura útil de ${lixeira.altura_util_mm} mm e zona morta de ${lixeira.zona_morta_mm} mm. ${
        leitura === null
          ? 'Ainda não há leitura.'
          : `O sensor, na tampa, mediu ${distancia} mm até a superfície; a ocupação calculada pelo servidor é ${ocupacao} %.`
      }`
    : (esquema.motivoInvalido ?? '')

  return (
    <Secao titulo="Como a ocupação é medida" icone={<Ruler className="size-4" />}>
      <div className="grid items-center gap-6 md:grid-cols-[minmax(0,360px)_minmax(0,1fr)] md:gap-10">
        <div>
          <svg
            role="img"
            aria-labelledby={`${uid}-t`}
            aria-describedby={`${uid}-d`}
            viewBox={`0 0 ${esquema.viewLargura} ${esquema.viewAltura}`}
            className="mx-auto block h-auto w-full max-w-[400px]"
            focusable="false"
            data-testid="esquema-lixeira"
            data-valido={esquema.valido}
            data-ocupacao={ocupacao ?? ''}
            data-distancia-mm={distancia ?? ''}
            data-fracao={esquema.fracao ?? ''}
            data-y-superficie={esquema.ySuperficie === null ? '' : esquema.ySuperficie.toFixed(2)}
            data-y-zona-morta={esquema.yZonaMorta.toFixed(2)}
            data-y-fundo={esquema.yFundo.toFixed(2)}
            data-fora-da-faixa={fora ?? ''}
            data-movimento={movimentoReduzido ? 'reduzido' : 'normal'}
          >
            <title id={`${uid}-t`}>{titulo}</title>
            <desc id={`${uid}-d`}>{descricao}</desc>
            <defs>
              <clipPath id={`${uid}-corpo`}>
                <path d={caminhoDoCorpo(esquema, esquema.yTopo, esquema.yFundo)} />
              </clipPath>
              <linearGradient id={`${uid}-material`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: cor, stopOpacity: 0.92 }} />
                <stop offset="1" style={{ stopColor: cor, stopOpacity: 0.62 }} />
              </linearGradient>
              <pattern id={`${uid}-hachura`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
                <rect width="8" height="8" fill="var(--esquema-hachura-1)" />
                <rect width="3" height="8" fill="var(--esquema-hachura-2)" />
              </pattern>
            </defs>

            {/* Interior vazio. */}
            <path d={caminhoDoCorpo(esquema, esquema.yTopo, esquema.yFundo)} fill="var(--esquema-vazio)" />

            {/* Zona morta: faixa hachurada junto à tampa, onde o sensor não mede bem. */}
            {esquema.valido && (
              <g clipPath={`url(#${uid}-corpo)`}>
                <rect x="0" y={esquema.yTopo} width={esquema.viewLargura} height={esquema.zonaPx} fill={`url(#${uid}-hachura)`} />
              </g>
            )}

            {/* Material: a altura vem de `ocupacao_pct`. */}
            {esquema.valido && leitura !== null && (
              <g clipPath={`url(#${uid}-corpo)`} data-testid="esquema-material">
                <g className={transicao} style={{ transform: `translateY(${ySuperficie}px)` }}>
                  <rect x="0" y="0" width={esquema.viewLargura} height={esquema.alturaPx + 8} fill={`url(#${uid}-material)`} />
                  <g className="animate-onda motion-reduce:animate-none">
                    <path d={`${ONDA} L 480 12 L -120 12 Z`} fill={cor} fillOpacity="0.95" transform="translate(0 -2)" />
                  </g>
                </g>
              </g>
            )}

            {/* Limite da zona morta. */}
            {esquema.valido && (
              <line
                x1={X_CENTRO - larguraEm(esquema, esquema.yZonaMorta) / 2}
                x2={X_CENTRO + larguraEm(esquema, esquema.yZonaMorta) / 2}
                y1={esquema.yZonaMorta}
                y2={esquema.yZonaMorta}
                stroke={VERDE_CLARO}
                strokeWidth="1.25"
                strokeDasharray="4 3"
              />
            )}

            {/* Contorno do corpo, tampa e sensor. */}
            <path d={caminhoDoCorpo(esquema, esquema.yTopo, esquema.yFundo)} fill="none" stroke={CONTORNO} strokeWidth="3" strokeLinejoin="round" />
            <rect x={X_CENTRO - LARGURA_TOPO / 2 - 6} y={esquema.yTopo - 8} width={LARGURA_TOPO + 12} height="9" rx="3" fill={CAIXA_SENSOR} />
            <rect x={X_CENTRO - 44} y="8" width="88" height={Y_FACE_DO_SENSOR - 8} rx="4" fill={CAIXA_SENSOR} />
            {[X_CENTRO - 22, X_CENTRO + 22].map((cx) => (
              <g key={cx}>
                <circle cx={cx} cy="22" r="9.5" fill="var(--esquema-sensor)" stroke={ROXO} strokeWidth="2.5" />
                <circle cx={cx} cy="22" r="3.6" fill={ROXO} fillOpacity="0.55" />
              </g>
            ))}
            <text x={X_CENTRO - 52} y="26" textAnchor="end" fontSize="10.5" fontWeight="600" fill={VERDE_CLARO} letterSpacing="0.4">
              HC-SR04
            </text>

            {/* Feixe e seta até a superfície (só com leitura). */}
            {esquema.valido && leitura !== null && (
              <g data-testid="esquema-feixe">
                <g
                  className={transicao}
                  style={{ transformOrigin: `${X_CENTRO}px ${Y_FACE_DO_SENSOR}px`, transformBox: 'view-box', transform: `scaleY(${Math.max(0.001, razaoDoFeixe)})` }}
                >
                  <line
                    x1={X_CENTRO}
                    x2={X_CENTRO}
                    y1={Y_FACE_DO_SENSOR}
                    y2={esquema.yFundo}
                    stroke={fora ? ATENCAO : ROXO}
                    strokeWidth="2.5"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
                <g className={transicao} style={{ transform: `translateY(${ySuperficie}px)` }}>
                  <path d="M 172.5 -10 L 180 0 L 187.5 -10 Z" fill={fora ? ATENCAO : ROXO} />
                </g>
              </g>
            )}

            {/* Cota da altura útil (esquerda). */}
            {esquema.valido && (
              <g>
                <line x1="62" x2="62" y1={esquema.yTopo} y2={esquema.yFundo} stroke={VERDE_CLARO} strokeWidth="1.5" />
                <line x1="56" x2="68" y1={esquema.yTopo} y2={esquema.yTopo} stroke={VERDE_CLARO} strokeWidth="1.5" />
                <line x1="56" x2="68" y1={esquema.yFundo} y2={esquema.yFundo} stroke={VERDE_CLARO} strokeWidth="1.5" />
                <text x="50" y={(esquema.yTopo + esquema.yFundo) / 2 - 3} textAnchor="end" fontSize="10.5" fill={VERDE_CLARO}>
                  altura útil
                </text>
                <text x="50" y={(esquema.yTopo + esquema.yFundo) / 2 + 12} textAnchor="end" fontSize="12.5" fontWeight="700" fill={VERDE}>
                  {lixeira.altura_util_mm} mm
                </text>
              </g>
            )}

            {/* Rótulo da zona morta, dentro da faixa. */}
            {esquema.valido && (
              <text
                x={X_CENTRO}
                y={esquema.yTopo + esquema.zonaPx / 2 + 3.5}
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill={VERDE_CLARO}
                // Halo claro: o feixe do sensor passa por trás do texto sem atrapalhar a leitura.
                stroke="var(--esquema-halo)"
                strokeWidth="4"
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                zona morta · {lixeira.zona_morta_mm} mm
              </text>
            )}

            {/* Distância medida, como foi recebida (canto do sensor). */}
            {esquema.valido && leitura !== null && (
              <g data-testid="esquema-distancia">
                <line x1={X_CENTRO + 44} x2="236" y1="22" y2="22" stroke={fora ? ATENCAO : ROXO} strokeWidth="1.25" />
                <rect x="236" y="6" width="118" height="32" rx="7" fill={fora ? 'var(--esquema-caixa-fora)' : 'var(--esquema-caixa)'} stroke={fora ? ATENCAO : ROXO} strokeWidth="1.25" />
                <text x="244" y="19" fontSize="9" fontWeight={fora ? 700 : 400} fill={fora ? ATENCAO_TEXTO : VERDE_CLARO}>
                  {fora ? 'fora da faixa útil' : 'distância medida'}
                </text>
                <text x="244" y="34" fontSize="14" fontWeight="700" fill={VERDE}>
                  {distancia} mm
                </text>
              </g>
            )}

            {/* Ocupação calculada pelo servidor, na altura da superfície. */}
            {esquema.valido && leitura !== null && (
              <g className={transicao} style={{ transform: `translateY(${ySuperficie}px)` }} data-testid="esquema-ocupacao">
                <line x1={X_CENTRO + 30} x2="282" y1="0" y2="0" stroke={VERDE} strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="2 3" />
                <text x="288" y="7" fontSize="21" fontWeight="700" fill={VERDE}>
                  {ocupacao} %
                </text>
                <text x="288" y="21" fontSize="9.5" fill={VERDE_CLARO}>
                  ocupação
                </text>
              </g>
            )}

            {/* Sem leitura. */}
            {esquema.valido && leitura === null && (
              <g data-testid="esquema-sem-leitura">
                <text x={X_CENTRO} y={esquema.yTopo + esquema.alturaPx / 2 - 2} textAnchor="middle" fontSize="15" fontWeight="700" fill={VERDE_CLARO}>
                  Sem leitura
                </text>
                <text x={X_CENTRO} y={esquema.yTopo + esquema.alturaPx / 2 + 15} textAnchor="middle" fontSize="10.5" fill={VERDE_CLARO}>
                  ocupação desconhecida
                </text>
              </g>
            )}

            {!esquema.valido && (
              <text x={X_CENTRO} y={esquema.yTopo + esquema.alturaPx / 2} textAnchor="middle" fontSize="12" fill={VERDE_CLARO}>
                Geometria insuficiente
              </text>
            )}

            <text x={X_CENTRO} y={esquema.yFundo + 20} textAnchor="middle" fontSize="10" fill={VERDE_CLARO}>
              fundo
            </text>
          </svg>
        </div>

        <div className="min-w-0 space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3" data-testid="esquema-dados">
            <Dado
              rotulo="Ocupação"
              valor={ocupacao === null ? 'Sem leitura' : `${ocupacao} %`}
              ausente={ocupacao === null}
              dica="Calculada pelo servidor a partir da distância medida. O desenho só a representa."
            />
            <Dado
              rotulo="Distância medida"
              valor={distancia === null ? '—' : distancia}
              unidade={distancia === null ? undefined : 'mm'}
              ausente={distancia === null}
              dica="Do sensor até a superfície do conteúdo, exatamente como foi recebida (valor bruto)."
            />
            <Dado rotulo="Altura útil" valor={lixeira.altura_util_mm} unidade="mm" dica="Do sensor até o fundo da lixeira vazia." />
            <Dado rotulo="Zona morta" valor={lixeira.zona_morta_mm} unidade="mm" dica="Faixa junto ao sensor onde ele não mede bem. Distância igual ou menor que ela é 100 %." />
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Medido em</dt>
              <dd className="mt-0.5 text-sm font-medium">
                {leitura ? (
                  <>
                    {formatarDataHora(leitura.medido_em)} <TempoRelativo iso={leitura.medido_em} prefixo="·" className="font-normal text-muted-foreground" />
                  </>
                ) : (
                  <span className="font-normal text-muted-foreground">Nenhuma leitura</span>
                )}
              </dd>
            </div>
          </dl>

          {fora && leitura && (
            <p role="status" className="flex items-start gap-2 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-[13px] leading-relaxed text-atencao-fg">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                A distância medida (<strong className="tabular-nums">{distancia} mm</strong>) está{' '}
                {fora === 'alem_do_fundo' ? `além da altura útil (${lixeira.altura_util_mm} mm)` : `dentro da zona morta (${lixeira.zona_morta_mm} mm)`}. A API limita a ocupação a{' '}
                {fora === 'alem_do_fundo' ? '0 %' : '100 %'}; o esquema mostra esse valor e a distância exatamente como foram recebidos.
              </span>
            </p>
          )}

          <div className="space-y-2 rounded-lg bg-background p-3.5 text-[13px] leading-relaxed text-muted-foreground">
            <p className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0 text-marca-suave" aria-hidden />
              <span>
                O sensor <strong className="font-medium text-foreground">HC-SR04</strong>, na tampa, envia um pulso e mede o tempo do eco até a superfície do conteúdo. Quanto menor a
                distância, maior a ocupação.
              </span>
            </p>
            <p>
              <strong className="font-medium text-foreground">A ocupação é estimada a partir da altura medida pelo sensor.</strong> Ela não representa necessariamente a porcentagem
              exata do volume ocupado.
            </p>
            <p className="text-xs">
              Representação esquemática: lixeiras como a CF10 são afuniladas e a silhueta aqui é simplificada. Não é um modelo dimensional exato.
            </p>
          </div>
        </div>
      </div>
    </Secao>
  )
}
