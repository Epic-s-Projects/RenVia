import { memo, useEffect, useState } from 'react'
import type { EstadoLixeira, Limiares } from '@/api/tipos'
import { useNumeroAnimado } from '@/lib/animacao'
import { cn } from '@/lib/utils'
import { TEXTO_AGUARDANDO, TEXTO_ESVAZIADA, type VisaoOcupacao, textoUltimaMedicao, valorOperacional } from '../../ocupacao'

const COR: Record<EstadoLixeira, string> = {
  normal: 'bg-barra-normal',
  atencao: 'bg-barra-atencao',
  critico: 'bg-barra-critico',
}

/**
 * Ocupação em destaque: número grande que transita entre leituras e barra com os limiares da lixeira
 * marcados (abre e fecha). Cor pelo ESTADO da API, não por um limiar fixo.
 *
 * O valor mostrado é a ocupação OPERACIONAL (Etapa 35, calculada pelo Laravel), em quatro casos:
 *  - `medida`: o número da última medição;
 *  - `esvaziada`: 0 % derivado de uma coleta SIMULADA, rotulado como tal, com a última medição ao lado;
 *  - `aguardando`: coleta REAL depois da última medição: nenhum número (nunca o antigo, nunca 0 %), só o aviso;
 *  - `sem_leitura`: "Sem leitura".
 */
export const MedidorOcupacao = memo(function MedidorOcupacao({
  visao,
  estado,
  limiares,
}: {
  visao: VisaoOcupacao
  estado: EstadoLixeira
  limiares: Limiares
}) {
  const valor = valorOperacional(visao)
  const [exibido, setExibido] = useState(0)
  useEffect(() => {
    const quadro = requestAnimationFrame(() => setExibido(valor ?? 0))
    return () => cancelAnimationFrame(quadro)
  }, [valor])
  const numero = useNumeroAnimado(valor ?? 0, 700)

  const marcas = [
    { v: limiares.atencao.fecha, rotulo: 'fecha', cor: 'bg-barra-atencao' },
    { v: limiares.atencao.abre, rotulo: 'atenção', cor: 'bg-barra-atencao' },
    { v: limiares.critico.fecha, rotulo: 'fecha', cor: 'bg-barra-critico' },
    { v: limiares.critico.abre, rotulo: 'crítico', cor: 'bg-barra-critico' },
  ]

  const esvaziada = visao.tipo === 'esvaziada'
  const aguardando = visao.tipo === 'aguardando'
  const historica = esvaziada || aguardando ? textoUltimaMedicao(visao.ultimaMedicao) : null
  const rotuloDaBarra = aguardando ? TEXTO_AGUARDANDO : valor === null ? 'Sem leitura de ocupação' : esvaziada ? `Ocupação operacional 0 %, ${TEXTO_ESVAZIADA.toLowerCase()}` : 'Ocupação'

  return (
    <div data-testid="medidor-ocupacao" data-base={visao.tipo}>
      {esvaziada && <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-marca-suave uppercase">{TEXTO_ESVAZIADA}</p>}
      {valor !== null ? (
        <p className="leading-none text-forte">
          <span className="font-heading text-[64px] font-semibold tracking-tight tabular-nums sm:text-[76px]">{numero}</span>
          <span className="ml-1 text-2xl font-medium text-muted-foreground">%</span>
          <span className="sr-only">{esvaziada ? ' de ocupação operacional, definida pela coleta simulada' : ' de ocupação'}</span>
        </p>
      ) : aguardando ? (
        <p className="flex flex-col leading-tight">
          <span className="text-[30px] leading-tight font-semibold text-marca-suave sm:text-[34px]">{TEXTO_AGUARDANDO}</span>
          <span className="mt-1 text-sm text-muted-foreground">Aguardando uma nova medição do dispositivo.</span>
        </p>
      ) : (
        <p className="flex flex-col leading-tight">
          <span className="text-[34px] font-semibold text-marca-suave">Sem leitura</span>
          <span className="mt-1 text-sm text-muted-foreground">ocupação desconhecida</span>
        </p>
      )}
      {historica && (
        <p className="mt-2 text-[13px] text-muted-foreground" data-testid="ultima-medicao-historica">
          {historica}
        </p>
      )}

      <div className="relative mt-5 pb-5">
        <div
          className={cn('h-3.5 overflow-hidden rounded-full bg-trilho', valor === null && 'hachura')}
          role={valor === null ? 'img' : 'meter'}
          aria-label={rotuloDaBarra}
          aria-valuemin={valor === null ? undefined : 0}
          aria-valuemax={valor === null ? undefined : 100}
          aria-valuenow={valor ?? undefined}
        >
          {valor !== null && (
            <div
              className={cn('h-full w-full origin-left rounded-full transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)]', COR[estado])}
              style={{ transform: `scaleX(${exibido / 100})` }}
            />
          )}
        </div>
        {/* Marcas dos limiares: linhas cheias = abre; tracejadas (mais curtas) = fecha */}
        {marcas.map((m, i) => (
          <span
            key={i}
            aria-hidden
            className={cn('absolute top-[-3px] h-5 w-[2px] -translate-x-1/2 rounded-full ring-1 ring-card', m.cor, m.rotulo === 'fecha' && 'opacity-55')}
            style={{ left: `${m.v}%` }}
          />
        ))}
        {[marcas[1], marcas[3]].map((m) => (
          <span key={m.rotulo} aria-hidden className="absolute bottom-0 -translate-x-1/2 text-[11px] font-medium text-muted-foreground tabular-nums" style={{ left: `${m.v}%` }}>
            {m.v}%
          </span>
        ))}
      </div>
    </div>
  )
})
