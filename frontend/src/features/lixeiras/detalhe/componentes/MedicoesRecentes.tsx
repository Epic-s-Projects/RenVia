import type { ReactNode } from 'react'
import { History, Ruler, Signal, Thermometer } from 'lucide-react'
import type { LixeiraDetalhe } from '@/api/tipos'
import { SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { cn } from '@/lib/utils'
import { formatarNumero, ressalvaDasMedicoes, sinalWifi, type RessalvaMedicoes } from '../apresentacao'

const TEXTO_RESSALVA: Record<Exclude<RessalvaMedicoes, null>, (codigoLeitura: string, codigoInstalado: string | undefined) => string> = {
  antes_da_coleta: () => 'Medições anteriores à coleta.',
  outro_dispositivo: (leitura, instalado) =>
    instalado ? `Medições de ${leitura}, não do dispositivo instalado hoje (${instalado}).` : `Medições de ${leitura}, de uma instalação já encerrada.`,
  sem_comunicacao: () => 'Última medição conhecida: o dispositivo não está online.',
}

/**
 * Medições da ÚLTIMA leitura (temperatura, Wi-Fi, distância), compactas, dentro do cartão "Situação atual".
 *
 * Nada é inventado: os três valores vêm de `ultima_leitura.bruto` (o que o sensor mediu, sem conversão) e o que a
 * API não trouxe aparece como "Não enviada" (nunca 0 °C, 0 dBm ou 0 mm). Duas dimensões ficam fora daqui de
 * propósito: o ESTADO (alertas) e a CONECTIVIDADE (contato do dispositivo) continuam nos seus próprios blocos.
 * O detalhamento (desvio, descartadas, peso, datas) continua em "Última leitura".
 *
 *  - Simulada: borda tracejada e selo SIMULADO (a forma, não só a cor): não se apresenta como medição do ESP32.
 *  - Ressalva (`ressalvaDasMedicoes`): medição anterior à coleta, de outro dispositivo ou sem comunicação: os
 *    valores esmaecem e um aviso curto explica, para uma medição antiga não parecer de agora.
 */
export function MedicoesRecentes({
  lixeira,
  depoisDaColeta,
  faixaDeComunicacaoVisivel = false,
  className,
}: {
  lixeira: LixeiraDetalhe
  depoisDaColeta: boolean
  /** A faixa "Sem comunicação…" do cartão já está na tela: o painel não repete a frase (os valores seguem esmaecidos). */
  faixaDeComunicacaoVisivel?: boolean
  className?: string
}) {
  const leitura = lixeira.ultima_leitura

  if (!leitura) {
    return (
      <div className={className} data-testid="medicoes-recentes" data-situacao="sem_leitura">
        <p className="text-xs text-muted-foreground">Última medição do sensor</p>
        <p className="mt-1 text-sm font-medium text-muted-foreground">Nenhuma leitura</p>
      </div>
    )
  }

  const { bruto, dispositivo } = leitura
  const simulada = dispositivo.tipo === 'simulado'
  // O selo da lixeira já está no cabeçalho da página; aqui só reaparece quando a leitura é simulada ou a origem diverge.
  const mostrarOrigem = simulada || dispositivo.tipo !== lixeira.origem
  const ressalva = ressalvaDasMedicoes(lixeira, leitura, depoisDaColeta)
  const apagado = ressalva !== null
  const wifi = sinalWifi(bruto.rssi)
  const instalado = lixeira.instalacao_ativa?.dispositivo.codigo

  return (
    <section
      aria-label="Última medição do sensor"
      data-testid="medicoes-recentes"
      data-origem={dispositivo.tipo}
      data-ressalva={ressalva ?? 'nenhuma'}
      className={cn('@container rounded-lg border bg-background p-3.5', simulada ? 'border-dashed border-marca-suave/70' : 'border-border', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h3 className="text-xs text-muted-foreground">
          Última medição{' '}
          <TempoRelativo iso={leitura.medido_em} detalhe={`por ${dispositivo.codigo}`} className="text-sm font-medium text-foreground" />
        </h3>
        {mostrarOrigem && <SeloOrigem origem={dispositivo.tipo} codigoDispositivo={dispositivo.codigo} />}
      </div>

      {simulada && <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">Dados simulados: não são medições do ESP32.</p>}
      {ressalva && !(ressalva === 'sem_comunicacao' && faixaDeComunicacaoVisivel) && (
        <p className="mt-1.5 flex items-start gap-1 text-[11px] leading-snug text-muted-foreground" data-testid="ressalva-medicoes">
          <History className="mt-px size-3 shrink-0" aria-hidden />
          {TEXTO_RESSALVA[ressalva](dispositivo.codigo, instalado)}
        </p>
      )}

      <dl className="mt-3 grid grid-cols-1 gap-2 @sm:grid-cols-3">
        <Medida
          icone={<Thermometer className="size-3.5" />}
          rotulo="Temperatura"
          valor={bruto.temperatura_c === null ? null : formatarNumero(bruto.temperatura_c, 1)}
          unidade="°C"
          semValor="Não enviada"
          apagado={apagado}
          testid="medida-temperatura"
        />
        <Medida
          icone={<Signal className="size-3.5" />}
          rotulo="Wi-Fi"
          valor={wifi.tipo === 'dbm' ? formatarNumero(wifi.valor) : null}
          unidade="dBm"
          semValor={wifi.tipo === 'sem_wifi' ? 'Sem Wi-Fi na medição' : 'Não enviado'}
          apagado={apagado}
          testid="medida-wifi"
        />
        <Medida
          icone={<Ruler className="size-3.5" />}
          rotulo="Distância"
          valor={formatarNumero(bruto.distancia_mm)}
          unidade="mm"
          semValor="Não enviada"
          apagado={apagado}
          testid="medida-distancia"
        />
      </dl>
    </section>
  )
}

function Medida({
  icone,
  rotulo,
  valor,
  unidade,
  semValor,
  apagado,
  testid,
}: {
  icone: ReactNode
  rotulo: string
  /** Texto já formatado; `null` = a API não trouxe (aparece "—" e o motivo em `semValor`). */
  valor: string | null
  unidade: string
  semValor: string
  apagado: boolean
  testid: string
}) {
  const ausente = valor === null
  return (
    <div
      className="flex min-w-0 items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2 @sm:block @sm:px-2.5"
      data-testid={testid}
      data-ausente={ausente}
    >
      <dt className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <span aria-hidden className="shrink-0">
          {icone}
        </span>
        <span className="@sm:truncate">{rotulo}</span>
      </dt>
      <dd className={cn('text-right leading-none tabular-nums @sm:mt-1.5 @sm:text-left', ausente || apagado ? 'text-muted-foreground' : 'text-forte')}>
        {ausente ? (
          <>
            <span className="text-xl font-semibold" aria-hidden>
              —
            </span>
            <span className="mt-1.5 block text-[11px] leading-tight font-normal">{semValor}</span>
          </>
        ) : (
          <>
            <span className="text-xl font-semibold">{valor}</span>
            <span className="ml-1 text-xs font-normal text-muted-foreground">{unidade}</span>
          </>
        )}
      </dd>
    </div>
  )
}
