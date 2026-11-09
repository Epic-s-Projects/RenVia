import { CircleCheckBig, Info, RadioTower, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatarDiaHora, formatarRelativo, useAgora } from '@/lib/tempo'
import type { Resumo } from '../apresentacao'

type Tom = 'ok' | 'neutro' | 'atencao' | 'critico'

const ESTILO: Record<Tom, { caixa: string; icone: string }> = {
  ok: { caixa: 'border-status-normal/50 bg-status-normal/[0.12]', icone: 'bg-status-normal text-status-normal-texto' },
  neutro: { caixa: 'border-verde-700/20 bg-verde-100/70', icone: 'bg-verde-700 text-white' },
  atencao: { caixa: 'border-status-atencao/60 bg-status-atencao/[0.14]', icone: 'bg-status-atencao text-status-atencao-texto' },
  critico: { caixa: 'border-status-critico/60 bg-status-critico/[0.12]', icone: 'bg-status-critico text-status-critico-texto' },
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/**
 * Leitura de dois segundos: o que exige atenção agora? Também cuida de que "nenhum alerta"
 * pareça bom quando é bom, e honesto quando os dispositivos estão calados: sem comunicação,
 * o estado é o da ÚLTIMA leitura conhecida, não o de agora.
 */
export function PainelSituacao({ resumo }: { resumo: Resumo }) {
  const agora = useAgora(30_000)
  const emAlerta = resumo.estado.critico + resumo.estado.atencao
  const online = resumo.conectividade.online
  const semComunicacao = resumo.comDispositivo - online

  let tom: Tom
  let Icone = CircleCheckBig
  let titulo: string
  let texto: string

  if (resumo.alertaSemComunicacao > 0) {
    tom = 'critico'
    Icone = RadioTower
    titulo = `${plural(resumo.alertaSemComunicacao, 'lixeira em alerta está', 'lixeiras em alerta estão')} sem comunicação`
    texto =
      'O último dado já indicava atenção ou nível crítico, e o dispositivo parou de comunicar: o nível atual pode ser maior. Verifique no local.'
  } else if (emAlerta > 0) {
    tom = resumo.estado.critico > 0 ? 'critico' : 'atencao'
    Icone = TriangleAlert
    titulo = `${plural(emAlerta, 'lixeira pede', 'lixeiras pedem')} atenção`
    texto = `${plural(resumo.estado.critico, 'crítica', 'críticas')} e ${resumo.estado.atencao} em atenção. Na ordem por prioridade, elas aparecem primeiro.`
  } else if (resumo.comDispositivo === 0) {
    tom = 'neutro'
    Icone = Info
    titulo = 'Nenhum alerta aberto'
    texto = 'Nenhuma lixeira tem dispositivo instalado, então não há medições recentes.'
  } else if (online === 0) {
    tom = 'neutro'
    Icone = Info
    titulo = 'Nenhum alerta aberto · nenhum dispositivo comunicando'
    texto = resumo.ultimoContato
      ? `O último contato de um dispositivo foi ${formatarRelativo(resumo.ultimoContato, agora)} (${formatarDiaHora(resumo.ultimoContato)}). O estado mostrado é o da última leitura conhecida de cada lixeira.`
      : 'Os dispositivos instalados ainda não comunicaram. O estado mostrado reflete apenas as leituras existentes.'
  } else if (semComunicacao > 0) {
    tom = 'ok'
    titulo = 'Nenhum alerta aberto'
    texto = `${online} de ${resumo.comDispositivo} dispositivos comunicando; ${plural(semComunicacao, 'está', 'estão')} sem comunicação recente.`
  } else {
    tom = 'ok'
    titulo = 'Tudo em ordem'
    texto = 'Nenhuma lixeira em atenção ou crítica, e todos os dispositivos estão comunicando.'
  }

  const estilo = ESTILO[tom]
  return (
    <div role="status" className={cn('flex items-start gap-3.5 rounded-xl border p-4 sm:items-center', estilo.caixa)}>
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', estilo.icone)} aria-hidden>
        <Icone className="size-5" strokeWidth={2.2} />
      </span>
      <div className="min-w-0">
        <p className="font-heading text-[17px] leading-snug font-semibold text-verde-900">{titulo}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-foreground/75">{texto}</p>
      </div>
    </div>
  )
}
