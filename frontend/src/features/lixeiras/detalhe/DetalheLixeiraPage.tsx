import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, BellRing, Pencil, CircleOff, CloudOff, History, RadioTower, RefreshCw, SearchX, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { ErroApi, ErroConexao } from '@/api/cliente'
import type { LixeiraDetalhe } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { IndicadorConectividade, SeloEstado, SeloOrigem } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { LinhaAlerta } from '@/features/alertas/componentes/LinhaAlerta'
import { useAlertasAbertos } from '@/features/alertas/consulta'
import { MenuAcoes } from '@/components/dominio/admin'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { podeAdministrar } from '@/features/auth/permissoes'
import { useUsuario } from '@/features/auth/sessao'
import { PainelColetas } from '@/features/coletas/PainelColetas'
import { EncerrarInstalacaoDialogo, type InstalacaoParaEncerrar } from '@/features/instalacoes/EncerrarInstalacaoDialogo'
import { FormularioInstalacao } from '@/features/instalacoes/FormularioInstalacao'
import { FormularioLixeira } from '../admin/FormularioLixeira'
import { useAlternarLixeira } from '../admin/consulta'
import { formatarRelativo, useAgora } from '@/lib/tempo'
import { useTituloPagina } from '@/lib/titulo'
import { cn } from '@/lib/utils'
import { PainelHistorico } from '../historico/PainelHistorico'
import { ehPeriodo, type PeriodoGrafico } from '../historico/periodos'
import { CartaoLocalizacao } from '@/features/mapa/CartaoLocalizacao'
import { AvisoOcupacao } from '../componentes/OcupacaoOperacional'
import { visaoOcupacao } from '../ocupacao'
import { CartaoGeometria, CartaoInstalacao, CartaoUltimaLeitura, Secao } from './componentes/Cartoes'
import { MedicoesRecentes } from './componentes/MedicoesRecentes'
import { MedidorOcupacao } from './componentes/MedidorOcupacao'
import { VisualizacaoLixeira } from './componentes/VisualizacaoLixeira'
import { useLixeira } from './consulta'

// O seletor de localização carrega o Leaflet: só é baixado quando o admin abre o diálogo (e nunca para o operador).
const SeletorLocalizacao = lazy(() => import('@/features/mapa/SeletorLocalizacao').then((m) => ({ default: m.SeletorLocalizacao })))

export function DetalheLixeiraPage() {
  const { id: idTexto } = useParams()
  // O contrato devolve 404 `rota_nao_encontrada` para id não numérico ou com zero à esquerda: nem consulta.
  const idValido = idTexto !== undefined && /^[1-9]\d*$/.test(idTexto)
  const id = idValido ? Number(idTexto) : 0

  if (!idValido) return <NaoEncontrada />
  return <Detalhe id={id} />
}

function NaoEncontrada() {
  useTituloPagina('Lixeira não encontrada')
  return (
    <div className="space-y-6">
      <VoltarParaLixeiras />
      <Moldura
        icone={<SearchX className="size-7" />}
        titulo="Lixeira não encontrada"
        texto="Ela não existe, ou não pertence à sua organização. Por segurança, o sistema responde igual nos dois casos."
        acao={
          <Button asChild variant="outline">
            <Link to="/lixeiras">Ver todas as lixeiras</Link>
          </Button>
        }
      />
    </div>
  )
}

function VoltarParaLixeiras() {
  return (
    <Link
      to="/lixeiras"
      className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-marca-suave hover:text-forte focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <ArrowLeft className="size-4" aria-hidden /> Lixeiras
    </Link>
  )
}

