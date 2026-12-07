import type { ReactNode } from 'react'
import { Calculator, CircleHelp, Cpu, History, Ruler, Thermometer } from 'lucide-react'
import type { LixeiraDetalhe } from '@/api/tipos'
import { IndicadorConectividade, SeloOrigem } from '@/components/dominio/indicadores'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatarDataHora } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { exemploDeCalculo, formatarNumero, leituraDeOutroDispositivo, rotuloFirmware, rotuloPeso, sinalWifi } from '../apresentacao'
import { visaoOcupacao } from '../../ocupacao'

export function Secao({
  titulo,
  icone,
  children,
  className,
}: {
  titulo: string
  icone?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('rounded-xl border border-border bg-card p-5 shadow-cartao-leve', className)}>
      <h2 className="flex items-center gap-2 text-[17px] font-semibold text-forte">
        {icone && (
          <span className="text-marca-suave" aria-hidden>
            {icone}
          </span>
        )}
        {titulo}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Par rótulo/valor. `ausente` esmaece o valor: o dado não existe, e isso é informação. */
export function Dado({
  rotulo,
  valor,
  unidade,
  ausente = false,
  dica,
}: {
  rotulo: string
  valor: ReactNode
  unidade?: string
  ausente?: boolean
  dica?: string
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {rotulo}
        {dica && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="rounded text-muted-foreground hover:text-forte focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={`Sobre ${rotulo}`}>
                <CircleHelp className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">{dica}</TooltipContent>
          </Tooltip>
        )}
      </dt>
      <dd className={cn('mt-0.5 text-[15px] font-medium tabular-nums', ausente ? 'text-muted-foreground' : 'text-foreground')}>
        {valor}
        {unidade && !ausente && <span className="ml-1 text-xs font-normal text-muted-foreground">{unidade}</span>}
      </dd>
    </div>
  )
}

const numero = formatarNumero

/** RSSI para os cartões: −127 é "medido sem Wi-Fi" (convenção do firmware), nunca um sinal de −127 dBm. */
function valorRssi(rssi: number | null): { valor: string; ausente: boolean } {
  const s = sinalWifi(rssi)
  if (s.tipo === 'dbm') return { valor: numero(s.valor), ausente: false }
  return { valor: s.tipo === 'sem_wifi' ? 'Sem Wi-Fi na medição' : '—', ausente: true }
}

// ── Última leitura: bruto × derivado ────────────────────────────────────────

