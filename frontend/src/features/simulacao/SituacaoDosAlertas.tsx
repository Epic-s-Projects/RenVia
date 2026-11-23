import { SeloEstado } from '@/components/dominio/indicadores'
import type { SituacaoAlertas, SituacaoNivel } from '@/api/tipos'
import { cn } from '@/lib/utils'

/**
 * Situação dos alertas (Etapa 34; substitui o antigo "progresso do debounce", que contava leituras seguidas).
 *
 * UMA leitura válida abre ou fecha o alerta na hora, e quem decide é o Laravel: o estado e o "Aberto/Fechado"
 * de cada nível vêm da resposta (alertas abertos no banco), e os limites vêm da configuração da lixeira. A tela
 * só traduz esses números em frase. Nada aqui calcula um estado a partir da ocupação pedida, para nunca
 * divergir dos alertas.
 */
export function SituacaoDosAlertas({ alertas }: { alertas: SituacaoAlertas }) {
  const { nivel_atencao: atencao, nivel_critico: critico } = alertas
  const histerese = atencao.limiar_abre - atencao.limiar_fecha

  return (
    <section aria-label="Situação dos alertas" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-forte">Situação dos alertas</h3>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          Estado segundo os alertas abertos <SeloEstado estado={alertas.estado} />
        </span>
      </div>
      <Nivel titulo="Crítico" nivel={critico} />
      <Nivel titulo="Atenção" nivel={atencao} />
      <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
        <li>
          <strong className="font-semibold text-forte">Normal:</strong> nenhum alerta aberto.
        </li>
        <li>
          Uma única leitura válida já pode abrir ou fechar um alerta, na hora.
        </li>
        <li>
          Histerese: depois de aberto, o alerta só fecha abaixo do limite de fechamento ({histerese} pontos abaixo do de abertura). Entre os dois limites a leitura não muda nada: o alerta aberto continua aberto e o
          fechado continua fechado.
        </li>
      </ul>
    </section>
  )
}

function Nivel({ titulo, nivel }: { titulo: string; nivel: SituacaoNivel }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-forte">{titulo}</p>
        <span
          className={cn(
            'inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-semibold',
            nivel.aberto ? 'border-status-atencao bg-status-atencao/15 text-atencao-fg' : 'border-border bg-muted text-muted-foreground',
          )}
        >
          {nivel.aberto ? 'Aberto' : 'Fechado'}
        </span>
      </div>
      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Abre com uma leitura</dt>
          <dd className="font-medium text-forte tabular-nums">a partir de {nivel.limiar_abre} %</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Fecha com uma leitura</dt>
          <dd className="font-medium text-forte tabular-nums">abaixo de {nivel.limiar_fecha} %</dd>
        </div>
      </dl>
    </div>
  )
}
