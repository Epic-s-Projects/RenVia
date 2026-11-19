import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ListOrdered, LocateFixed, MapPin, MapPinOff, RefreshCw, Search, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Conectividade, EstadoLixeira, Origem } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { IndicadorAtualizacao } from '@/components/dominio/IndicadorAtualizacao'
import { SelectNativo } from '@/components/formulario/Campo'
import { Segmentado } from '@/components/dominio/Segmentado'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CHAVE_ALERTAS } from '@/features/alertas/consulta'
import { podeAdministrar } from '@/features/auth/permissoes'
import { useUsuario } from '@/features/auth/sessao'
import { type Filtros, ROTULO_CONECTIVIDADE, ROTULO_ESTADO, ROTULO_ORIGEM } from '@/features/lixeiras/apresentacao'
import { ErroLixeiras, SemLixeiras } from '@/features/lixeiras/componentes/Estados'
import { useLixeiras } from '@/features/lixeiras/consulta'
import { useTituloPagina } from '@/lib/titulo'
import { Legenda } from './Legenda'
import { ListaSemLocalizacao } from './ListaSemLocalizacao'
import { MapaLeaflet, type PedidoFoco } from './MapaLeaflet'
import { PainelLigacao } from './PainelLigacao'
import { PrioridadesColeta } from './PrioridadesColeta'
import { ResumoSelecionada } from './ResumoSelecionada'
import { SeletorLocalizacao, type AlvoLocalizacao } from './SeletorLocalizacao'
import { useLocalizacoes, useTodosAlertasAbertos } from './consulta'
import {
  MENSAGEM_DESTINO_LOCALIZACAO_DESCONHECIDA,
  MENSAGEM_DESTINO_SEM_LOCALIZACAO,
  type DestinoEscolhido,
  montarLigacao,
} from './ligacao'
import { type Coordenadas, referenciaInicial, temLocalizacao } from './localizacao'
import { type FiltroLocal, filtrarMapa, pinosDe, resumirLocalizacao, situacoesPorId } from './pontos'
import { destinoPrioritario, montarFila } from './prioridades'
import { AvisoMapaBase } from './saudeTiles'
import { useSaudeDosTiles } from './useSaudeDosTiles'

/**
 * Mapa operacional (Etapa 25): ONDE estão os pontos de descarte, em que situação, e quais merecem atenção.
 * Admin e operador veem o mapa da própria organização; só o admin define localizações (o Laravel confirma).
 * O superadmin nem monta esta página (SomenteOrganizacional).
 *
 * Duas consultas, nenhum dado inventado: a listagem de lixeiras (estado, ocupação, conectividade,
 * origem E as coordenadas, ver consulta.ts) e TODOS os alertas abertos (para a fila de prioridades).
 * Filtros e seleção ficam na URL: recarregar ou compartilhar o link mantém o recorte.
 */

const ESTADOS: readonly EstadoLixeira[] = ['normal', 'atencao', 'critico']
const CONECTIVIDADES: readonly Conectividade[] = ['online', 'offline', 'nunca_comunicou']
const ORIGENS: readonly Origem[] = ['real', 'simulado', 'sem_dispositivo']
const LOCAIS: readonly FiltroLocal[] = ['todas', 'com', 'sem']
const ROTULO_LOCAL: Record<FiltroLocal, string> = { todas: 'Todas as localizações', com: 'Com localização', sem: 'Sem localização' }

function valido<T extends string>(valor: string | null, permitidos: readonly T[]): T | null {
  return valor !== null && (permitidos as readonly string[]).includes(valor) ? (valor as T) : null
}

/** Id vindo da URL: só inteiro positivo sem zero à esquerda (como a rota do detalhe). */
function idDaUrl(valor: string | null): number | null {
  return valor !== null && /^[1-9]\d*$/.test(valor) ? Number(valor) : null
}

type Painel = 'prioridades' | 'sem-localizacao'