export function CartaoUltimaLeitura({ lixeira }: { lixeira: LixeiraDetalhe }) {
  const leitura = lixeira.ultima_leitura
  if (!leitura) {
    return (
      <Secao titulo="Última leitura" icone={<History className="size-4" />}>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Esta lixeira ainda não tem nenhuma leitura. A ocupação aparece aqui quando um dispositivo enviar a primeira medição.
        </p>
      </Secao>
    )
  }
  const { bruto, derivado } = leitura
  const outro = leituraDeOutroDispositivo(lixeira, leitura)
  const depoisDaColeta = ['esvaziada', 'aguardando'].includes(visaoOcupacao(lixeira).tipo)

  return (
    <Secao titulo="Última leitura" icone={<History className="size-4" />}>
      <p className="-mt-1 mb-4 text-[13px] leading-relaxed text-muted-foreground">
        O dispositivo envia só medições. O RenVia calcula a ocupação e o peso a partir delas.
      </p>
      {depoisDaColeta && (
        <p className="-mt-2 mb-4 text-[13px] leading-relaxed text-muted-foreground" data-testid="ultima-leitura-anterior-a-coleta">
          Esta é a última medição do sensor, feita <strong className="font-medium text-foreground">antes da coleta</strong>. Ela fica preservada no histórico e não é a ocupação operacional atual.
        </p>
      )}

      {/* Bruto: o que o sensor mediu */}
      <div className="rounded-lg border border-border bg-background p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-marca-suave uppercase">
          <Cpu className="size-3.5" aria-hidden /> Medido pelo sensor
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
          <Dado rotulo="Distância até o conteúdo" valor={numero(bruto.distancia_mm)} unidade="mm" />
          <Dado
            rotulo="Desvio da distância"
            valor={numero(bruto.distancia_desvio_mm)}
            unidade="mm"
            ausente={bruto.distancia_desvio_mm === null}
            dica="Dispersão entre as medições do ultrassônico que compuseram esta leitura."
          />
          <Dado
            rotulo="Medições descartadas"
            valor={numero(bruto.leituras_rejeitadas)}
            ausente={bruto.leituras_rejeitadas === null}
            dica="Quantas medições do sensor foram rejeitadas antes de chegar à distância informada."
          />
          <Dado rotulo="Peso bruto" valor={numero(bruto.peso_raw)} ausente={bruto.peso_raw === null} dica="Valor cru da célula de carga, sem conversão. Vazio quando o módulo de peso não enviou." />
          <Dado
            rotulo="Temperatura"
            valor={
              bruto.temperatura_c === null ? (
                '—'
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Thermometer className="size-3.5 text-muted-foreground" aria-hidden />
                  {numero(bruto.temperatura_c, 1)}
                </span>
              )
            }
            unidade="°C"
            ausente={bruto.temperatura_c === null}
          />
          <Dado rotulo="Sinal Wi-Fi (RSSI)" {...valorRssi(bruto.rssi)} unidade="dBm" />
        </dl>
      </div>

      {/* Derivado: o que o backend calculou */}
      <div className="mt-3 rounded-lg border border-marca-suave/25 bg-tinta/60 p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-marca-media uppercase">
          <Calculator className="size-3.5" aria-hidden /> Calculado pelo RenVia
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
          <Dado rotulo="Ocupação" valor={numero(derivado.ocupacao_pct)} unidade="%" />
          <Dado
            rotulo="Peso"
            valor={rotuloPeso(derivado.peso_kg, lixeira.instalacao_ativa)}
            ausente={derivado.peso_kg === null}
            dica="Só existe com calibração de peso na instalação. Sem ela, não há valor: nunca é 0 kg."
          />
        </dl>
      </div>

      <dl className="mt-4 space-y-1.5 text-[13px]">
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-muted-foreground">Medido em (relógio do dispositivo)</dt>
          <dd className="tabular-nums">{formatarDataHora(leitura.medido_em)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-muted-foreground">Recebido em (relógio do servidor)</dt>
          <dd className="tabular-nums">{formatarDataHora(leitura.recebido_em)}</dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <dt className="text-muted-foreground">Medido por</dt>
          <dd className="flex items-center gap-1.5">
            <span className="font-medium">{leitura.dispositivo.codigo}</span>
            <SeloOrigem origem={leitura.dispositivo.tipo} />
          </dd>
        </div>
      </dl>
      {outro && (
        <p className="mt-3 rounded-md bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {lixeira.instalacao_ativa
            ? `Esta leitura veio de ${leitura.dispositivo.codigo}, e não do dispositivo instalado hoje (${lixeira.instalacao_ativa.dispositivo.codigo}).`
            : `Esta lixeira não tem dispositivo instalado agora; a leitura é de uma instalação já encerrada (${leitura.dispositivo.codigo}).`}
        </p>
      )}
    </Secao>
  )
}

// ── Instalação ativa e anteriores ───────────────────────────────────────────

