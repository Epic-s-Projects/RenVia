import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import L from 'leaflet'
import { MapPin, MousePointerClick } from 'lucide-react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import { AvisoDeErro, Campo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUsuario } from '@/features/auth/sessao'
import { useAtualizarLixeira } from '@/features/lixeiras/admin/consulta'
import { cn } from '@/lib/utils'
import { ATRIBUICAO, URL_TILES } from './MapaLeaflet'
import { type ResultadoPar, lerPar, mesmoPar, textoDe } from './coordenadas'
import { type Coordenadas, formatarCoordenadas, limitarCasas, referenciaInicial, temLocalizacao } from './localizacao'
import { AvisoMapaBase } from './saudeTiles'
import { useSaudeDosTiles } from './useSaudeDosTiles'

/**
 * Escolher uma LOCALIZAÇÃO no mapa (só o admin; o Laravel confirma a permissão). Uma única implementação
 * de clique, arraste, digitação, validação e prévia (`EscolhaDeCoordenadas`), com DOIS modos, que a
 * interface de propriedades (`PropsSeletor`) impede de misturar:
 *
 * - `edicao` (Etapa 25, o padrão): uma lixeira JÁ existente, num diálogo. Clique, arraste ou digitação →
 *   "Salvar localização" → PATCH /api/v1/lixeiras/{id}, só com `latitude` e `longitude` (nunca a
 *   geometria: o 409 `geometria_com_leituras` não se aplica a coordenadas). Um clique NUNCA grava.
 * - `selecao` (Etapa 29): a lixeira AINDA NÃO existe (cadastro). É um painel, não um diálogo: o
 *   formulário "Nova lixeira" o mostra no lugar do próprio conteúdo, dentro do seu único Dialog. Não tem
 *   id, não faz PATCH nem POST e não persiste nada: só DEVOLVE a coordenada confirmada ao formulário
 *   (`aoConfirmar`), que continua sendo quem cria a lixeira. "Voltar" descarta o rascunho do mapa.
 *
 * O mapa só atende o mouse e o toque; o equivalente por teclado e leitor de tela são os dois campos de
 * coordenadas, que fazem tudo o que o mapa faz.
 */

export interface AlvoLocalizacao {
  id: number
  codigo: string
  /** Coordenadas atuais; (0, 0) = ainda sem localização. */
  latitude: number
  longitude: number
}

interface PropsEdicao {
  modo?: 'edicao'
  alvo: AlvoLocalizacao | null
  aoFechar: () => void
  // Só existem na seleção: aqui seriam um erro de tipo, não um callback ignorado em silêncio.
  inicial?: never
  aoConfirmar?: never
  aoVoltar?: never
}

interface PropsSelecao {
  modo: 'selecao'
  /** Último ponto JÁ confirmado no formulário; `null` = nenhum. Serve de ponto de partida do rascunho. */
  inicial: Coordenadas | null
  /** Devolve a coordenada ao formulário. Não persiste nada. */
  aoConfirmar: (c: Coordenadas) => void
  /** Sai do painel SEM confirmar: o rascunho é descartado e o ponto anterior (se houver) permanece. */
  aoVoltar: () => void
  // Só existem na edição: sem id, sem PATCH, sem diálogo próprio.
  alvo?: never
  aoFechar?: never
}

export type PropsSeletor = PropsEdicao | PropsSelecao

