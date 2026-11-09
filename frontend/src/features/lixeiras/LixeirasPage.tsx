import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowDownUp, LayoutGrid, List, Plus, RefreshCw, Search, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Conectividade, EstadoLixeira, Origem } from '@/api/tipos'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { podeAdministrar } from '@/features/auth/permissoes'
import { useUsuario } from '@/features/auth/sessao'
import { FormularioLixeira } from './admin/FormularioLixeira'
import { useTituloPagina } from '@/lib/titulo'
import { formatarRelativo, useAgora } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { type Filtros, type Ordem, ROTULO_ORDEM, filtrar, ordenar, resumir } from './apresentacao'
import { CartaoLixeira } from './componentes/CartaoLixeira'
import { ErroLixeiras, EsqueletoLixeiras, SemLixeiras, SemResultado } from './componentes/Estados'
import { PainelSituacao } from './componentes/PainelSituacao'
import { ResumoFrota } from './componentes/ResumoFrota'
import { TabelaLixeiras } from './componentes/TabelaLixeiras'
import { useLixeiras } from './consulta'

// Filtros, busca, ordem e visão ficam na URL: recarregar ou compartilhar o link mantém o recorte.
const ESTADOS: readonly EstadoLixeira[] = ['normal', 'atencao', 'critico']
const CONECTIVIDADES: readonly Conectividade[] = ['online', 'offline', 'nunca_comunicou']
const ORIGENS: readonly Origem[] = ['real', 'simulado', 'sem_dispositivo']
const ORDENS: readonly Ordem[] = ['prioridade', 'codigo', 'ocupacao', 'leitura']

function valido<T extends string>(valor: string | null, permitidos: readonly T[]): T | null {
  return valor !== null && (permitidos as readonly string[]).includes(valor) ? (valor as T) : null
}

