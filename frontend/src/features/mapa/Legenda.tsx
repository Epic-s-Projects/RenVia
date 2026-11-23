import type { ReactNode } from 'react'
import type { EstadoLixeira, Origem } from '@/api/tipos'
import type { ConectividadeOuSem } from '@/features/lixeiras/apresentacao'
import { htmlDoPino } from './marcador'

/**
 * Legenda do mapa: as três dimensões do marcador, cada uma na sua linguagem (CLAUDE.md §16).
 * Os exemplos são os PRÓPRIOS marcadores (o mesmo HTML e o mesmo CSS), reduzidos: a legenda não pode
 * divergir do mapa. São decorativos para leitor de tela (aria-hidden); o texto ao lado diz tudo.
 */

function Amostra({ estado = 'normal', origem = 'real', conectividade = 'online', texto }: { estado?: EstadoLixeira; origem?: Origem; conectividade?: ConectividadeOuSem; texto?: string }) {
  // O HTML vem só de htmlDoPino com valores fixos (código "Exemplo", enums e sem ocupação): nenhum dado do servidor entra.
  const html = htmlDoPino({ codigo: 'Exemplo', estado, conectividade, origem, ocupacao: null, selecionado: false })
  return (
    <span aria-hidden className="inline-block size-8 shrink-0" title={texto}>
      <span className="block origin-top-left scale-[0.62]" dangerouslySetInnerHTML={{ __html: html }} />
    </span>
  )
}

function Grupo({ titulo, nota, children }: { titulo: string; nota: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{titulo}</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">{nota}</p>
      <ul className="mt-2 space-y-1.5">{children}</ul>
    </div>
  )
}

function Item({ amostra, children }: { amostra: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-[13px]">
      {amostra}
      <span>{children}</span>
    </li>
  )
}

export function Legenda({ className }: { className?: string }) {
  return (
    <section aria-label="Legenda do mapa" className={className}>
      <div className="grid gap-x-8 gap-y-5 rounded-xl border border-border bg-card p-4 sm:grid-cols-3">
        <Grupo titulo="Estado" nota="Forma e cor. O número é a ocupação operacional: a última medição, 0 depois de coleta simulada, ? aguardando confirmação.">
          <Item amostra={<Amostra estado="normal" />}>Normal (círculo verde)</Item>
          <Item amostra={<Amostra estado="atencao" />}>Atenção (quadrado âmbar)</Item>
          <Item amostra={<Amostra estado="critico" />}>Crítico (octógono vermelho)</Item>
        </Grupo>
        <Grupo titulo="Origem dos dados" nota="O anel em volta do marcador.">
          <Item amostra={<Amostra origem="real" />}>Real (anel sólido)</Item>
          <Item amostra={<Amostra origem="simulado" />}>Simulado (anel tracejado)</Item>
        </Grupo>
        <Grupo titulo="Conectividade" nota="O selo no canto do marcador. Independe do estado.">
          <Item amostra={<Amostra conectividade="online" />}>Online (ponto verde)</Item>
          <Item amostra={<Amostra conectividade="offline" />}>Offline (selo cortado)</Item>
          <Item amostra={<Amostra conectividade="nunca_comunicou" />}>Nunca comunicou (selo tracejado)</Item>
          <Item amostra={<Amostra conectividade="sem_dispositivo" />}>Sem dispositivo (selo cinza)</Item>
        </Grupo>
      </div>
    </section>
  )
}