export function CartaoInstalacao({
  lixeira,
  acoes,
}: {
  lixeira: LixeiraDetalhe
  /** Só o admin recebe as ações (o servidor decide; operador só lê). */
  acoes?: { aoInstalar: () => void; aoEncerrar: () => void }
}) {
  const ativa = lixeira.instalacao_ativa
  const anteriores = lixeira.instalacoes_anteriores

  return (
    <Secao titulo="Instalação" icone={<Cpu className="size-4" />}>
      {ativa ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold text-forte">{ativa.dispositivo.codigo}</span>
            <SeloOrigem origem={ativa.dispositivo.tipo} />
            {!ativa.dispositivo.ativo && (
              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground uppercase">Desativado</span>
            )}
          </div>
          <div className="mt-2 text-sm">
            <IndicadorConectividade dispositivo={ativa.dispositivo} />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
            <Dado rotulo="Firmware" valor={rotuloFirmware(ativa.dispositivo.firmware)} ausente={ativa.dispositivo.firmware === 'nao-reportado'} />
            <Dado
              rotulo="RSSI"
              {...valorRssi(ativa.dispositivo.rssi)}
              unidade="dBm"
              dica="Sinal da medição válida mais recente conhecida do dispositivo, não o sinal neste instante."
            />
            <Dado rotulo="Instalado em" valor={formatarDataHora(ativa.iniciada_em)} />
            <Dado
              rotulo="Calibração de peso"
              valor={ativa.peso_calibrado ? 'Calibrado' : 'Sem calibração'}
              ausente={!ativa.peso_calibrado}
              dica="Recalibrar exige encerrar esta instalação e criar outra: o peso já gravado continua coerente com a calibração em que foi medido."
            />
          </dl>
        </>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Nenhum dispositivo instalado nesta lixeira. As leituras de instalações anteriores continuam no histórico.
        </p>
      )}

      {acoes && (
        <div className="mt-4">
          {ativa ? (
            <Button type="button" variant="outline" size="sm" onClick={acoes.aoEncerrar} className="bg-card">
              Encerrar instalação
            </Button>
          ) : (
            <Button type="button" variant="cta" size="sm" onClick={acoes.aoInstalar}>
              Instalar dispositivo
            </Button>
          )}
        </div>
      )}

      {anteriores.length > 0 && (
        <div className="mt-5 border-t border-border/70 pt-4">
          <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Instalações anteriores</h3>
          <ol className="mt-3 space-y-3">
            {anteriores.map((i) => (
              <li key={i.id} className="flex gap-3 text-[13px]">
                <span className="mt-1.5 size-2 shrink-0 rounded-full border-2 border-marca-suave/50" aria-hidden />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{i.dispositivo.codigo}</span>
                    <SeloOrigem origem={i.dispositivo.tipo} className="h-5 text-[10px]" />
                  </p>
                  <p className="mt-0.5 text-muted-foreground tabular-nums">
                    {formatarDataHora(i.iniciada_em)} → {formatarDataHora(i.encerrada_em)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Secao>
  )
}

// ── Geometria e limiares ────────────────────────────────────────────────────

export function CartaoGeometria({ lixeira }: { lixeira: LixeiraDetalhe }) {
  const { limiares } = lixeira
  const exemplo = exemploDeCalculo(lixeira, lixeira.ultima_leitura)

  return (
    <Secao titulo="Geometria e alertas" icone={<Ruler className="size-4" />}>
      <p className="-mt-1 mb-4 text-[13px] leading-relaxed text-muted-foreground">
        O sensor mede a <strong className="font-medium text-foreground">distância até o conteúdo</strong>. Com a altura útil e a
        zona morta da lixeira, o RenVia converte essa distância em ocupação.
      </p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Dado rotulo="Altura útil" valor={numero(lixeira.altura_util_mm)} unidade="mm" dica="Do sensor até o fundo da lixeira vazia." />
        <Dado rotulo="Zona morta" valor={numero(lixeira.zona_morta_mm)} unidade="mm" dica="Faixa perto do sensor onde ele não mede bem. Distância igual ou menor que ela é 100 % de ocupação." />
        <Dado rotulo="Volume útil" valor={numero(lixeira.volume_util_l, 1)} unidade="L" />
        <Dado rotulo="Envio esperado" valor={formatarIntervalo(lixeira.intervalo_envio_s)} dica="Intervalo configurado entre envios do dispositivo. A conectividade usa 3× esse valor." />
      </dl>

      <div className="mt-4 rounded-lg bg-background p-3.5 text-[13px] leading-relaxed">
        <p className="font-mono text-[12px] text-marca-media">ocupação = (altura útil − distância) ÷ (altura útil − zona morta)</p>
        {exemplo ? (
          <p className="mt-1.5 text-muted-foreground">
            Com a última leitura:{' '}
            <span className="font-mono text-[12px] text-foreground tabular-nums">
              ({exemplo.alturaUtilMm} − {exemplo.distanciaMm}) ÷ ({exemplo.alturaUtilMm} − {exemplo.zonaMortaMm}) ≈ {exemplo.resultado}%
            </span>
          </p>
        ) : (
          <p className="mt-1.5 text-muted-foreground">O valor é arredondado e limitado entre 0 e 100.</p>
        )}
      </div>

      <h3 className="mt-5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Limiares dos alertas</h3>
      <div className="mt-2 overflow-hidden rounded-lg border border-border text-sm">
        <table className="w-full tabular-nums">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-1.5 text-left font-medium">Alerta</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">Abre em</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">Fecha abaixo de</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            <tr>
              <th scope="row" className="px-3 py-2 text-left font-medium">Atenção</th>
              <td className="px-3 py-2 text-right">{limiares.atencao.abre}%</td>
              <td className="px-3 py-2 text-right">{limiares.atencao.fecha}%</td>
            </tr>
            <tr>
              <th scope="row" className="px-3 py-2 text-left font-medium">Crítico</th>
              <td className="px-3 py-2 text-right">{limiares.critico.abre}%</td>
              <td className="px-3 py-2 text-right">{limiares.critico.fecha}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        Histerese de {limiares.histerese_pct} pontos: depois de aberto, o alerta só fecha quando a ocupação cai abaixo do limiar de fechamento. Uma
        única leitura válida já abre ou fecha o alerta.
      </p>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border/70 pt-4">
        <Dado rotulo="Cadastrada em" valor={formatarDataHora(lixeira.criado_em)} />
      </dl>
    </Secao>
  )
}

function formatarIntervalo(s: number): string {
  if (s % 3600 === 0) return `${s / 3600} h`
  if (s % 60 === 0) return `${s / 60} min`
  return `${s} s`
}