export function LixeirasPage() {
  useTituloPagina('Lixeiras')
  const usuario = useUsuario()
  const superadmin = usuario.papel === 'superadmin'
  const admin = podeAdministrar(usuario.papel)
  const [criando, setCriando] = useState(false)
  const consulta = useLixeiras()
  const [params, setParams] = useSearchParams()

  const filtros: Filtros = {
    estado: valido(params.get('estado'), ESTADOS),
    conectividade: valido(params.get('comunicacao'), CONECTIVIDADES),
    origem: valido(params.get('origem'), ORIGENS),
    busca: params.get('busca') ?? '',
  }
  const ordem = valido(params.get('ordem'), ORDENS) ?? 'prioridade'
  const visao = params.get('visao') === 'lista' ? 'lista' : 'cartoes'

  function definir(chave: string, valor: string | null) {
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual)
        if (valor === null || valor === '') novo.delete(chave)
        else novo.set(chave, valor)
        return novo
      },
      { replace: true },
    )
  }

  const PARAMETRO = { estado: 'estado', conectividade: 'comunicacao', origem: 'origem' } as const
  function alternar<K extends 'estado' | 'conectividade' | 'origem'>(campo: K, valor: NonNullable<Filtros[K]>) {
    definir(PARAMETRO[campo], filtros[campo] === valor ? null : valor)
  }

  const algumFiltro = Boolean(filtros.estado || filtros.conectividade || filtros.origem || filtros.busca)
  function limpar() {
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual)
        ;['estado', 'comunicacao', 'origem', 'busca'].forEach((c) => novo.delete(c))
        return novo
      },
      { replace: true },
    )
  }

  const lixeiras = consulta.data
  const resumo = useMemo(() => (lixeiras ? resumir(lixeiras) : null), [lixeiras])
  const visiveis = useMemo(
    () => (lixeiras ? ordenar(filtrar(lixeiras, filtros), ordem) : []),
    // filtros é reconstruído a cada render; as dependências reais são os valores primitivos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lixeiras, filtros.estado, filtros.conectividade, filtros.origem, filtros.busca, ordem],
  )

  // Falha numa atualização automática: mantém os dados na tela e avisa uma vez.
  const falhaAoAtualizar = consulta.isError && consulta.data !== undefined
  useEffect(() => {
    if (falhaAoAtualizar) {
      toast.error('Não foi possível atualizar as lixeiras.', {
        id: 'lixeiras-falha-atualizacao',
        description: 'Os dados exibidos são da última atualização bem-sucedida.',
      })
    }
  }, [falhaAoAtualizar, consulta.errorUpdatedAt])

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-[34px] leading-none font-semibold text-verde-900 sm:text-[38px]">Lixeiras</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {superadmin ? 'Todas as organizações' : usuario.organizacao?.nome}
            {lixeiras && (
              <>
                {' · '}
                <span className="tabular-nums">{lixeiras.length}</span> {lixeiras.length === 1 ? 'lixeira' : 'lixeiras'}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        {consulta.data && (
          <IndicadorAtualizacao
            atualizadoEm={consulta.dataUpdatedAt}
            atualizando={consulta.isFetching}
            falhou={falhaAoAtualizar}
            atualizar={() => consulta.refetch()}
          />
        )}
        {admin && (
          <Button variant="cta" onClick={() => setCriando(true)} className="h-10 px-4">
            <Plus className="size-4" /> Nova lixeira
          </Button>
        )}
        </div>
      </header>

      {consulta.isPending ? (
        <EsqueletoLixeiras />
      ) : consulta.isError && !lixeiras ? (
        <ErroLixeiras erro={consulta.error} tentarNovamente={() => consulta.refetch()} tentando={consulta.isFetching} />
      ) : !lixeiras || lixeiras.length === 0 || !resumo ? (
        <SemLixeiras superadmin={superadmin} />
      ) : (
        <>
          <ResumoFrota resumo={resumo} filtros={filtros} alternar={alternar} />
          <PainelSituacao resumo={resumo} />

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-0 flex-1 basis-64 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={filtros.busca}
                onChange={(e) => definir('busca', e.target.value)}
                placeholder="Buscar por código, descrição ou dispositivo"
                aria-label="Buscar lixeiras"
                className="h-10 bg-card pr-3 pl-9"
              />
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10 bg-card px-3">
                  <ArrowDownUp className="size-4" />
                  <span className="text-muted-foreground">Ordenar:</span> {ROTULO_ORDEM[ordem]}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Ordenar por</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={ordem} onValueChange={(v) => definir('ordem', v === 'prioridade' ? null : v)}>
                  {ORDENS.map((o) => (
                    <DropdownMenuRadioItem key={o} value={o}>
                      {ROTULO_ORDEM[o]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <div role="group" aria-label="Visualização" className="ml-auto hidden h-10 items-center rounded-lg border border-border bg-card p-1 md:flex">
              <BotaoVisao ativo={visao === 'cartoes'} onClick={() => definir('visao', null)} rotulo="Cartões">
                <LayoutGrid className="size-4" />
              </BotaoVisao>
              <BotaoVisao ativo={visao === 'lista'} onClick={() => definir('visao', 'lista')} rotulo="Lista">
                <List className="size-4" />
              </BotaoVisao>
            </div>
          </div>

          {algumFiltro && (
            <div className="-mt-2 flex items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
              <span>
                Mostrando <strong className="font-semibold text-foreground tabular-nums">{visiveis.length}</strong> de{' '}
                <span className="tabular-nums">{lixeiras.length}</span>
              </span>
              <button type="button" onClick={limpar} className="inline-flex items-center gap-1 rounded font-medium text-verde-700 hover:text-verde-900 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
                <X className="size-3.5" /> Limpar filtros
              </button>
            </div>
          )}

          {visiveis.length === 0 ? (
            <SemResultado limpar={limpar} />
          ) : (
            <>
              <div className={cn('grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4', visao === 'lista' && 'md:hidden')}>
                {visiveis.map((l) => (
                  <CartaoLixeira key={l.id} lixeira={l} mostrarOrganizacao={superadmin} />
                ))}
              </div>
              {visao === 'lista' && (
                <div className="hidden md:block">
                  <TabelaLixeiras lixeiras={visiveis} mostrarOrganizacao={superadmin} />
                </div>
              )}
            </>
          )}
        </>
      )}

      {admin && <FormularioLixeira aberto={criando} aoFechar={() => setCriando(false)} />}
    </div>
  )
}

function BotaoVisao({ ativo, onClick, rotulo, children }: { ativo: boolean; onClick: () => void; rotulo: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      aria-label={rotulo}
      title={rotulo}
      className={cn(
        'flex h-full items-center rounded-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        ativo ? 'bg-verde-900 text-white' : 'text-muted-foreground hover:text-verde-900',
      )}
    >
      {children}
    </button>
  )
}

/** "Atualizado há 12 s", que conta. Só este componente re-renderiza a cada segundo. */
function IndicadorAtualizacao({
  atualizadoEm,
  atualizando,
  falhou,
  atualizar,
}: {
  atualizadoEm: number
  atualizando: boolean
  falhou: boolean
  atualizar: () => void
}) {
  const agora = useAgora(1000)
  return (
    <div className="flex items-center gap-2 text-sm">
      {falhou && <TriangleAlert className="size-4 text-barra-atencao" aria-label="Falha na última atualização" />}
      <span className={cn('tabular-nums', falhou ? 'text-foreground' : 'text-muted-foreground')}>
        {atualizando ? 'Atualizando…' : `Atualizado ${formatarRelativo(atualizadoEm, agora)}`}
      </span>
      <Button variant="ghost" size="icon-sm" onClick={atualizar} disabled={atualizando} aria-label="Atualizar agora" title="Atualizar agora">
        <RefreshCw className="size-4" />
      </Button>
    </div>
  )
}
