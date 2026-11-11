import { memo, useEffect, useMemo, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import './mapa.css'
import L from 'leaflet'
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet'
import { usaMovimentoReduzido } from '@/lib/animacao'
import {
  type Coordenadas,
  type ReferenciaInicial,
  ZOOM_MAXIMO_ENQUADRAMENTO,
  ZOOM_UM_PONTO,
  assinaturaDosPontos,
  enquadramentoDe,
  temLocalizacao,
} from './localizacao'
import { iconeDoPino, rotuloDoPino } from './marcador'
import type { PinoMapa } from './pontos'
import type { useSaudeDosTiles } from './useSaudeDosTiles'

/**
 * O mapa (Leaflet + OpenStreetMap). Só este arquivo e o SeletorLocalizacao importam o Leaflet, e ambos
 * são carregados sob demanda: o mapa não entra no pacote inicial.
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

const MarcadorDoPino = memo(function MarcadorDoPino({ pino, selecionado, aoSelecionar }: { pino: PinoMapa; selecionado: boolean; aoSelecionar: (id: number) => void }) {
  const icone = useMemo(
    () => iconeDoPino({ codigo: pino.codigo, estado: pino.estado, conectividade: pino.conectividade, origem: pino.origem, ocupacao: pino.ocupacao, selecionado }),
    [pino.codigo, pino.estado, pino.conectividade, pino.origem, pino.ocupacao, selecionado],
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
  className,
}: {
  pinos: readonly PinoMapa[]
  selecionadaId: number | null
  aoSelecionar: (id: number) => void
  referencia: ReferenciaInicial
  sinalEnquadrar: number
  pedidoFoco: PedidoFoco | null
  saude: SaudeTiles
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
      {pinos.map((p) => (
        <MarcadorDoPino key={p.id} pino={p} selecionado={p.id === selecionadaId} aoSelecionar={aoSelecionar} />
      ))}
    </MapContainer>
  )
}
