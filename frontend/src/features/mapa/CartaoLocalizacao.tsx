import { Link } from 'react-router'
import { Map as MapaIcone, MapPin } from 'lucide-react'
import type { LixeiraDetalhe } from '@/api/tipos'
import { Button } from '@/components/ui/button'
import { Secao } from '@/features/lixeiras/detalhe/componentes/Cartoes'
import { formatarCoordenadas, temLocalizacao } from './localizacao'

/**
 * Localização da lixeira no detalhe (Etapa 25). Mostra as coordenadas (ou "Sem coordenadas
 * cadastradas" para o par (0, 0), a sentinela), leva ao mapa e, para o admin, abre o seletor. Quem
 * decide se o botão aparece é a tela (podeAdministrar); o Laravel confirma a permissão ao salvar.
 */
export function CartaoLocalizacao({ lixeira, aoEditar }: { lixeira: Pick<LixeiraDetalhe, 'id' | 'latitude' | 'longitude'>; aoEditar?: () => void }) {
  const localizada = temLocalizacao(lixeira)

  return (
    <Secao titulo="Localização" icone={<MapPin className="size-4" />}>
      {localizada ? (
        <div>
          <p className="font-mono text-[13px] tabular-nums">{formatarCoordenadas(lixeira)}</p>
          <p className="mt-1 text-xs text-muted-foreground">Latitude, longitude.</p>
        </div>
      ) : (
        <div>
          <p className="text-sm text-muted-foreground">Sem coordenadas cadastradas</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">A lixeira continua monitorada normalmente; só não aparece como ponto no mapa.</p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {localizada && (
          <Button asChild size="sm" variant="outline">
            <Link to={`/mapa?lixeira=${lixeira.id}`}>
              <MapaIcone /> Ver no mapa
            </Link>
          </Button>
        )}
        {aoEditar && (
          <Button type="button" size="sm" variant="outline" onClick={aoEditar}>
            <MapPin /> {localizada ? 'Editar localização' : 'Definir localização'}
          </Button>
        )}
      </div>
    </Secao>
  )
}
