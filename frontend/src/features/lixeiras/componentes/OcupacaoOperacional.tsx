import { Info, Truck } from 'lucide-react'
import { formatarDataHora } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { TEXTO_AGUARDANDO, TEXTO_ESVAZIADA, type VisaoOcupacao, textoUltimaMedicao } from '../ocupacao'

/**
 * Peças de apresentação da ocupação operacional (Etapa 35; substituem o `AvisoColeta.tsx` da Etapa 33).
 * Só mostram o que o Laravel decidiu (`ocupacao_operacional`, via `../ocupacao.ts`): não comparam datas e
 * não criam estado nem alertas. O valor grande da tela é o OPERACIONAL; a última medição aparece à parte,
 * como informação histórica.
 */

/**
 * Rótulo curto para listagem, cartões, tabela e mapa, SOB o valor operacional. Só aparece quando há uma coleta
 * posterior à última medição (`esvaziada` ou `aguardando`); nos demais casos não renderiza nada.
 */
export function RotuloOcupacao({ visao, className }: { visao: VisaoOcupacao; className?: string }) {
  if (visao.tipo !== 'esvaziada' && visao.tipo !== 'aguardando') return null
  const historica = textoUltimaMedicao(visao.ultimaMedicao)
  const principal = visao.tipo === 'esvaziada' ? TEXTO_ESVAZIADA : null

  return (
    <span className={cn('flex flex-col gap-0.5 text-[11px] leading-tight text-marca-suave', className)} data-testid="rotulo-ocupacao" data-base={visao.tipo}>
      {principal && (
        <span className="inline-flex items-center gap-1 font-medium">
          <Truck className="size-3 shrink-0" aria-hidden />
          {principal}
        </span>
      )}
      {historica && (
        <span className={cn('inline-flex items-center gap-1', !principal && 'font-medium')}>
          {!principal && <Truck className="size-3 shrink-0" aria-hidden />}
          {historica}
        </span>
      )}
    </span>
  )
}

/**
 * Aviso do detalhe da lixeira, junto da ocupação principal: explica de onde vem o valor mostrado e deixa
 * claro o que NÃO é (0 % não é medição; "Normal" não é esvaziamento confirmado).
 */
export function AvisoOcupacao({ visao, className }: { visao: VisaoOcupacao; className?: string }) {
  if (visao.tipo !== 'esvaziada' && visao.tipo !== 'aguardando') return null
  const m = visao.ultimaMedicao
  const medicao = m
    ? `A última medição do sensor (${m.ocupacao}%${m.distanciaMm !== null ? `, distância de ${m.distanciaMm} mm` : ''}, em ${formatarDataHora(m.medidoEm)}) continua no histórico.`
    : null

  // Aviso informativo que precisa ser lido: faixa lateral e ícone cheios na cor da marca, título em destaque
  // e texto no tamanho do corpo (antes: fundo a 60 %, texto de 13 px).
  return (
    <div
      role="note"
      className={cn('flex items-start gap-3 rounded-lg border border-l-4 border-marca-media/40 border-l-marca-media bg-tinta p-3.5 text-sm leading-snug text-forte', className)}
      data-testid="aviso-ocupacao"
      data-base={visao.tipo}
    >
      <span className="mt-px flex size-6 shrink-0 items-center justify-center rounded-full bg-verde-700 text-white" aria-hidden>
        <Info className="size-3.5" strokeWidth={2.4} />
      </span>
      <div className="space-y-1">
        {visao.tipo === 'esvaziada' ? (
          <>
            <p className="font-heading text-[15px] font-semibold">{TEXTO_ESVAZIADA}</p>
            <p>
              Coleta registrada em {formatarDataHora(visao.coletaEm)} numa lixeira SIMULADA. O <strong className="font-semibold">0 %</strong> é um valor operacional derivado da coleta, não uma medição do HC-SR04. {medicao}{' '}
              Uma nova leitura volta a determinar a ocupação.
            </p>
          </>
        ) : (
          <>
            <p className="font-heading text-[15px] font-semibold">{TEXTO_AGUARDANDO}</p>
            <p>
              Coleta registrada em {formatarDataHora(visao.coletaEm)}, depois da última medição. O sistema não sabe a ocupação atual e aguarda uma nova leitura do dispositivo: nenhum valor é inventado. {medicao}
            </p>
            <p className="font-medium">Os alertas foram encerrados pela coleta. &ldquo;Normal&rdquo; significa apenas que não há alertas abertos, não que o esvaziamento foi confirmado.</p>
          </>
        )}
      </div>
    </div>
  )
}