function Detalhe({ id }: { id: number }) {
  const consulta = useLixeira(id)
  const lixeira = consulta.data
  useTituloPagina(lixeira ? lixeira.codigo : 'Lixeira')

  // Falha numa atualização automática: mantém os dados e avisa uma vez.
  const falhaAoAtualizar = consulta.isError && lixeira !== undefined
  useEffect(() => {
    if (falhaAoAtualizar) {
      toast.error('Não foi possível atualizar a lixeira.', {
        id: 'lixeira-falha-atualizacao',
        description: 'Os dados exibidos são da última atualização bem-sucedida.',
      })
    }
  }, [falhaAoAtualizar, consulta.errorUpdatedAt])

  if (consulta.isPending) return <EsqueletoDetalhe />

  if (consulta.isError && !lixeira) {
    if (consulta.error instanceof ErroApi && consulta.error.status === 404) return <NaoEncontrada />
    const texto =
      consulta.error instanceof ErroConexao
        ? 'A API do RenVia não respondeu. Confira se o servidor está em execução e tente de novo.'
        : consulta.error instanceof ErroApi
          ? `O servidor respondeu com erro (${consulta.error.status} · ${consulta.error.codigo}).`
          : 'Ocorreu um erro inesperado ao carregar a lixeira.'
    return (
      <div className="space-y-6">
        <VoltarParaLixeiras />
        <Moldura
          icone={<CloudOff className="size-7" />}
          titulo="Não foi possível carregar a lixeira"
          texto={texto}
          acao={
            <Button variant="outline" onClick={() => void consulta.refetch()} disabled={consulta.isFetching}>
              <RefreshCw className="size-4" />
              {consulta.isFetching ? 'Tentando…' : 'Tentar novamente'}
            </Button>
          }
        />
      </div>
    )
  }
  if (!lixeira) return null

  return (
    <ConteudoDetalhe
      lixeira={lixeira}
      atualizadoEm={consulta.dataUpdatedAt}
      atualizando={consulta.isFetching}
      falhou={falhaAoAtualizar}
      atualizar={() => void consulta.refetch()}
    />
  )
}

