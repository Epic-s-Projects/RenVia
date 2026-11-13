import { useEffect, useMemo, useState, type FormEvent } from 'react'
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
import { ATRIBUICAO, URL_TILES } from './MapaLeaflet'
import { lerPar, mesmoPar, textoDe } from './coordenadas'
import { type Coordenadas, formatarCoordenadas, limitarCasas, referenciaInicial, temLocalizacao } from './localizacao'
import { AvisoMapaBase } from './saudeTiles'
import { useSaudeDosTiles } from './useSaudeDosTiles'

/**
 * Definir ou editar a LOCALIZAÇÃO de uma lixeira (só o admin; o Laravel confirma a permissão).
 *
 * Fluxo: o admin clica no mapa (ou arrasta o marcador, ou digita as coordenadas) → vê os valores →
 * confirma em "Salvar localização". Um clique NUNCA grava: só o botão. "Cancelar" (ou Esc, ou fechar)
 * descarta tudo. A gravação é o PATCH /api/v1/lixeiras/{id} do contrato, só com `latitude` e `longitude`
 * (nunca a geometria: o 409 `geometria_com_leituras` não se aplica a coordenadas).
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

export function SeletorLocalizacao({ alvo, aoFechar }: { alvo: AlvoLocalizacao | null; aoFechar: () => void }) {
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

function Corpo({ alvo, aoFechar }: { alvo: AlvoLocalizacao; aoFechar: () => void }) {
  const usuario = useUsuario()
  // O mapa mantém uma consulta de detalhe por lixeira: o diálogo fecha quando o servidor responde, sem esperar todas serem buscadas de novo.
  const salvar = useAtualizarLixeira(alvo.id, { aguardarAtualizacao: false })
  const saude = useSaudeDosTiles()
  const atual: Coordenadas = { latitude: alvo.latitude, longitude: alvo.longitude }
  const jaLocalizada = temLocalizacao(atual)
  const referencia = useMemo(() => referenciaInicial(usuario.organizacao?.nome), [usuario.organizacao?.nome])

  const [latitude, setLatitude] = useState(jaLocalizada ? textoDe(atual.latitude) : '')
  const [longitude, setLongitude] = useState(jaLocalizada ? textoDe(atual.longitude) : '')
  const { par, erros, vazio } = lerPar(latitude, longitude)

  function escolher(c: Coordenadas) {
    setLatitude(textoDe(c.latitude))
    setLongitude(textoDe(c.longitude))
    salvar.reset()
  }

  const eventosDoMarcador = useMemo(
    () => ({
      dragend(e: L.LeafletEvent) {
        const p = (e.target as L.Marker).getLatLng().wrap()
        escolher({ latitude: limitarCasas(p.lat), longitude: limitarCasas(p.lng) })
      },
    }),
    // escolher só usa setters estáveis e salvar.reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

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

  const erroLat = erros.latitude ?? erroDoCampo(salvar.erro, 'latitude')
  const erroLng = erros.longitude ?? erroDoCampo(salvar.erro, 'longitude')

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
        {saude.indisponivel && <AvisoMapaBase aoTentarNovamente={saude.tentarNovamente} />}

        <div className="grid gap-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="relative h-[300px] overflow-hidden rounded-xl border border-border md:h-[340px]">
            <MapContainer center={[centro.latitude, centro.longitude]} zoom={zoom} minZoom={2} className="h-full w-full" aria-label="Mapa para escolher a localização">
              <TileLayer
                key={saude.tentativa}
                url={URL_TILES}
                attribution={ATRIBUICAO}
                maxZoom={19}
                eventHandlers={{ tileerror: saude.aoFalhar, tileload: saude.aoCarregar }}
              />
              <InvalidaTamanho />
              <CliqueEscolhe aoEscolher={escolher} />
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
            <Campo rotulo="Latitude" obrigatorio erro={erroLat} dica="De −90 a 90, até 6 casas. Norte é positivo.">
              {(p) => <Input {...p} inputMode="decimal" autoComplete="off" value={latitude} onChange={(e) => setLatitude(e.target.value)} className="h-10 bg-campo tabular-nums" placeholder="−22,376053" />}
            </Campo>
            <Campo rotulo="Longitude" obrigatorio erro={erroLng} dica="De −180 a 180, até 6 casas. Oeste é negativo.">
              {(p) => <Input {...p} inputMode="decimal" autoComplete="off" value={longitude} onChange={(e) => setLongitude(e.target.value)} className="h-10 bg-campo tabular-nums" placeholder="−47,370109" />}
            </Campo>

            <div aria-live="polite" className="rounded-lg bg-background p-3 text-[13px] leading-relaxed">
              {erros.par ? (
                <p className="text-destructive">{erros.par}</p>
              ) : par ? (
                <>
                  <p className="flex items-center gap-1.5 font-medium text-forte">
                    <MapPin className="size-4 text-roxo-texto" aria-hidden /> Valores a salvar
                  </p>
                  <p className="mt-1 font-mono text-[12px] text-foreground tabular-nums">{formatarCoordenadas(par)}</p>
                  {semMudanca && <p className="mt-1 text-muted-foreground">É a localização que já está cadastrada.</p>}
                </>
              ) : (
                <p className="text-muted-foreground">{vazio ? (jaLocalizada ? '' : 'Esta lixeira ainda não tem localização cadastrada.') : 'Corrija as coordenadas para ver o ponto.'}</p>
              )}
            </div>
          </div>
        </div>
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
