import { memo } from 'react'
import { Link } from 'react-router'
import { BellRing, CircleOff, RadioTower } from 'lucide-react'
import type { LixeiraResumo } from '@/api/tipos'
import {
  BarraOcupacao,
  IndicadorConectividade,
  SeloEstado,
  SeloOrigem,
  TempoRelativo,
} from '@/components/dominio/indicadores'
import { useNumeroAnimado } from '@/lib/animacao'
import { cn } from '@/lib/utils'
import { emAlertaSemComunicacao } from '../apresentacao'
import { TEXTO_AGUARDANDO, valorOperacional, visaoOcupacao } from '../ocupacao'
import { RotuloOcupacao } from './OcupacaoOperacional'

/**
 * Cartão de uma lixeira. `memo` + o compartilhamento estrutural do TanStack Query: numa
 * atualização automática, só os cartões cujos dados mudaram re-renderizam.
 */
export const CartaoLixeira = memo(function CartaoLixeira({ lixeira, mostrarOrganizacao }: { lixeira: LixeiraResumo; mostrarOrganizacao: boolean }) {
  const { ultima_leitura: leitura, dispositivo } = lixeira
  const alertaSemComunicacao = emAlertaSemComunicacao(lixeira)
  const simulado = lixeira.origem === 'simulado'
  // Etapa 35: o valor grande é a ocupação OPERACIONAL (calculada pelo Laravel), não a última medição.
  const visao = visaoOcupacao(lixeira)
  const operacional = valorOperacional(visao)

  return (
    <article
      aria-labelledby={`lixeira-${lixeira.id}`}
      className={cn(
        'group relative flex flex-col rounded-xl bg-card p-4 shadow-cartao transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-cartao-hover sm:p-5',
        // Origem pela FORMA: simulado tem borda tracejada; real, borda sólida e marcada.
        simulado ? 'border border-dashed border-marca-suave/40' : lixeira.origem === 'real' ? 'border border-forte/35' : 'border border-border',
        alertaSemComunicacao && 'border-solid border-barra-critico/70 ring-2 ring-status-critico/45',
        !lixeira.ativo && 'bg-muted/60',
      )}
    >
      {mostrarOrganizacao && <p className="mb-1 truncate text-[11px] font-medium text-muted-foreground">{lixeira.organizacao.nome}</p>}

      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`lixeira-${lixeira.id}`} className="truncate text-lg leading-tight font-semibold text-forte">
            <Link
              to={`/lixeiras/${lixeira.id}`}
              className="rounded after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {lixeira.codigo}
            </Link>
          </h3>
          <p className="mt-1 line-clamp-2 min-h-10 text-[13px] leading-5 text-muted-foreground" title={lixeira.descricao}>
            {lixeira.descricao}
          </p>
        </div>
        <SeloOrigem origem={lixeira.origem} codigoDispositivo={dispositivo?.codigo} className="relative z-10" />
      </header>

      <div className="mt-4 flex items-end justify-between gap-3">
        {operacional !== null ? <Percentual valor={operacional} /> : visao.tipo === 'aguardando' ? <Aguardando /> : <SemLeitura />}
        <div className="flex items-center gap-1.5 pb-1">
          {lixeira.alertas_abertos > 0 && (
            <span
              className="inline-flex h-6 items-center gap-1 rounded-full bg-tinta px-2 text-xs font-semibold text-forte tabular-nums"
              title={`${lixeira.alertas_abertos} alerta(s) aberto(s)`}
            >
              <BellRing className="size-3.5" aria-hidden />
              {lixeira.alertas_abertos}
              <span className="sr-only">alertas abertos</span>
            </span>
          )}
          <SeloEstado estado={lixeira.estado} />
        </div>
      </div>

      <BarraOcupacao className="mt-3" valor={operacional} estado={lixeira.estado} rotuloSemValor={visao.tipo === 'aguardando' ? TEXTO_AGUARDANDO : undefined} />
      <RotuloOcupacao visao={visao} className="mt-1.5" />

      {alertaSemComunicacao && (
        <p className="mt-3 flex items-start gap-1.5 rounded-md bg-status-critico/15 px-2.5 py-1.5 text-xs leading-snug font-medium text-critico-fg">
          <RadioTower className="mt-px size-3.5 shrink-0" aria-hidden />
          Sem comunicação: o nível real pode ser maior que o último medido.
        </p>
      )}

      <footer className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border/70 pt-3 text-xs">
        <IndicadorConectividade dispositivo={dispositivo} />
        {leitura ? (
          <TempoRelativo
            iso={leitura.medido_em}
            prefixo="Leitura"
            detalhe={`medida por ${leitura.dispositivo.codigo}${leitura.dispositivo.id !== dispositivo?.id ? ' (dispositivo anterior)' : ''}`}
            className="text-muted-foreground"
          />
        ) : (
          <span className="text-muted-foreground">Nenhuma leitura</span>
        )}
      </footer>

      {!lixeira.ativo && (
        <span className="absolute top-0 left-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
          <CircleOff className="size-3" aria-hidden />
          Desativada
        </span>
      )}
    </article>
  )
})

function Percentual({ valor }: { valor: number }) {
  const exibido = useNumeroAnimado(valor)
  return (
    <p className="leading-none text-forte">
      <span className="text-[40px] font-semibold tracking-tight tabular-nums">{exibido}</span>
      <span className="ml-0.5 text-lg font-medium text-muted-foreground">%</span>
      <span className="sr-only"> de ocupação</span>
    </p>
  )
}

/** Coleta REAL depois da última medição: a ocupação atual é desconhecida. Nunca 0 %, nunca o valor antigo. */
function Aguardando() {
  return (
    <p className="flex min-h-10 flex-col justify-end leading-tight" data-testid="ocupacao-aguardando">
      <span className="text-[15px] font-semibold text-marca-suave">{TEXTO_AGUARDANDO}</span>
    </p>
  )
}

/** Lixeira sem leitura: nunca mostrar 0 % inventado. */
function SemLeitura() {
  return (
    <p className="flex h-10 flex-col justify-end leading-tight">
      <span className="text-base font-semibold text-marca-suave">Sem leitura</span>
      <span className="text-xs text-muted-foreground">ocupação desconhecida</span>
    </p>
  )
}