function ConteudoDetalhe({
  lixeira,
  atualizadoEm,
  atualizando,
  falhou,
  atualizar,
}: {
  lixeira: LixeiraDetalhe
  atualizadoEm: number
  atualizando: boolean
  falhou: boolean
  atualizar: () => void
}) {
  const [params, setParams] = useSearchParams()
  const periodoParam = params.get('periodo')
  const periodo: PeriodoGrafico = ehPeriodo(periodoParam) ? periodoParam : '24h'
  const abertos = useAlertasAbertos(lixeira.id)
  const admin = podeAdministrar(useUsuario().papel)
  const alternar = useAlternarLixeira()
  const [editando, setEditando] = useState(false)
  const [instalando, setInstalando] = useState(false)
  const [encerrando, setEncerrando] = useState<InstalacaoParaEncerrar | null>(null)
  const [desativando, setDesativando] = useState(false)
  const [localizando, setLocalizando] = useState(false)
  // Só pede o código do mapa depois da primeira abertura do seletor.
  const [seletorPedido, setSeletorPedido] = useState(false)

  function mudarPeriodo(p: PeriodoGrafico) {
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual)
        if (p === '24h') novo.delete('periodo')
        else novo.set('periodo', p)
        return novo
      },
      { replace: true },
    )
  }

  const dispositivo = lixeira.instalacao_ativa?.dispositivo ?? null
  const semComunicacao = dispositivo === null || dispositivo.conectividade !== 'online'
  const alertaSemComunicacao = lixeira.estado !== 'normal' && semComunicacao
  // Etapa 35: a ocupação OPERACIONAL vem calculada do Laravel (0 % derivado de coleta simulada, ou aguardando
  // confirmação depois de coleta real). A última medição (`leitura`) segue disponível, como histórico.
  const visao = visaoOcupacao(lixeira)
  const aguardando = visao.tipo === 'aguardando'
  // As medições do sensor (temperatura, Wi-Fi, distância) são anteriores à coleta quando a ocupação operacional
  // já não é a medida: o painel de medições esmaece e avisa, para não parecerem de agora.
  const depoisDaColeta = visao.tipo === 'esvaziada' || aguardando

  return (
    <div className="space-y-6">
      <VoltarParaLixeiras />

      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="text-[34px] leading-none font-semibold text-forte sm:text-[40px]">{lixeira.codigo}</h1>
            <SeloOrigem origem={lixeira.origem} codigoDispositivo={dispositivo?.codigo} />
            {!lixeira.ativo && (
              <span className="inline-flex h-6 items-center gap-1 rounded-full border border-border bg-card px-2 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                <CircleOff className="size-3" aria-hidden /> Desativada
              </span>
            )}
          </div>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{lixeira.descricao}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{lixeira.organizacao.nome}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Atualizacao atualizadoEm={atualizadoEm} atualizando={atualizando} falhou={falhou} atualizar={atualizar} />
          {admin && (
            <>
              <Button type="button" variant="outline" onClick={() => setEditando(true)} className="bg-card">
                <Pencil className="size-4" /> Editar
              </Button>
              <MenuAcoes
                rotuloAcessivel={`Mais ações de ${lixeira.codigo}`}
                acoes={[
                  lixeira.ativo
                    ? { rotulo: 'Desativar lixeira', aoAcionar: () => setDesativando(true), perigo: true }
                    : {
                        rotulo: 'Reativar lixeira',
                        aoAcionar: () => alternar.mutate({ id: lixeira.id, ativo: true }, { onSuccess: () => toast.success(`${lixeira.codigo} reativada.`) }),
                      },
                ]}
              />
            </>
          )}
        </div>
      </header>

      {/* Situação atual */}
      <section
        aria-label="Situação atual"
        className={cn(
          'grid gap-6 rounded-xl border bg-card p-5 shadow-cartao-leve sm:p-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10',
          alertaSemComunicacao ? 'border-barra-critico/60 ring-2 ring-status-critico/35' : 'border-border',
        )}
      >
        <MedidorOcupacao visao={visao} estado={lixeira.estado} limiares={lixeira.limiares} />

        <div className="grid content-start gap-x-6 gap-y-4 sm:grid-cols-2">
          <dl>
            <dt className="text-xs text-muted-foreground">Estado</dt>
            <dd className="mt-1.5 flex items-center gap-2">
              <SeloEstado estado={lixeira.estado} />
              {lixeira.alertas_abertos.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-forte tabular-nums">
                  <BellRing className="size-3.5" aria-hidden />
                  {lixeira.alertas_abertos.length}
                  <span className="sr-only">alertas abertos</span>
                </span>
              )}
            </dd>
            <dd className="mt-1 text-xs text-muted-foreground">
              {aguardando && lixeira.estado === 'normal'
                ? 'Normal significa que não há alertas abertos; a ocupação atual ainda não foi confirmada.'
                : 'Calculado pelos alertas abertos.'}
            </dd>
          </dl>
          <dl>
            <dt className="text-xs text-muted-foreground">Conectividade</dt>
            <dd className="mt-1.5 text-sm">
              <IndicadorConectividade dispositivo={dispositivo} />
            </dd>
            <dd className="mt-1 text-xs text-muted-foreground">É independente do estado.</dd>
          </dl>
          <MedicoesRecentes lixeira={lixeira} depoisDaColeta={depoisDaColeta} faixaDeComunicacaoVisivel={alertaSemComunicacao} className="sm:col-span-2" />
        </div>

        <AvisoOcupacao className="lg:col-span-2" visao={visao} />

        {alertaSemComunicacao && (
          <p className="flex items-start gap-1.5 rounded-md bg-status-critico/15 px-3 py-2 text-[13px] leading-snug font-medium text-critico-fg lg:col-span-2">
            <RadioTower className="mt-px size-4 shrink-0" aria-hidden />
            {lixeira.origem === 'simulado'
              ? 'Sem comunicação com o dispositivo simulado: os dados simulados podem estar desatualizados.'
              : 'Sem comunicação com o dispositivo: o nível real pode ser maior que o último medido.'}
          </p>
        )}
      </section>

      <SecaoAlertas lixeira={lixeira} consulta={abertos} />

      <VisualizacaoLixeira lixeira={lixeira} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-6">
          <PainelHistorico lixeira={lixeira} periodo={periodo} aoMudarPeriodo={mudarPeriodo} />
          <PainelColetas lixeira={lixeira} alertasAbertos={abertos.data?.alertas ?? []} carregandoAlertas={abertos.isPending} />
        </div>
        <div className="min-w-0 space-y-6">
          <CartaoUltimaLeitura lixeira={lixeira} />
          <CartaoInstalacao
            lixeira={lixeira}
            acoes={
              admin
                ? {
                    aoInstalar: () => setInstalando(true),
                    aoEncerrar: () => {
                      const ativa = lixeira.instalacao_ativa
                      if (ativa) setEncerrando({ id: ativa.id, codigoLixeira: lixeira.codigo, codigoDispositivo: ativa.dispositivo.codigo })
                    },
                  }
                : undefined
            }
          />
          <CartaoGeometria lixeira={lixeira} />
          <CartaoLocalizacao
            lixeira={lixeira}
            aoEditar={
              admin
                ? () => {
                    setSeletorPedido(true)
                    setLocalizando(true)
                  }
                : undefined
            }
          />
        </div>
      </div>

      {admin && seletorPedido && (
        <Suspense fallback={null}>
          <SeletorLocalizacao
            alvo={localizando ? { id: lixeira.id, codigo: lixeira.codigo, latitude: lixeira.latitude, longitude: lixeira.longitude } : null}
            aoFechar={() => setLocalizando(false)}
          />
        </Suspense>
      )}

      {admin && (
        <>
          <FormularioLixeira aberto={editando} aoFechar={() => setEditando(false)} lixeira={lixeira} />
          <FormularioInstalacao aberto={instalando} aoFechar={() => setInstalando(false)} lixeiraId={lixeira.id} />
          <EncerrarInstalacaoDialogo instalacao={encerrando} aoFechar={() => setEncerrando(null)} />
          <ConfirmarDialogo
            aberto={desativando}
            aoFechar={() => {
              setDesativando(false)
              alternar.reset()
            }}
            titulo={`Desativar ${lixeira.codigo}?`}
            descricao="A lixeira sai de uso no cadastro, mas continua recebendo telemetria (o dispositivo não sabe que ela foi desativada). Nada é excluído."
            rotuloConfirmar="Desativar lixeira"
            perigo
            pendente={alternar.isPending}
            erro={alternar.erro}
            aoConfirmar={() =>
              alternar.mutate(
                { id: lixeira.id, ativo: false },
                {
                  onSuccess: () => {
                    toast.success(`${lixeira.codigo} desativada.`)
                    setDesativando(false)
                  },
                },
              )
            }
          />
        </>
      )}
    </div>
  )
}