export function SeletorLocalizacao(props: PropsSeletor) {
  if (props.modo === 'selecao') return <PainelDeSelecao inicial={props.inicial} aoConfirmar={props.aoConfirmar} aoVoltar={props.aoVoltar} />
  const { alvo, aoFechar } = props
  return (
    <Dialog open={alvo !== null} onOpenChange={(aberto) => !aberto && aoFechar()}>
      {/* Só monta aberto: o mapa nasce e é destruído a cada abertura (sem instância nem ouvinte sobrando). */}
      <DialogContent className="max-w-3xl">{alvo && <Corpo alvo={alvo} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

const ICONE_ESCOLHIDO = L.divIcon({
  html: '<span class="seletor-pino" aria-hidden="true"></span>',
  className: 'seletor-pino-renvia',
  iconSize: [30, 38],
  iconAnchor: [15, 34],
})

/** O clique no mapa escolhe o ponto. */
function CliqueEscolhe({ aoEscolher }: { aoEscolher: (c: Coordenadas) => void }) {
  useMapEvents({
    click(e) {
      // wrap(): o mapa repete o mundo; um clique na "cópia" daria longitude fora de −180..180.
      const p = e.latlng.wrap()
      aoEscolher({ latitude: limitarCasas(p.lat), longitude: limitarCasas(p.lng) })
    },
  })
  return null
}

/** Digitou coordenadas fora da vista: leva o mapa até elas (um clique não move a vista). */
function AcompanhaOPar({ par }: { par: Coordenadas | null }) {
  const map = useMap()
  useEffect(() => {
    if (!par) return
    const ponto = L.latLng(par.latitude, par.longitude)
    if (!map.getBounds().contains(ponto)) map.setView(ponto, Math.max(map.getZoom(), 16), { animate: false })
  }, [map, par])
  return null
}

function InvalidaTamanho() {
  const map = useMap()
  useEffect(() => {
    const observador = new ResizeObserver(() => map.invalidateSize())
    observador.observe(map.getContainer())
    return () => observador.disconnect()
  }, [map])
  return null
}

/**
 * A ÚNICA implementação de escolha de coordenadas: mapa (clique, arraste), campos de latitude e longitude,
 * prévia e aviso de tiles. Controlada: quem a usa guarda o texto dos campos e decide o que fazer com o par
 * (salvar por PATCH na edição, devolver ao formulário na seleção).
 */
function EscolhaDeCoordenadas({
  latitude,
  longitude,
  aoEscolher,
  aoDigitar,
  resultado,
  erroLatitude,
  erroLongitude,
  centro,
  zoom,
  rotuloValores,
  textoSemPonto,
  avisoSemMudanca,
  classeDoMapa,
}: {
  latitude: string
  longitude: string
  /** Clique no mapa ou arraste do marcador. */
  aoEscolher: (c: Coordenadas) => void
  aoDigitar: (campo: 'latitude' | 'longitude', valor: string) => void
  resultado: ResultadoPar
  erroLatitude?: string
  erroLongitude?: string
  centro: Coordenadas
  zoom: number
  rotuloValores: string
  /** O que dizer enquanto os campos estão vazios. */
  textoSemPonto: string
  /** Mostrado quando o par digitado é o que já está cadastrado. */
  avisoSemMudanca?: string
  classeDoMapa?: string
}) {
  const saude = useSaudeDosTiles()
  const { par, erros, vazio } = resultado

  // O marcador guarda os eventos uma vez; o ref entrega sempre a versão atual de `aoEscolher`.
  const escolherAtual = useRef(aoEscolher)
  useEffect(() => {
    escolherAtual.current = aoEscolher
  })
  const eventosDoMarcador = useMemo(
    () => ({
      dragend(e: L.LeafletEvent) {
        const p = (e.target as L.Marker).getLatLng().wrap()
        escolherAtual.current({ latitude: limitarCasas(p.lat), longitude: limitarCasas(p.lng) })
      },
    }),
    [],
  )

  return (
    <>
      {saude.indisponivel && <AvisoMapaBase aoTentarNovamente={saude.tentarNovamente} />}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className={cn('relative h-[300px] overflow-hidden rounded-xl border border-border md:h-[340px]', classeDoMapa)}>
          <MapContainer
            center={[centro.latitude, centro.longitude]}
            zoom={zoom}
            minZoom={2}
            className="h-full w-full"
            // O MapContainer não repassa aria-* ao elemento: o nome acessível entra pelo contêiner do Leaflet.
            ref={(mapa) => {
              const el = mapa?.getContainer()
              el?.setAttribute('role', 'group')
              el?.setAttribute('aria-label', 'Mapa para escolher a localização')
            }}
          >
            <TileLayer
              key={saude.tentativa}
              url={URL_TILES}
              attribution={ATRIBUICAO}
              maxZoom={19}
              eventHandlers={{ tileerror: saude.aoFalhar, tileload: saude.aoCarregar }}
            />
            <InvalidaTamanho />
            <CliqueEscolhe aoEscolher={aoEscolher} />
            <AcompanhaOPar par={par} />
            {par && <Marker position={[par.latitude, par.longitude]} icon={ICONE_ESCOLHIDO} draggable eventHandlers={eventosDoMarcador} keyboard={false} />}
          </MapContainer>
          {!par && (
            <p className="pointer-events-none absolute inset-x-3 top-3 z-[1000] flex items-center gap-2 rounded-lg bg-card/95 px-3 py-2 text-[13px] text-forte shadow-sm ring-1 ring-anel">
              <MousePointerClick className="size-4 shrink-0 text-roxo-texto" aria-hidden />
              Clique no mapa para escolher o ponto.
            </p>
          )}
        </div>

        <div className="space-y-4">
          <Campo rotulo="Latitude" obrigatorio erro={erroLatitude} dica="De −90 a 90, até 6 casas. Norte é positivo.">
            {(p) => <Input {...p} inputMode="decimal" autoComplete="off" value={latitude} onChange={(e) => aoDigitar('latitude', e.target.value)} className="h-10 bg-campo tabular-nums" placeholder="−22,376053" />}
          </Campo>
          <Campo rotulo="Longitude" obrigatorio erro={erroLongitude} dica="De −180 a 180, até 6 casas. Oeste é negativo.">
            {(p) => <Input {...p} inputMode="decimal" autoComplete="off" value={longitude} onChange={(e) => aoDigitar('longitude', e.target.value)} className="h-10 bg-campo tabular-nums" placeholder="−47,370109" />}
          </Campo>

          <div aria-live="polite" className="rounded-lg bg-background p-3 text-[13px] leading-relaxed">
            {erros.par ? (
              <p className="text-destructive">{erros.par}</p>
            ) : par ? (
              <>
                <p className="flex items-center gap-1.5 font-medium text-forte">
                  <MapPin className="size-4 text-roxo-texto" aria-hidden /> {rotuloValores}
                </p>
                <p className="mt-1 font-mono text-[12px] text-foreground tabular-nums">{formatarCoordenadas(par)}</p>
                {avisoSemMudanca && <p className="mt-1 text-muted-foreground">{avisoSemMudanca}</p>}
              </>
            ) : (
              <p className="text-muted-foreground">{vazio ? textoSemPonto : 'Corrija as coordenadas para ver o ponto.'}</p>
            )}
          </div>
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------------------------------
// Modo `edicao`: lixeira existente, PATCH.

function Corpo({ alvo, aoFechar }: { alvo: AlvoLocalizacao; aoFechar: () => void }) {
  const usuario = useUsuario()
  // O mapa mantém uma consulta de detalhe por lixeira: o diálogo fecha quando o servidor responde, sem esperar todas serem buscadas de novo.
  const salvar = useAtualizarLixeira(alvo.id, { aguardarAtualizacao: false })
  const atual: Coordenadas = { latitude: alvo.latitude, longitude: alvo.longitude }
  const jaLocalizada = temLocalizacao(atual)
  const referencia = useMemo(() => referenciaInicial(usuario.organizacao?.nome), [usuario.organizacao?.nome])

  const [latitude, setLatitude] = useState(jaLocalizada ? textoDe(atual.latitude) : '')
  const [longitude, setLongitude] = useState(jaLocalizada ? textoDe(atual.longitude) : '')
  const resultado = lerPar(latitude, longitude)
  const { par, erros } = resultado

  function escolher(c: Coordenadas) {
    setLatitude(textoDe(c.latitude))
    setLongitude(textoDe(c.longitude))
    salvar.reset()
  }

  const semMudanca = par !== null && jaLocalizada && mesmoPar(par, atual)
  const centro = jaLocalizada ? atual : referencia.centro
  const zoom = jaLocalizada ? 17 : referencia.zoom

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (!par || salvar.isPending || semMudanca) return
    salvar.mutate(
      { latitude: par.latitude, longitude: par.longitude },
      {
        onSuccess: () => {
          toast.success(`Localização de ${alvo.codigo} ${jaLocalizada ? 'atualizada' : 'definida'}.`, { description: formatarCoordenadas(par) })
          aoFechar()
        },
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>
          {jaLocalizada ? 'Editar' : 'Definir'} localização de {alvo.codigo}
        </DialogTitle>
        <DialogDescription>
          Clique no mapa para escolher o ponto, arraste o marcador para ajustar, ou digite as coordenadas. Nada é gravado até você confirmar em “Salvar localização”.
        </DialogDescription>
      </DialogHeader>

      <DialogBody className="space-y-4">
        <AvisoDeErro erro={salvar.erro} extras={camposSemLugar(salvar.erro, ['latitude', 'longitude'])} />
        <EscolhaDeCoordenadas
          latitude={latitude}
          longitude={longitude}
          aoEscolher={escolher}
          aoDigitar={(campo, valor) => (campo === 'latitude' ? setLatitude(valor) : setLongitude(valor))}
          resultado={resultado}
          erroLatitude={erros.latitude ?? erroDoCampo(salvar.erro, 'latitude')}
          erroLongitude={erros.longitude ?? erroDoCampo(salvar.erro, 'longitude')}
          centro={centro}
          zoom={zoom}
          rotuloValores="Valores a salvar"
          textoSemPonto={jaLocalizada ? '' : 'Esta lixeira ainda não tem localização cadastrada.'}
          avisoSemMudanca={semMudanca ? 'É a localização que já está cadastrada.' : undefined}
        />
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={salvar.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={!par || semMudanca || salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : 'Salvar localização'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ---------------------------------------------------------------------------------------------------
// Modo `selecao`: lixeira ainda inexistente; devolve a coordenada, não persiste nada.

function PainelDeSelecao({ inicial, aoConfirmar, aoVoltar }: { inicial: Coordenadas | null; aoConfirmar: (c: Coordenadas) => void; aoVoltar: () => void }) {
  const usuario = useUsuario()
  const referencia = useMemo(() => referenciaInicial(usuario.organizacao?.nome), [usuario.organizacao?.nome])
  const jaEscolhido = inicial !== null && temLocalizacao(inicial)

  // Rascunho: só vale aqui dentro. "Voltar" o descarta; "Usar esta localização" o entrega ao formulário.
  const [latitude, setLatitude] = useState(jaEscolhido ? textoDe(inicial.latitude) : '')
  const [longitude, setLongitude] = useState(jaEscolhido ? textoDe(inicial.longitude) : '')
  const resultado = lerPar(latitude, longitude)
  const { par, erros } = resultado

  // O foco vai para o título ao entrar no painel (o botão que o abriu saiu da tela).
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    titulo.current?.focus()
  }, [])

  function escolher(c: Coordenadas) {
    setLatitude(textoDe(c.latitude))
    setLongitude(textoDe(c.longitude))
  }

  function confirmar(evento: FormEvent) {
    evento.preventDefault()
    if (par) aoConfirmar(par)
  }

  return (
    <form onSubmit={confirmar} noValidate aria-labelledby="seletor-titulo" className="flex min-h-0 flex-col" data-painel="localizacao">
      <div className="flex flex-col gap-1.5 px-6 pt-6 pr-12">
        <h2 id="seletor-titulo" ref={titulo} tabIndex={-1} className="font-heading text-xl leading-tight font-semibold text-forte outline-none">
          Localização da nova lixeira
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Clique no mapa para escolher o ponto, arraste o marcador para ajustar, ou digite as coordenadas. Nada é gravado agora: a lixeira só é criada em “Criar lixeira”.
        </p>
      </div>

      <DialogBody className="space-y-4">
        <EscolhaDeCoordenadas
          latitude={latitude}
          longitude={longitude}
          aoEscolher={escolher}
          aoDigitar={(campo, valor) => (campo === 'latitude' ? setLatitude(valor) : setLongitude(valor))}
          resultado={resultado}
          erroLatitude={erros.latitude}
          erroLongitude={erros.longitude}
          centro={jaEscolhido ? inicial : referencia.centro}
          zoom={jaEscolhido ? 17 : referencia.zoom}
          rotuloValores="Valores a usar"
          textoSemPonto="Ainda não há ponto escolhido."
          classeDoMapa="h-[320px] md:h-[400px]"
        />
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoVoltar}>
          Voltar
        </Button>
        <Button type="submit" variant="cta" disabled={!par}>
          Usar esta localização
        </Button>
      </DialogFooter>
    </form>
  )
}
