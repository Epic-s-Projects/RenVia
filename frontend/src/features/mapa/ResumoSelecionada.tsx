import { Link } from 'react-router'
import { Crosshair, ExternalLink, MapPinOff, MapPin, X } from 'lucide-react'
import type { LixeiraResumo } from '@/api/tipos'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { type Coordenadas, formatarCoordenadas, temLocalizacao } from './localizacao'
import type { SituacaoLocal } from './pontos'

/**
 * Resumo da lixeira selecionada no mapa, com SÓ dados que a API já entrega (listagem + coordenadas):
 * código, origem, estado, ocupação da última medição, conectividade, instante da medição e localização.
 * A organização não aparece: o mapa só mostra a do próprio usuário, e ela já está no cabeçalho.
 *
 * Sem leitura é "Sem leitura", nunca 0 %. A medição usa `medido_em` (o relógio do dispositivo) e a
 * comunicação usa `ultimo_contato_em`: são coisas diferentes e aparecem em linhas diferentes.
 */
export function ResumoSelecionada({
  lixeira,
  coordenadas,
  situacao,
  podeEditar,
  aoFechar,
  aoCentralizar,
  aoEditarLocalizacao,
  className,
}: {
  lixeira: LixeiraResumo
  coordenadas: Coordenadas | null
  situacao: SituacaoLocal
  podeEditar: boolean
  aoFechar: () => void
  aoCentralizar: () => void
  aoEditarLocalizacao: () => void
  className?: string
}) {
  const leitura = lixeira.ultima_leitura
  const localizada = situacao === 'localizada' && temLocalizacao(coordenadas)

  return (
    <section aria-label={`Resumo de ${lixeira.codigo}`} className={className}>
      <div className="rounded-xl border border-border bg-card p-4 shadow-lg ring-1 ring-black/5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-lg leading-tight font-semibold text-verde-900">
              {lixeira.codigo}
              <SeloOrigem origem={lixeira.origem} codigoDispositivo={lixeira.dispositivo?.codigo} />
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{lixeira.descricao}</p>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" onClick={aoFechar} aria-label="Fechar resumo" className="-mr-1 shrink-0">
            <X className="size-4" />
          </Button>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Estado</dt>
            <dd className="mt-1">
              <SeloEstado estado={lixeira.estado} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Conectividade</dt>
            <dd className="mt-1.5">
              <IndicadorConectividade dispositivo={lixeira.dispositivo} />
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">Ocupação (última medição)</dt>
            <dd className="mt-1.5 flex items-center gap-3">
              {leitura ? (
                <>
                  <span className="w-14 shrink-0 text-xl leading-none font-semibold text-verde-900 tabular-nums">
                    {leitura.ocupacao_pct}
                    <span className="ml-0.5 text-sm font-medium text-muted-foreground">%</span>
                  </span>
                  <BarraOcupacao valor={leitura.ocupacao_pct} estado={lixeira.estado} className="flex-1" />
                </>
              ) : (
                <span className="text-sm font-medium text-muted-foreground">Sem leitura</span>
              )}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">Última medição</dt>
            <dd className="mt-0.5 font-medium">
              {leitura ? <TempoRelativo iso={leitura.medido_em} detalhe={`por ${leitura.dispositivo.codigo}`} /> : <span className="font-normal text-muted-foreground">Nenhuma leitura</span>}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">Localização</dt>
            <dd className="mt-0.5 flex items-center gap-1.5">
              {localizada ? (
                <>
                  <MapPin className="size-3.5 shrink-0 text-verde-700" aria-hidden />
                  <span className="font-mono text-[12px] tabular-nums">{formatarCoordenadas(coordenadas)}</span>
                </>
              ) : (
                <>
                  <MapPinOff className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="text-muted-foreground">{situacao === 'desconhecida' ? 'Verificando localização…' : 'Localização não cadastrada'}</span>
                </>
              )}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild size="sm" variant="default">
            <Link to={`/lixeiras/${lixeira.id}`}>
              <ExternalLink /> Abrir detalhe
            </Link>
          </Button>
          {localizada && (
            <Button type="button" size="sm" variant="outline" onClick={aoCentralizar}>
              <Crosshair /> Centralizar
            </Button>
          )}
          {podeEditar && situacao !== 'desconhecida' && (
            <Button type="button" size="sm" variant="outline" onClick={aoEditarLocalizacao}>
              <MapPin /> {localizada ? 'Editar localização' : 'Definir localização'}
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