function SecaoAlertas({ lixeira, consulta }: { lixeira: LixeiraDetalhe; consulta: ReturnType<typeof useAlertasAbertos> }) {
  const lista = consulta.data?.alertas ?? []
  return (
    <Secao titulo="Alertas abertos" icone={<BellRing className="size-4" />}>
      {consulta.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : consulta.isError && !consulta.data ? (
        <p className="text-sm text-muted-foreground">Não foi possível carregar os alertas desta lixeira.</p>
      ) : lista.length === 0 ? (
        <div className="flex items-start gap-3 text-sm text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-marca-suave" aria-hidden />
          <p className="leading-relaxed">
            <strong className="font-medium text-foreground">Nenhum alerta aberto nesta lixeira.</strong> Isto reflete as leituras que o sistema recebeu; sem
            comunicação do dispositivo, nada novo abre.
          </p>
        </div>
      ) : (
        <ul className="-mx-5 -mb-5 divide-y divide-border/70 border-t border-border/70">
          {lista.map((a) => (
            <LinhaAlerta key={a.id} alerta={a} semLixeira />
          ))}
        </ul>
      )}
      <p className={cn('text-[13px]', lista.length > 0 ? 'mt-5' : 'mt-3')}>
        <Link
          to={`/alertas?lixeira=${lixeira.id}`}
          className="inline-flex items-center gap-1.5 rounded font-medium text-marca-media underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <History className="size-3.5" aria-hidden /> Histórico de alertas desta lixeira
        </Link>
      </p>
    </Secao>
  )
}

function Atualizacao({ atualizadoEm, atualizando, falhou, atualizar }: { atualizadoEm: number; atualizando: boolean; falhou: boolean; atualizar: () => void }) {
  const agora = useAgora(1000)
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className={cn('tabular-nums', falhou ? 'text-foreground' : 'text-muted-foreground')}>
        {atualizando ? 'Atualizando…' : `Atualizado ${formatarRelativo(atualizadoEm, agora)}`}
      </span>
      <Button variant="ghost" size="icon-sm" onClick={atualizar} disabled={atualizando} aria-label="Atualizar agora" title="Atualizar agora">
        <RefreshCw className="size-4" />
      </Button>
    </div>
  )
}

function EsqueletoDetalhe() {
  return (
    <div aria-busy="true" aria-label="Carregando lixeira" className="space-y-6">
      <Skeleton className="h-4 w-20" />
      <div className="space-y-2.5">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-[190px] rounded-xl" />
      <Skeleton className="h-[88px] rounded-xl" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          <Skeleton className="h-[460px] rounded-xl" />
          <Skeleton className="h-[320px] rounded-xl" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-[420px] rounded-xl" />
          <Skeleton className="h-[260px] rounded-xl" />
        </div>
      </div>
    </div>
  )
}
