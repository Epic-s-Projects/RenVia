import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { BellOff, BellRing, ChevronLeft, ChevronRight, CloudOff, History, RefreshCw, SearchX, ShieldCheck, X } from 'lucide-react'
import { ErroApi, ErroConexao } from '@/api/cliente'
import type { SeveridadeAlerta, SituacaoAlerta } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { Segmentado } from '@/components/dominio/Segmentado'
import { SeloEstado } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useLixeiras } from '@/features/lixeiras/consulta'
import { formatarRelativo, useAgora } from '@/lib/tempo'
import { useTituloPagina } from '@/lib/titulo'
import { cn } from '@/lib/utils'
import { type PeriodoAlertas, ROTULO_PERIODO_ALERTAS, intervaloDoFiltro, resumirAbertos } from './apresentacao'
import { LinhaAlerta } from './componentes/LinhaAlerta'
import { useAlertas, useAlertasAbertos } from './consulta'

// Filtros e página na URL: recarregar ou compartilhar o link mantém o recorte.
const SITUACOES = ['todos', 'aberto', 'resolvido'] as const
const SEVERIDADES = ['todas', 'atencao', 'critico'] as const
const PERIODOS = Object.keys(ROTULO_PERIODO_ALERTAS) as PeriodoAlertas[]
const POR_PAGINA = 15

function valido<T extends string>(valor: string | null, permitidos: readonly T[], padrao: T): T {
  return valor !== null && (permitidos as readonly string[]).includes(valor) ? (valor as T) : padrao
}

export function AlertasPage() {
  useTituloPagina('Alertas')
  const [params, setParams] = useSearchParams()

  const situacao = valido(params.get('situacao'), SITUACOES, 'todos')
  const severidade = valido(params.get('severidade'), SEVERIDADES, 'todas')
  const periodo = valido(params.get('periodo'), PERIODOS, 'todos')
  const dataDe = params.get('de')
  const dataAte = params.get('ate')
  const lixeiraParam = Number.parseInt(params.get('lixeira') ?? '', 10)
  const lixeiraId = Number.isInteger(lixeiraParam) && lixeiraParam > 0 ? lixeiraParam : undefined
  const paginaParam = Number.parseInt(params.get('pagina') ?? '1', 10)
  const pagina = Number.isInteger(paginaParam) && paginaParam > 0 ? paginaParam : 1

  function definir(mudancas: Record<string, string | null>) {
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual)
        for (const [chave, valor] of Object.entries(mudancas)) {
          if (valor === null || valor === '') novo.delete(chave)
          else novo.set(chave, valor)
        }
        if (!('pagina' in mudancas)) novo.delete('pagina') // mudar o filtro volta à 1ª página
        return novo
      },
      { replace: true },
    )
  }

  // O período relativo é calculado quando o filtro muda (não a cada render): a chave da consulta fica estável.
  // `periodo` não é lido dentro do callback; está na lista só para recalcular o instante quando o filtro muda.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const instanteDoFiltro = useMemo(() => Date.now(), [periodo])
  const intervalo = intervaloDoFiltro(periodo, dataDe, dataAte, instanteDoFiltro)

  const lixeiras = useLixeiras()
  const abertos = useAlertasAbertos()
  const lista = useAlertas({
    lixeiraId,
    severidade: severidade === 'todas' ? undefined : (severidade as SeveridadeAlerta),
    situacao: situacao === 'todos' ? undefined : (situacao as SituacaoAlerta),
    de: intervalo.de,
    ate: intervalo.ate,
    pagina,
    porPagina: POR_PAGINA,
  })

  const algumFiltro = situacao !== 'todos' || severidade !== 'todas' || periodo !== 'todos' || lixeiraId !== undefined
  const limpar = () => definir({ situacao: null, severidade: null, periodo: null, de: null, ate: null, lixeira: null })

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-[34px] leading-none font-semibold text-forte sm:text-[38px]">Alertas</h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Episódios de atenção e crítico, abertos e já encerrados. Um alerta abre e fecha por regra do sistema (histerese ou
            coleta); você pode <strong className="font-medium text-foreground">reconhecer</strong>, o que não o resolve.
          </p>
        </div>
        {lista.data && (
          <Atualizacao atualizadoEm={lista.dataUpdatedAt} atualizando={lista.isFetching} atualizar={() => void lista.refetch()} />
        )}
      </header>

      <PainelAbertos consulta={abertos} aoVerAbertos={() => definir({ situacao: 'aberto' })} />

      <section aria-label="Filtros" className="flex flex-wrap items-center gap-2.5">
        <Segmentado
          rotulo="Situação"
          valor={situacao}
          onChange={(v) => definir({ situacao: v === 'todos' ? null : v })}
          opcoes={[
            { valor: 'todos', rotulo: 'Todos' },
            { valor: 'aberto', rotulo: 'Abertos', contagem: abertos.data?.paginacao.total },
            { valor: 'resolvido', rotulo: 'Resolvidos' },
          ]}
        />
        <Segmentado
          rotulo="Severidade"
          valor={severidade}
          onChange={(v) => definir({ severidade: v === 'todas' ? null : v })}
          opcoes={[
            { valor: 'todas', rotulo: 'Todas' },
            { valor: 'atencao', rotulo: 'Atenção' },
            { valor: 'critico', rotulo: 'Crítico' },
          ]}
        />
        <Seletor
          rotulo="Lixeira"
          valor={lixeiraId ? String(lixeiraId) : ''}
          onChange={(v) => definir({ lixeira: v || null })}
          opcoes={[
            { valor: '', rotulo: 'Todas as lixeiras' },
            ...(lixeiras.data ?? []).map((l) => ({ valor: String(l.id), rotulo: l.codigo })),
            // Link vindo de outra tela com uma lixeira que a lista ainda não carregou.
            ...(lixeiraId && !lixeiras.data?.some((l) => l.id === lixeiraId) ? [{ valor: String(lixeiraId), rotulo: `Lixeira ${lixeiraId}` }] : []),
          ]}
        />
        <Seletor
          rotulo="Período de abertura"
          valor={periodo}
          onChange={(v) => definir({ periodo: v === 'todos' ? null : v, de: null, ate: null })}
          opcoes={PERIODOS.map((p) => ({ valor: p, rotulo: ROTULO_PERIODO_ALERTAS[p] }))}
        />
        {periodo === 'personalizado' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <label className="flex items-center gap-1.5">
              De
              <Input type="date" value={dataDe ?? ''} onChange={(e) => definir({ de: e.target.value })} className="h-10 w-[150px] bg-campo" />
            </label>
            <label className="flex items-center gap-1.5">
              até
              <Input type="date" value={dataAte ?? ''} onChange={(e) => definir({ ate: e.target.value })} className="h-10 w-[150px] bg-campo" />
            </label>
          </div>
        )}
        {algumFiltro && (
          <button
            type="button"
            onClick={limpar}
            className="inline-flex items-center gap-1 rounded text-sm font-medium text-marca-suave hover:text-forte focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-3.5" /> Limpar filtros
          </button>
        )}
      </section>

      {intervalo.invalido && (
        <p role="alert" className="rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 px-3 py-2 text-sm text-atencao-fg">
          A data final é anterior à inicial. Ajuste o período para consultar.
        </p>
      )}

      <Resultado
        lista={lista}
        algumFiltro={algumFiltro}
        situacao={situacao}
        pagina={pagina}
        irParaPagina={(p) => definir({ pagina: p > 1 ? String(p) : null })}
        limpar={limpar}
        verHistorico={() => definir({ situacao: null })}
      />
    </div>
  )
}

