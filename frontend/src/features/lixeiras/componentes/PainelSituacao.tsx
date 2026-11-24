import { CircleCheckBig, Info, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatarDiaHora, formatarRelativo, useAgora } from '@/lib/tempo'
import type { Resumo } from '../apresentacao'

type Tom = 'ok' | 'neutro' | 'atencao' | 'critico'

const ESTILO: Record<Tom, { caixa: string; icone: string }> = {
  // Faixa lateral de 4 px na cor do estado: o painel que resume "o que exige atenção agora" se destaca da página.
  ok: { caixa: 'border-l-4 border-status-normal/50 border-l-status-normal bg-status-normal/[0.12]', icone: 'bg-status-normal text-status-normal-texto' },
  neutro: { caixa: 'border-l-4 border-marca-suave/30 border-l-marca-media bg-tinta', icone: 'bg-verde-700 text-white' },
  atencao: { caixa: 'border-l-4 border-status-atencao/60 border-l-status-atencao bg-status-atencao/[0.14]', icone: 'bg-status-atencao text-status-atencao-texto' },
  critico: { caixa: 'border-l-4 border-status-critico/60 border-l-status-critico bg-status-critico/[0.12]', icone: 'bg-status-critico text-status-critico-texto' },
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/**
 * Leitura de dois segundos: o que exige atenção agora? Também cuida de que "nenhum alerta"
 * pareça bom quando é bom, e honesto quando os dispositivos estão calados: sem comunicação,
 * o estado é o da ÚLTIMA leitura conhecida, não o de agora. (Etapa 37: o banner "N lixeiras em alerta estão
 * sem comunicação" saiu; Online/Offline e a idade da leitura continuam em cada lixeira.)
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

  if (emAlerta > 0) {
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
        <p className="font-heading text-[17px] leading-snug font-semibold text-forte">{titulo}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-foreground/75">{texto}</p>
      </div>
    </div>
  )
}
