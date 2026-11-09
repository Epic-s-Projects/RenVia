import { memo } from 'react'
import { Link } from 'react-router'
import { Check, Eye, Hourglass } from 'lucide-react'
import type { Alerta } from '@/api/tipos'
import { SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { formatarDataHora, formatarDuracao } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { ROTULO_TIPO, rotuloMotivo } from '../apresentacao'
import { BotaoReconhecer } from './BotaoReconhecer'

/** Situação do episódio. Outra dimensão que a severidade: por isso NÃO usa cor de status. */
export function SeloSituacao({ alerta }: { alerta: Pick<Alerta, 'estado'> }) {
  return alerta.estado === 'aberto' ? (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full border-2 border-verde-900 bg-white pr-2.5 pl-2 text-xs font-semibold text-verde-900">
      <span className="size-1.5 rounded-full bg-verde-900" aria-hidden />
      Aberto
    </span>
  ) : (
    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-muted pr-2.5 pl-2 text-xs font-semibold text-muted-foreground">
      <Check className="size-3.5" strokeWidth={2.4} aria-hidden />
      Resolvido
    </span>
  )
}

/**
 * Uma linha da central de alertas (e do detalhe da lixeira, com `semLixeira`).
 * Duas colunas de significado separadas: a SITUAÇÃO (aberto/resolvido, definida pelo backend) e o
 * RECONHECIMENTO (ciência de uma pessoa). Reconhecer não muda a situação.
 */
export const LinhaAlerta = memo(function LinhaAlerta({ alerta, semLixeira = false }: { alerta: Alerta; semLixeira?: boolean }) {
  const aberto = alerta.estado === 'aberto'
  return (
    <li
      className={cn(
        'grid gap-x-6 gap-y-3 px-4 py-4 sm:px-5',
        semLixeira
          ? 'md:grid-cols-[150px_minmax(0,1fr)_minmax(0,1.1fr)]'
          : 'md:grid-cols-[minmax(0,1.2fr)_150px_minmax(0,1.2fr)_minmax(0,1.3fr)]',
      )}
    >
      {!semLixeira && (
        <div className="min-w-0">
          <Link
            to={`/lixeiras/${alerta.lixeira.id}`}
            className="text-base font-semibold text-verde-900 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {alerta.lixeira.codigo}
          </Link>
          <p className="mt-0.5 line-clamp-2 text-[13px] leading-5 text-muted-foreground" title={alerta.lixeira.descricao}>
            {alerta.lixeira.descricao}
          </p>
          <SeloOrigem origem={alerta.lixeira.origem} className="mt-2" />
        </div>
      )}

      <div className="flex flex-row flex-wrap items-start gap-1.5 md:flex-col">
        <SeloEstado estado={alerta.severidade} />
        <SeloSituacao alerta={alerta} />
      </div>

      <div className="space-y-1 text-[13px] leading-5">
        <p className="font-medium text-foreground">{ROTULO_TIPO[alerta.tipo]}</p>
        <p className="text-muted-foreground">
          Aberto em <span className="tabular-nums">{formatarDataHora(alerta.aberto_em)}</span>
          {aberto && (
            <>
              {' · '}
              <TempoRelativo iso={alerta.aberto_em} />
            </>
          )}
        </p>
        <p className="text-muted-foreground">
          Disparou com <strong className="font-semibold text-foreground tabular-nums">{Math.round(alerta.valor_disparo)}%</strong>
          {alerta.duracao_s !== null && (
            <>
              {' · duração '}
              <strong className="font-semibold text-foreground tabular-nums">{formatarDuracao(alerta.duracao_s)}</strong>
            </>
          )}
        </p>
      </div>

      <div className="space-y-2 text-[13px] leading-5">
        {aberto ? (
          <>
            <p className="flex items-start gap-1.5 text-muted-foreground">
              <Hourglass className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>Continua aberto até a ocupação cair abaixo do limiar de fechamento ou uma coleta ser registrada.</span>
            </p>
            {alerta.reconhecido_em ? (
              <p className="inline-flex items-center gap-1.5 rounded-full bg-verde-100 px-2.5 py-1 text-xs font-medium text-verde-900">
                <Eye className="size-3.5" aria-hidden />
                Reconhecido <TempoRelativo iso={alerta.reconhecido_em} />
              </p>
            ) : (
              <BotaoReconhecer alertaId={alerta.id} codigoLixeira={alerta.lixeira.codigo} />
            )}
          </>
        ) : (
          <>
            <p className="text-foreground">
              {rotuloMotivo(alerta.motivo_resolucao)}
              {alerta.resolvido_em && (
                <span className="text-muted-foreground">
                  {' · '}
                  <span className="tabular-nums">{formatarDataHora(alerta.resolvido_em)}</span>
                </span>
              )}
            </p>
            {alerta.reconhecido_em && (
              <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Eye className="size-3.5" aria-hidden />
                Foi reconhecido em <span className="tabular-nums">{formatarDataHora(alerta.reconhecido_em)}</span>
              </p>
            )}
          </>
        )}
      </div>
    </li>
  )
})