// ── Painel "abertos agora" ──────────────────────────────────────────────────

function PainelAbertos({ consulta, aoVerAbertos }: { consulta: ReturnType<typeof useAlertasAbertos>; aoVerAbertos: () => void }) {
  if (consulta.isPending) return <Skeleton className="h-[104px] rounded-xl" />
  if (consulta.isError && !consulta.data) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        <CloudOff className="size-5 shrink-0" aria-hidden />
        Não foi possível contar os alertas abertos agora.
      </div>
    )
  }
  const dados = consulta.data
  if (!dados) return null
  const r = resumirAbertos(dados.alertas, dados.paginacao.total)

  if (r.total === 0) {
    return (
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-5 animate-entrada">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-tinta text-marca-media" aria-hidden>
          <ShieldCheck className="size-6" />
        </span>
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-lg font-semibold text-forte">Nenhum alerta aberto</p>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            Um alerta abre quando uma leitura atinge o limiar e fecha quando uma leitura fica abaixo do limiar de
            fechamento (histerese). Sem leituras novas, nada abre nem fecha: confira também a conectividade na lista de lixeiras.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-border bg-card p-5 animate-entrada">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-solido text-white" aria-hidden>
        <BellRing className="size-6" />
      </span>
      <div>
        <p className="text-[34px] leading-none font-semibold text-forte tabular-nums">{r.total}</p>
        <p className="mt-1 text-sm text-muted-foreground">{r.total === 1 ? 'alerta aberto' : 'alertas abertos'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {r.critico > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <SeloEstado estado="critico" /> <strong className="tabular-nums">{r.critico}</strong>
          </span>
        )}
        {r.atencao > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <SeloEstado estado="atencao" /> <strong className="tabular-nums">{r.atencao}</strong>
          </span>
        )}
      </div>
      <p className="basis-56 flex-1 text-sm text-muted-foreground">
        {r.semReconhecer === 0
          ? 'Todos já foram reconhecidos; seguem abertos até a ocupação baixar ou uma coleta ser registrada.'
          : `${r.semReconhecer} ainda sem reconhecimento.`}
      </p>
      <Button variant="outline" onClick={aoVerAbertos} className="bg-card">
        Ver abertos
      </Button>
    </div>
  )
}

// ── Lista ───────────────────────────────────────────────────────────────────

