import { Fragment, memo, useEffect, useMemo, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import './mapa.css'
import L from 'leaflet'
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { usaMovimentoReduzido } from '@/lib/animacao'
import {
  type Coordenadas,
  type ReferenciaInicial,
  ZOOM_MAXIMO_ENQUADRAMENTO,
  ZOOM_UM_PONTO,
  assinaturaDosPontos,
  coordenadasValidas,
  enquadramentoDe,
  limitarCasas,
  temLocalizacao,
} from './localizacao'
import { formatarDistancia } from './distancia'
import { type Ligacao, assinaturaDaLigacao } from './ligacao'
import { iconeDoPino, rotuloDoPino } from './marcador'
import type { PinoMapa } from './pontos'
import type { useSaudeDosTiles } from './useSaudeDosTiles'

/**
 * O mapa (Leaflet + OpenStreetMap). Quem importa o Leaflet (este arquivo, marcador.ts e o
 * SeletorLocalizacao) só é carregado sob demanda, pela rota /mapa e pelos formulários de lixeira: o
 * Leaflet não entra no pacote inicial.
 *
 * TILES: OpenStreetMap online (https://tile.openstreetmap.org), com a atribuição visível no próprio
 * mapa, como a política de uso dos tiles exige. Sem pré-carregamento em massa, sem cache offline dos
 * tiles públicos e sem chave de API. Se falharem, ver useSaudeDosTiles.ts.
 */

export const URL_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const ATRIBUICAO = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'

export interface PedidoFoco {
  id: number
  /** Muda a cada pedido, para centralizar de novo na MESMA lixeira. */
  n: number
}

type SaudeTiles = ReturnType<typeof useSaudeDosTiles>

const PADDING_ENQUADRAMENTO: L.PointTuple = [56, 56]

/** Mapas escondidos (aba oculta, elemento sem tamanho ainda) têm tamanho zero: o zoom calculado seria inválido. */
const temTamanho = (map: L.Map) => map.getSize().x > 0 && map.getSize().y > 0

function aplicarEnquadramento(map: L.Map, pinos: readonly Coordenadas[], referencia: ReferenciaInicial): void {
  const e = enquadramentoDe(pinos)
  if (e.tipo === 'nenhum') {
    map.setView([referencia.centro.latitude, referencia.centro.longitude], referencia.zoom, { animate: false })
  } else if (e.tipo === 'ponto') {
    map.setView([e.centro.latitude, e.centro.longitude], e.zoom, { animate: false })
  } else {
    const limites = L.latLngBounds([e.sudoeste.latitude, e.sudoeste.longitude], [e.nordeste.latitude, e.nordeste.longitude])
    if (temTamanho(map)) map.fitBounds(limites, { padding: PADDING_ENQUADRAMENTO, maxZoom: ZOOM_MAXIMO_ENQUADRAMENTO, animate: false })
    else map.setView(limites.getCenter(), ZOOM_UM_PONTO - 2, { animate: false })
  }
}

/**
 * Enquadra os pontos da organização: na primeira vez, quando o CONJUNTO de pontos muda (uma localização
 * nova, uma removida) e quando o usuário pede ("Enquadrar pontos"). NÃO reenquadra a cada atualização
 * de 30 s: o usuário que está explorando o mapa não pode ser arrancado do lugar. Também acompanha o
 * tamanho do elemento (invalidateSize) e, se o mapa nasceu sem tamanho, enquadra quando ele ganhar.
 */
function AjusteDeVista({ pinos, referencia, sinalEnquadrar }: { pinos: readonly PinoMapa[]; referencia: ReferenciaInicial; sinalEnquadrar: number }) {
  const map = useMap()
  const assinatura = useMemo(() => assinaturaDosPontos(pinos), [pinos])
  const ultima = useRef<{ assinatura: string; sinal: number; referencia: ReferenciaInicial } | null>(null)
  const pendente = useRef(false)
  // O efeito não precisa reexecutar quando o array de pontos é recriado: só a assinatura importa.
  const pontos = useRef(pinos)
  useEffect(() => {
    pontos.current = pinos
  })

  useEffect(() => {
    const anterior = ultima.current
    if (anterior && anterior.assinatura === assinatura && anterior.sinal === sinalEnquadrar && anterior.referencia === referencia) return
    ultima.current = { assinatura, sinal: sinalEnquadrar, referencia }
    aplicarEnquadramento(map, pontos.current, referencia)
    pendente.current = !temTamanho(map)
  }, [map, assinatura, sinalEnquadrar, referencia])

  useEffect(() => {
    const elemento = map.getContainer()
    const observador = new ResizeObserver(() => {
      map.invalidateSize()
      if (pendente.current && temTamanho(map)) {
        pendente.current = false
        aplicarEnquadramento(map, pontos.current, referencia)
      }
    })
    observador.observe(elemento)
    return () => observador.disconnect()
  }, [map, referencia])

  return null
}

/** "Centralizar no mapa": voa até o ponto pedido (sem animação se o usuário pede menos movimento). */
function FocoNoPonto({ pedido, pinos }: { pedido: PedidoFoco | null; pinos: readonly PinoMapa[] }) {
  const map = useMap()
  const pontos = useRef(pinos)
  useEffect(() => {
    pontos.current = pinos
  })

  useEffect(() => {
    if (!pedido) return
    const alvo = pontos.current.find((p) => p.id === pedido.id)
    if (!alvo || !temLocalizacao(alvo)) return
    const zoom = Math.max(map.getZoom(), 16)
    if (usaMovimentoReduzido()) map.setView([alvo.latitude, alvo.longitude], zoom, { animate: false })
    else map.flyTo([alvo.latitude, alvo.longitude], zoom, { duration: 0.7 })
  }, [map, pedido])

  return null
}

/** Ícone do ponto de partida: azul (nenhum estado de lixeira é azul), com o rótulo em texto. Não interativo. */
const ICONE_ORIGEM = L.divIcon({
  className: 'pino-origem',
  html: '<span class="pino-origem__ponto"></span><span class="pino-origem__rotulo">Origem</span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
})

function PontoDeOrigem({ origem }: { origem: Coordenadas }) {
  return <Marker position={[origem.latitude, origem.longitude]} icon={ICONE_ORIGEM} interactive={false} keyboard={false} zIndexOffset={900} title="Ponto de partida" />
}

/**
 * Escolha do ponto de partida. Enquanto `ativa`, UM clique no mapa define a origem. O clique num marcador
 * não chega aqui (o Marcador do Leaflet não propaga o clique ao mapa) e os botões ficam FORA do contêiner
 * do mapa. Sem GPS, sem geolocalização: só o ponto que a pessoa escolheu.
 */
function CapturaDeOrigem({ ativa, aoEscolher }: { ativa: boolean; aoEscolher: (c: Coordenadas) => void }) {
  const map = useMap()
  useMapEvents({
    click(e) {
      if (!ativa) return
      const p = e.latlng.wrap()
      const c = { latitude: limitarCasas(p.lat), longitude: limitarCasas(p.lng) }
      if (coordenadasValidas(c)) aoEscolher(c)
    },
  })
  useEffect(() => {
    const elemento = map.getContainer()
    elemento.classList.toggle('mapa--escolhendo-origem', ativa)
    return () => elemento.classList.remove('mapa--escolhendo-origem')
  }, [map, ativa])
  return null
}

/** Alternativa de TECLADO ao clique: "Usar o centro do mapa" escolhe o ponto no meio da vista atual. */
function OrigemNoCentro({ sinal, aoEscolher }: { sinal: number; aoEscolher: (c: Coordenadas) => void }) {
  const map = useMap()
  const ultimo = useRef(sinal)
  useEffect(() => {
    if (sinal === ultimo.current) return
    ultimo.current = sinal
    const p = map.getCenter().wrap()
    aoEscolher({ latitude: limitarCasas(p.lat), longitude: limitarCasas(p.lng) })
  }, [map, sinal, aoEscolher])
  return null
}

/**
 * Enquadra origem e destino QUANDO A GEOMETRIA MUDA (ligação criada, origem ou destino trocados), nunca a
 * cada render nem a cada atualização de 30 s: quem está explorando o mapa não é arrancado do lugar.
 * Zoom máximo como no enquadramento dos pontos (dois pontos muito próximos não encostam o mapa no chão).
 */
function AjusteDaLigacao({ ligacao }: { ligacao: Ligacao | null }) {
  const map = useMap()
  const assinatura = assinaturaDaLigacao(ligacao)
  const ultima = useRef('')
  const pontos = useRef(ligacao)
  useEffect(() => {
    pontos.current = ligacao
  })

  useEffect(() => {
    if (assinatura === ultima.current) return
    ultima.current = assinatura
    const l = pontos.current
    if (!l) return
    const limites = L.latLngBounds([l.origem.latitude, l.origem.longitude], [l.destino.latitude, l.destino.longitude])
    if (!temTamanho(map)) return
    if (limites.getSouthWest().equals(limites.getNorthEast())) map.setView(limites.getCenter(), ZOOM_UM_PONTO, { animate: false })
    else map.fitBounds(limites, { padding: PADDING_ENQUADRAMENTO, maxZoom: ZOOM_MAXIMO_ENQUADRAMENTO, animate: !usaMovimentoReduzido() })
  }, [map, assinatura])

  return null
}

/**
 * A linha indicativa: um halo claro por baixo (contraste sobre qualquer tile) e o tracejado roxo por cima.
 * `interactive={false}`: a linha nunca captura o ponteiro, então não bloqueia cliques em marcadores nem na
 * escolha da origem. As cores vivem em mapa.css (classes), não aqui.
 */
function LinhaIndicativa({ ligacao }: { ligacao: Ligacao }) {
  const posicoes: L.LatLngTuple[] = [
    [ligacao.origem.latitude, ligacao.origem.longitude],
    [ligacao.destino.latitude, ligacao.destino.longitude],
  ]
  return (
    // `key` = a geometria: ao mudar origem ou destino as camadas são REMONTADAS. Sem isso o Leaflet move a
    // linha, mas deixa o rótulo permanente no ponto médio da ligação anterior (visto no navegador).
    <Fragment key={assinaturaDaLigacao(ligacao)}>
      <Polyline positions={posicoes} interactive={false} className="ligacao-halo" weight={9} lineCap="round" />
      <Polyline positions={posicoes} interactive={false} className="ligacao-linha" weight={4} dashArray="10 9" lineCap="butt">
        {ligacao.distanciaM !== null && (
          <Tooltip permanent direction="top" className="ligacao-rotulo" interactive={false}>
            {formatarDistancia(ligacao.distanciaM)} em linha reta
          </Tooltip>
        )}
      </Polyline>
    </Fragment>
  )
}

/** Realce do DESTINO: um anel extra atrás do marcador (que continua com o estilo operacional). */
function RealceDoDestino({ destino }: { destino: Coordenadas }) {
  return <CircleMarker center={[destino.latitude, destino.longitude]} radius={34} interactive={false} className="ligacao-destino" />
}

const MarcadorDoPino = memo(function MarcadorDoPino({ pino, selecionado, aoSelecionar }: { pino: PinoMapa; selecionado: boolean; aoSelecionar: (id: number) => void }) {
  const icone = useMemo(
    () => iconeDoPino({ codigo: pino.codigo, estado: pino.estado, conectividade: pino.conectividade, origem: pino.origem, ocupacao: pino.ocupacao, situacaoOcupacao: pino.situacaoOcupacao, selecionado }),
    [pino.codigo, pino.estado, pino.conectividade, pino.origem, pino.ocupacao, pino.situacaoOcupacao, selecionado],
  )
  const eventos = useMemo(() => ({ click: () => aoSelecionar(pino.id) }), [aoSelecionar, pino.id])

  return (
    <Marker
      position={[pino.latitude, pino.longitude]}
      icon={icone}
      eventHandlers={eventos}
      zIndexOffset={selecionado ? 1000 : pino.estado === 'critico' ? 200 : pino.estado === 'atencao' ? 100 : 0}
      title={rotuloDoPino(pino)}
      keyboard
    />
  )
})

export function MapaLeaflet({
  pinos,
  selecionadaId,
  aoSelecionar,
  referencia,
  sinalEnquadrar,
  pedidoFoco,
  saude,
  origem,
  ligacao,
  escolhendoOrigem,
  aoEscolherOrigem,
  sinalOrigemNoCentro,
  className,
}: {
  pinos: readonly PinoMapa[]
  selecionadaId: number | null
  aoSelecionar: (id: number) => void
  referencia: ReferenciaInicial
  sinalEnquadrar: number
  pedidoFoco: PedidoFoco | null
  saude: SaudeTiles
  /** Ponto de partida escolhido (só estado do frontend). */
  origem: Coordenadas | null
  /** Linha origem → destino; `null` sem origem ou sem destino localizado. */
  ligacao: Ligacao | null
  escolhendoOrigem: boolean
  aoEscolherOrigem: (c: Coordenadas) => void
  /** Muda a cada pedido de "usar o centro do mapa" (alternativa de teclado ao clique). */
  sinalOrigemNoCentro: number
  className?: string
}) {
  const tileEventos = useMemo(() => ({ tileerror: saude.aoFalhar, tileload: saude.aoCarregar }), [saude.aoFalhar, saude.aoCarregar])

  return (
    <MapContainer
      center={[referencia.centro.latitude, referencia.centro.longitude]}
      zoom={referencia.zoom}
      minZoom={2}
      className={className ?? 'h-full w-full'}
      aria-label="Mapa das lixeiras"
    >
      {/* key: uma nova tentativa recria a camada e recarrega os tiles do zero. */}
      <TileLayer key={saude.tentativa} url={URL_TILES} attribution={ATRIBUICAO} maxZoom={19} eventHandlers={tileEventos} />
      <AjusteDeVista pinos={pinos} referencia={referencia} sinalEnquadrar={sinalEnquadrar} />
      <FocoNoPonto pedido={pedidoFoco} pinos={pinos} />
      <CapturaDeOrigem ativa={escolhendoOrigem} aoEscolher={aoEscolherOrigem} />
      <OrigemNoCentro sinal={sinalOrigemNoCentro} aoEscolher={aoEscolherOrigem} />
      <AjusteDaLigacao ligacao={ligacao} />
      {ligacao && <RealceDoDestino destino={ligacao.destino} />}
      {ligacao && <LinhaIndicativa ligacao={ligacao} />}
      {pinos.map((p) => (
        <MarcadorDoPino key={p.id} pino={p} selecionado={p.id === selecionadaId} aoSelecionar={aoSelecionar} />
      ))}
      {origem && <PontoDeOrigem origem={origem} />}
    </MapContainer>
  )
}