export function MapaPage() {
  useTituloPagina('Mapa')
  const usuario = useUsuario()
  const admin = podeAdministrar(usuario.papel)
  const cliente = useQueryClient()
  const [params, setParams] = useSearchParams()

  const consulta = useLixeiras()
  const alertas = useTodosAlertasAbertos()
  const lixeiras = consulta.data

  // As coordenadas vêm da própria listagem: nenhuma consulta de detalhe por lixeira.
  const localizacoes = useLocalizacoes(lixeiras)
  const saude = useSaudeDosTiles()

  // ── Filtros e seleção (URL) ───────────────────────────────────────────────
  const filtros: Filtros = {
    estado: valido(params.get('estado'), ESTADOS),
    conectividade: valido(params.get('comunicacao'), CONECTIVIDADES),
    origem: valido(params.get('origem'), ORIGENS),
    busca: params.get('busca') ?? '',
  }
  const filtroLocal = valido(params.get('local'), LOCAIS) ?? 'todas'
  const selecionadaId = idDaUrl(params.get('lixeira'))
  const algumFiltro = Boolean(filtros.estado || filtros.conectividade || filtros.origem || filtros.busca || filtroLocal !== 'todas')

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
  function limpar() {
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual)
        ;['estado', 'comunicacao', 'origem', 'busca', 'local'].forEach((c) => novo.delete(c))
        return novo
      },
      { replace: true },
    )
  }

  // ── Dados derivados ───────────────────────────────────────────────────────
  const situacoes = useMemo(() => situacoesPorId(lixeiras ?? [], localizacoes.porId), [lixeiras, localizacoes.porId])
  const resumoLocal = useMemo(() => resumirLocalizacao(lixeiras ?? [], situacoes), [lixeiras, situacoes])
  const filtradas = useMemo(
    () => filtrarMapa(lixeiras ?? [], filtros, filtroLocal, situacoes),
    // `filtros` é recriado a cada render; as dependências reais são os valores primitivos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lixeiras, filtros.estado, filtros.conectividade, filtros.origem, filtros.busca, filtroLocal, situacoes],
  )
  const pinos = useMemo(() => pinosDe(filtradas, localizacoes.porId), [filtradas, localizacoes.porId])
  const semLocalizacao = useMemo(() => filtradas.filter((l) => situacoes.get(l.id) === 'sem_localizacao'), [filtradas, situacoes])
  const fila = useMemo(() => montarFila(lixeiras ?? [], alertas.data ?? []), [lixeiras, alertas.data])
  const filaVisivel = useMemo(() => {
    if (!algumFiltro) return fila
    const visiveis = new Set(filtradas.map((l) => l.id))
    return fila.filter((i) => i.resumo !== null && visiveis.has(i.lixeira.id))
  }, [fila, filtradas, algumFiltro])

  const selecionada = lixeiras?.find((l) => l.id === selecionadaId) ?? null
  const situacaoDaSelecionada = selecionada ? (situacoes.get(selecionada.id) ?? 'desconhecida') : 'desconhecida'
  const coordenadasDaSelecionada = selecionada ? (localizacoes.porId.get(selecionada.id) ?? null) : null

  const referencia = useMemo(() => referenciaInicial(usuario.organizacao?.nome), [usuario.organizacao?.nome])

  // ── Estado de interface ───────────────────────────────────────────────────
  const [painelEscolhido, setPainelEscolhido] = useState<Painel | null>(null)
  // Sem escolha do usuário: se não há nada na fila mas há lixeiras a localizar, esse é o próximo passo útil.
  const painel: Painel = painelEscolhido ?? (fila.length === 0 && resumoLocal.semLocalizacao > 0 ? 'sem-localizacao' : 'prioridades')
  const [sinalEnquadrar, setSinalEnquadrar] = useState(0)
  const [pedidoFoco, setPedidoFoco] = useState<PedidoFoco | null>(null)
  const [alvoLocalizacao, setAlvoLocalizacao] = useState<AlvoLocalizacao | null>(null)

  // ── Ligação indicativa (Etapa 31): só estado do React, nada é gravado nem enviado ─────────────────────
  const [origem, setOrigem] = useState<Coordenadas | null>(null)
  const [escolhendoOrigem, setEscolhendoOrigem] = useState(false)
  const [destino, setDestino] = useState<DestinoEscolhido | null>(null)
  const [avisoLigacao, setAvisoLigacao] = useState<string | null>(null)
  const [sinalOrigemNoCentro, setSinalOrigemNoCentro] = useState(0)

  // "Mais prioritária" é da fila INTEIRA: um filtro da tela não muda qual lixeira é a mais prioritária.
  const prioritaria = useMemo(() => destinoPrioritario(fila), [fila])
  const resumoDoDestino = destino ? (lixeiras?.find((l) => l.id === destino.id) ?? null) : null
  const itemDoDestino = destino ? (fila.find((i) => i.lixeira.id === destino.id) ?? null) : null
  const coordenadasDoDestino = destino ? (localizacoes.porId.get(destino.id) ?? null) : null
  const ligacao = useMemo(
    () => montarLigacao(origem, temLocalizacao(coordenadasDoDestino) ? coordenadasDoDestino : null),
    [origem, coordenadasDoDestino],
  )

  const escolherOrigem = useCallback((c: Coordenadas) => {
    setOrigem(c)
    setEscolhendoOrigem(false)
    setAvisoLigacao(null)
  }, [])
  /** Sem origem, a intenção de destino fica guardada e a escolha da origem começa: a linha aparece quando ela existir. */
  function definirDestino(id: number, manual: boolean) {
    setDestino({ id, manual })
    setAvisoLigacao(null)
    if (origem === null) setEscolhendoOrigem(true)
  }
  function tracarPrioritaria() {
    if (!prioritaria) return
    const situacao = situacoes.get(prioritaria.lixeira.id) ?? 'desconhecida'
    // Sem localização: AVISA. Nunca troca em silêncio por outra lixeira nem a chama de "a mais prioritária".
    if (situacao === 'sem_localizacao') return setAvisoLigacao(`${prioritaria.lixeira.codigo}: ${MENSAGEM_DESTINO_SEM_LOCALIZACAO}`)
    if (situacao === 'desconhecida') return setAvisoLigacao(`${prioritaria.lixeira.codigo}: ${MENSAGEM_DESTINO_LOCALIZACAO_DESCONHECIDA}`)
    definirDestino(prioritaria.lixeira.id, false)
  }
  function tracarPara(id: number) {
    if (situacoes.get(id) !== 'localizada') return
    definirDestino(id, true)
  }
  function limparLigacao() {
    setDestino(null)
    setAvisoLigacao(null)
  }
  // Esc cancela a escolha do ponto de partida.
  useEffect(() => {
    if (!escolhendoOrigem) return
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEscolhendoOrigem(false)
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [escolhendoOrigem])

  function centralizar(id: number) {
    setPedidoFoco((p) => ({ id, n: (p?.n ?? 0) + 1 }))
  }
  /** Do marcador: só destaca (o ponto já está à vista). Das listas: destaca e centraliza. */
  function selecionar(id: number | null, comCentralizacao = false) {
    definir('lixeira', id === null ? null : String(id))
    if (id !== null && comCentralizacao && situacoes.get(id) === 'localizada') centralizar(id)
  }
  function editarLocalizacao(id: number) {
    const l = lixeiras?.find((x) => x.id === id)
    const c = localizacoes.porId.get(id)
    if (!l || !c) return
    setEscolhendoOrigem(false)
    setAlvoLocalizacao({ id, codigo: l.codigo, latitude: c.latitude, longitude: c.longitude })
  }

  // Chegou por um link com ?lixeira=ID (ex.: "Ver no mapa" do detalhe): centraliza UMA vez, quando a
  // localização for conhecida.
  const focoInicial = useRef(false)
  useEffect(() => {
    if (focoInicial.current || selecionadaId === null) return
    if (situacoes.get(selecionadaId) === 'localizada') {
      focoInicial.current = true
      centralizar(selecionadaId)
    }
  }, [selecionadaId, situacoes])

  // Falha numa atualização automática: mantém os dados na tela e avisa uma vez.
  const falhaAoAtualizar = consulta.isError && lixeiras !== undefined
  useEffect(() => {
    if (falhaAoAtualizar) {
      toast.error('Não foi possível atualizar o mapa.', { id: 'mapa-falha-atualizacao', description: 'Os dados exibidos são da última atualização bem-sucedida.' })
    }
  }, [falhaAoAtualizar, consulta.errorUpdatedAt])

  const atualizarTudo = () => {
    void consulta.refetch()
    void cliente.invalidateQueries({ queryKey: CHAVE_ALERTAS })
  }
  const tentarLocalizacoesDeNovo = () => void consulta.refetch()

  // ── Telas de carregamento, erro e vazio ───────────────────────────────────
  const cabecalho = (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-[34px] leading-none font-semibold text-forte sm:text-[38px]">Mapa</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {usuario.organizacao?.nome}
          {lixeiras && (
            <>
              {' · '}
              <span className="tabular-nums">{lixeiras.length}</span> {lixeiras.length === 1 ? 'lixeira' : 'lixeiras'}
            </>
          )}
        </p>
      </div>
      {consulta.data && <IndicadorAtualizacao atualizadoEm={consulta.dataUpdatedAt} atualizando={consulta.isFetching} falhou={falhaAoAtualizar} atualizar={atualizarTudo} />}
    </header>
  )

  if (consulta.isPending) {
    return (
      <div className="space-y-6">
        {cabecalho}
        <div aria-busy="true" aria-label="Carregando o mapa" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <Skeleton className="h-[440px] rounded-xl lg:h-[620px]" />
          <Skeleton className="h-[320px] rounded-xl lg:h-[620px]" />
        </div>
      </div>
    )
  }

  if (consulta.isError && !lixeiras) {
    return (
      <div className="space-y-6">
        {cabecalho}
        <ErroLixeiras erro={consulta.error} tentarNovamente={() => void consulta.refetch()} tentando={consulta.isFetching} />
      </div>
    )
  }

  if (!lixeiras || lixeiras.length === 0) {
    // Nenhuma lixeira cadastrada: outra coisa que "nenhuma lixeira localizada".
    return (
      <div className="space-y-6">
        {cabecalho}
        <SemLixeiras />
      </div>
    )
  }

  const verificando = localizacoes.carregando
  const semPinos = pinos.length === 0

  return (
    <div className="space-y-5">
      {cabecalho}

      {/* Resumo: só contagens reais. */}
      <ul className="flex flex-wrap gap-2 text-[13px]" aria-label="Resumo dos pontos">
        <Chip destaque>
          <span className="tabular-nums">{resumoLocal.localizadas}</span> de <span className="tabular-nums">{resumoLocal.total}</span> localizadas
        </Chip>
        {resumoLocal.semLocalizacao > 0 && (
          <Chip>
            <span className="tabular-nums">{resumoLocal.semLocalizacao}</span> sem localização
          </Chip>
        )}
        {verificando && <Chip>Verificando localizações…</Chip>}
        <Chip>
          <span className="tabular-nums">{fila.length}</span> {fila.length === 1 ? 'ponto' : 'pontos'} na fila de prioridades
        </Chip>
      </ul>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-1 basis-60 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={filtros.busca}
            onChange={(e) => definir('busca', e.target.value)}
            placeholder="Buscar por código ou descrição"
            aria-label="Buscar lixeiras"
            className="h-10 bg-card pl-9"
          />
        </div>
        <div className="grid min-w-full flex-[3] grid-cols-2 gap-2.5 sm:grid-cols-4 lg:min-w-0">
          <SelectNativo aria-label="Filtrar por estado" value={filtros.estado ?? ''} onChange={(e) => definir('estado', e.target.value)}>
            <option value="">Todos os estados</option>
            {ESTADOS.map((e) => (
              <option key={e} value={e}>
                {ROTULO_ESTADO[e]}
              </option>
            ))}
          </SelectNativo>
          <SelectNativo aria-label="Filtrar por conectividade" value={filtros.conectividade ?? ''} onChange={(e) => definir('comunicacao', e.target.value)}>
            <option value="">Toda conectividade</option>
            {CONECTIVIDADES.map((c) => (
              <option key={c} value={c}>
                {ROTULO_CONECTIVIDADE[c]}
              </option>
            ))}
          </SelectNativo>
          <SelectNativo aria-label="Filtrar por origem dos dados" value={filtros.origem ?? ''} onChange={(e) => definir('origem', e.target.value)}>
            <option value="">Real e simulado</option>
            {ORIGENS.map((o) => (
              <option key={o} value={o}>
                {ROTULO_ORIGEM[o]}
              </option>
            ))}
          </SelectNativo>
          <SelectNativo aria-label="Filtrar por localização" value={filtroLocal} onChange={(e) => definir('local', e.target.value === 'todas' ? null : e.target.value)}>
            {LOCAIS.map((l) => (
              <option key={l} value={l}>
                {ROTULO_LOCAL[l]}
              </option>
            ))}
          </SelectNativo>
        </div>
        {algumFiltro && (
          <Button type="button" variant="ghost" onClick={limpar} className="h-10">
            <X className="size-4" /> Limpar filtros
          </Button>
        )}
      </div>
      {algumFiltro && (
        <p role="status" className="-mt-2 text-[13px] text-muted-foreground">
          Mostrando <span className="tabular-nums">{filtradas.length}</span> de <span className="tabular-nums">{lixeiras.length}</span> lixeiras.
        </p>
      )}

      {localizacoes.falhas > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-status-atencao bg-status-atencao/15 px-3.5 py-2.5 text-[13px] text-atencao-fg">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 basis-56">
            Não foi possível obter a localização de <strong className="tabular-nums">{localizacoes.falhas}</strong> {localizacoes.falhas === 1 ? 'lixeira' : 'lixeiras'}. Elas não aparecem no mapa
            nem na lista de lixeiras sem localização, mas continuam na fila de prioridades.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={tentarLocalizacoesDeNovo} className="bg-card">
            <RefreshCw className="size-3.5" /> Tentar novamente
          </Button>
        </div>
      )}

      {saude.indisponivel && <AvisoMapaBase aoTentarNovamente={saude.tentarNovamente} />}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Mapa + legenda. Abaixo de lg a coluna "some" (contents): o mapa, o painel de prioridades e, por último, a legenda empilham, para a fila não ficar 600 px abaixo da dobra. */}
        <div className="contents lg:block lg:min-w-0 lg:space-y-4">
          <div className="relative h-[440px] overflow-hidden rounded-xl border border-border shadow-cartao-leve sm:h-[520px] lg:h-[620px]">
            <MapaLeaflet
              pinos={pinos}
              selecionadaId={selecionadaId}
              aoSelecionar={(id) => selecionar(id)}
              referencia={referencia}
              sinalEnquadrar={sinalEnquadrar}
              pedidoFoco={pedidoFoco}
              saude={saude}
              origem={origem}
              ligacao={ligacao}
              escolhendoOrigem={escolhendoOrigem}
              aoEscolherOrigem={escolherOrigem}
              sinalOrigemNoCentro={sinalOrigemNoCentro}
            />

            {escolhendoOrigem && (
              <div
                role="status"
                className="absolute inset-x-3 top-14 z-[1000] flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-card/95 p-2.5 text-[13px] shadow-lg ring-1 ring-anel sm:inset-x-auto sm:top-3 sm:left-16 sm:max-w-sm"
              >
                <span className="min-w-0 basis-full font-medium text-forte sm:flex-1 sm:basis-40">Clique no mapa para escolher o ponto de partida.</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setSinalOrigemNoCentro((n) => n + 1)}>
                  <MapPin /> Usar o centro do mapa
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEscolhendoOrigem(false)} aria-label="Cancelar escolha do ponto de partida" className="max-sm:px-2">
                  <X /> <span className="max-sm:sr-only">Cancelar</span>
                </Button>
              </div>
            )}

            {!semPinos && (
              <Button type="button" size="sm" variant="outline" onClick={() => setSinalEnquadrar((n) => n + 1)} className="absolute top-3 right-3 z-[1000] bg-card shadow-sm">
                <LocateFixed /> Enquadrar pontos
              </Button>
            )}

            {semPinos && (
              <div className="pointer-events-none absolute inset-x-3 top-3 z-[1000] flex justify-center">
                <div role="status" className="pointer-events-auto max-w-md rounded-xl bg-card/95 p-4 text-center shadow-lg ring-1 ring-anel">
                  <MapPinOff className="mx-auto size-6 text-marca-suave" aria-hidden />
                  <p className="mt-2 text-sm font-semibold text-forte">
                    {verificando
                      ? 'Verificando as localizações…'
                      : resumoLocal.localizadas === 0
                        ? 'Nenhuma lixeira possui localização cadastrada.'
                        : 'Nenhum ponto localizado corresponde aos filtros.'}
                  </p>
                  {!verificando && resumoLocal.localizadas === 0 && (
                    <>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                        Defina a localização dos pontos para visualizá-los no mapa.{' '}
                        {admin ? 'Use “Definir localização” na lista ao lado.' : 'A localização é definida por um administrador da organização.'}
                      </p>
                      {resumoLocal.semLocalizacao > 0 && painel !== 'sem-localizacao' && (
                        <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => setPainelEscolhido('sem-localizacao')}>
                          Ver lixeiras sem localização
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {selecionada && (
              <ResumoSelecionada
                lixeira={selecionada}
                coordenadas={coordenadasDaSelecionada}
                situacao={situacaoDaSelecionada}
                podeEditar={admin}
                aoFechar={() => selecionar(null)}
                aoCentralizar={() => centralizar(selecionada.id)}
                aoEditarLocalizacao={() => editarLocalizacao(selecionada.id)}
                className="absolute inset-x-3 bottom-7 z-[1000] sm:right-auto sm:w-[340px]"
              />
            )}
          </div>
          <PainelLigacao
            origem={origem}
            escolhendoOrigem={escolhendoOrigem}
            aoAlternarEscolha={() => setEscolhendoOrigem((v) => !v)}
            prioritaria={prioritaria}
            aoTracarPrioritaria={tracarPrioritaria}
            destino={destino}
            resumoDoDestino={resumoDoDestino}
            itemDoDestino={itemDoDestino}
            ehPrioritario={destino !== null && prioritaria?.lixeira.id === destino.id}
            ligacao={ligacao}
            aviso={avisoLigacao}
            aoLimpar={limparLigacao}
          />
          <div className="max-lg:order-last">
            <Legenda />
          </div>
        </div>

        {/* Painel lateral: prioridades e lixeiras sem localização */}
        <aside aria-label="Prioridades e lixeiras sem localização" className="min-w-0 space-y-3 lg:max-h-[calc(620px+9rem)] lg:overflow-y-auto lg:pr-1">
          <Segmentado
            rotulo="Painel"
            valor={painel}
            onChange={(p) => setPainelEscolhido(p)}
            opcoes={[
              { valor: 'prioridades', rotulo: 'Prioridades', contagem: filaVisivel.length },
              { valor: 'sem-localizacao', rotulo: 'Sem localização', contagem: semLocalizacao.length },
            ]}
            className="w-full"
          />

          {painel === 'prioridades' ? (
            <section aria-label="Prioridades de coleta">
              <p className="mb-3 flex items-start gap-1.5 text-[13px] leading-relaxed text-muted-foreground">
                <ListOrdered className="mt-0.5 size-4 shrink-0" aria-hidden />
                Pontos com alerta aberto, da maior ocupação para a menor, separados entre os que têm comunicação recente (coleta) e os que precisam de verificação no local. É uma ordem de leitura, não uma rota de coleta.
              </p>
              {alertas.isPending ? (
                <Skeleton className="h-40 rounded-xl" />
              ) : alertas.isError && !alertas.data ? (
                <Moldura
                  compacta
                  icone={<TriangleAlert className="size-6" />}
                  titulo="Não foi possível carregar os alertas"
                  texto="Sem eles, a fila de prioridades não pode ser montada. O mapa e a lista de lixeiras continuam disponíveis."
                  acao={
                    <Button variant="outline" onClick={() => void alertas.refetch()} disabled={alertas.isFetching}>
                      <RefreshCw className="size-4" /> {alertas.isFetching ? 'Tentando…' : 'Tentar novamente'}
                    </Button>
                  }
                />
              ) : (
                <PrioridadesColeta
                  itens={filaVisivel}
                  situacoes={situacoes}
                  selecionadaId={selecionadaId}
                  aoSelecionar={(id) => selecionar(id, true)}
                  podeEditar={admin}
                  aoEditarLocalizacao={editarLocalizacao}
                  aoCentralizar={centralizar}
                  aoTracarLigacao={tracarPara}
                  destinoId={destino?.id ?? null}
                  filtrado={algumFiltro && fila.length > 0}
                />
              )}
            </section>
          ) : (
            <section aria-label="Lixeiras sem localização">
              <ListaSemLocalizacao
                lixeiras={semLocalizacao}
                totalSemFiltro={resumoLocal.semLocalizacao}
                carregando={verificando}
                selecionadaId={selecionadaId}
                aoSelecionar={(id) => selecionar(id)}
                podeEditar={admin}
                aoDefinir={editarLocalizacao}
              />
            </section>
          )}
        </aside>
      </div>

      {admin && <SeletorLocalizacao alvo={alvoLocalizacao} aoFechar={() => setAlvoLocalizacao(null)} />}
    </div>
  )
}

function Chip({ children, destaque = false }: { children: ReactNode; destaque?: boolean }) {
  return (
    <li className={destaque ? 'rounded-full bg-solido px-3 py-1 font-medium text-white' : 'rounded-full border border-border bg-card px-3 py-1 text-muted-foreground'}>{children}</li>
  )
}