function Resultado({
  lista,
  algumFiltro,
  situacao,
  pagina,
  irParaPagina,
  limpar,
  verHistorico,
}: {
  lista: ReturnType<typeof useAlertas>
  algumFiltro: boolean
  situacao: string
  pagina: number
  irParaPagina: (p: number) => void
  limpar: () => void
  verHistorico: () => void
}) {
  if (lista.isPending) return <EsqueletoLista />

  if (lista.isError && !lista.data) {
    const texto =
      lista.error instanceof ErroConexao
        ? 'A API do RenVia não respondeu. Confira se o servidor está em execução.'
        : lista.error instanceof ErroApi
          ? `O servidor respondeu com erro (${lista.error.status} · ${lista.error.codigo}).`
          : 'Erro inesperado ao carregar os alertas.'
    return (
      <Moldura
        icone={<CloudOff className="size-7" />}
        titulo="Não foi possível carregar os alertas"
        texto={texto}
        acao={
          <Button variant="outline" onClick={() => void lista.refetch()} disabled={lista.isFetching}>
            <RefreshCw className="size-4" />
            {lista.isFetching ? 'Tentando…' : 'Tentar novamente'}
          </Button>
        }
      />
    )
  }

  const dados = lista.data
  if (!dados) return null
  const { alertas, paginacao } = dados

  if (alertas.length === 0) {
    if (!algumFiltro) {
      return (
        <Moldura
          icone={<History className="size-7" />}
          titulo="Ainda não há alertas registrados"
          texto="Quando uma leitura da lixeira atingir o limiar de atenção ou crítico, o episódio aparece aqui, aberto, e depois fica no histórico."
        />
      )
    }
    if (situacao === 'aberto') {
      return (
        <Moldura
          icone={<BellOff className="size-7" />}
          titulo="Nenhum alerta aberto com estes filtros"
          texto="Alertas encerrados continuam no histórico: eles não somem quando fecham."
          acao={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={verHistorico}>
                <History className="size-4" /> Ver também os resolvidos
              </Button>
              <Button variant="ghost" onClick={limpar}>
                Limpar filtros
              </Button>
            </div>
          }
        />
      )
    }
    return (
      <Moldura
        icone={<SearchX className="size-7" />}
        titulo="Nenhum alerta encontrado"
        texto="Nenhum episódio corresponde a esta combinação de filtros."
        acao={
          <Button variant="outline" onClick={limpar}>
            Limpar filtros
          </Button>
        }
      />
    )
  }

  const inicio = (paginacao.pagina - 1) * paginacao.por_pagina + 1
  const fim = inicio + alertas.length - 1

  return (
    <section aria-label="Lista de alertas" aria-busy={lista.isFetching}>
      <div className={cn('overflow-hidden rounded-xl border border-border bg-card transition-opacity', lista.isPlaceholderData && 'opacity-60')}>
        <ul className="divide-y divide-border/70">
          {alertas.map((a) => (
            <LinhaAlerta key={a.id} alerta={a} />
          ))}
        </ul>
      </div>

      <nav aria-label="Paginação" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p aria-live="polite">
          <span className="tabular-nums">
            {inicio}–{fim}
          </span>{' '}
          de <strong className="font-semibold text-foreground tabular-nums">{paginacao.total}</strong>{' '}
          {paginacao.total === 1 ? 'episódio' : 'episódios'}
        </p>
        {paginacao.ultima_pagina > 1 && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="bg-card" disabled={pagina <= 1} onClick={() => irParaPagina(pagina - 1)}>
              <ChevronLeft className="size-4" /> Anterior
            </Button>
            <span className="tabular-nums">
              Página {Math.min(pagina, paginacao.ultima_pagina)} de {paginacao.ultima_pagina}
            </span>
            <Button variant="outline" size="sm" className="bg-card" disabled={pagina >= paginacao.ultima_pagina} onClick={() => irParaPagina(pagina + 1)}>
              Próxima <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
      </nav>
    </section>
  )
}

function EsqueletoLista() {
  return (
    <div aria-busy="true" aria-label="Carregando alertas" className="overflow-hidden rounded-xl border border-border bg-card">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="grid gap-4 border-b border-border/70 p-5 last:border-0 md:grid-cols-[1.2fr_150px_1.2fr_1.3fr]">
          <div className="space-y-2">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="h-6 w-24 rounded-full" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3.5 w-2/3" />
          </div>
          <Skeleton className="h-8 w-28" />
        </div>
      ))}
    </div>
  )
}

function Atualizacao({ atualizadoEm, atualizando, atualizar }: { atualizadoEm: number; atualizando: boolean; atualizar: () => void }) {
  const agora = useAgora(1000)
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="tabular-nums text-muted-foreground">{atualizando ? 'Atualizando…' : `Atualizado ${formatarRelativo(atualizadoEm, agora)}`}</span>
      <Button variant="ghost" size="icon-sm" onClick={atualizar} disabled={atualizando} aria-label="Atualizar agora" title="Atualizar agora">
        <RefreshCw className="size-4" />
      </Button>
    </div>
  )
}

function Seletor({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string
  valor: string
  onChange: (valor: string) => void
  opcoes: { valor: string; rotulo: string }[]
}) {
  return (
    <select
      aria-label={rotulo}
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 rounded-lg border border-input bg-campo px-3 text-sm font-medium text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      {opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.rotulo}
        </option>
      ))}
    </select>
  )
}
