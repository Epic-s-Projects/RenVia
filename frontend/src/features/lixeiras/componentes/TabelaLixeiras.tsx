import { Link } from 'react-router'
import { memo } from 'react'
import { RadioTower } from 'lucide-react'
import type { LixeiraResumo } from '@/api/tipos'
import { BarraOcupacao, IndicadorConectividade, SeloEstado, SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { cn } from '@/lib/utils'
import { emAlertaSemComunicacao } from '../apresentacao'
import { TEXTO_AGUARDANDO, valorOperacional, visaoOcupacao } from '../ocupacao'
import { RotuloOcupacao } from './OcupacaoOperacional'

/** Visão em lista (densa), para telas largas. No celular a página usa sempre os cartões. */
export function TabelaLixeiras({ lixeiras, mostrarOrganizacao }: { lixeiras: LixeiraResumo[]; mostrarOrganizacao: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-cartao">
      <table className="w-full min-w-[880px] text-sm">
        <thead>
          <tr className="border-b border-border bg-tinta-fraca text-left text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            <th scope="col" className="py-3 pr-3 pl-5 font-semibold">Lixeira</th>
            <th scope="col" className="w-[200px] px-3 font-semibold">Ocupação</th>
            <th scope="col" className="px-3 font-semibold">Estado</th>
            <th scope="col" className="px-3 font-semibold">Comunicação</th>
            <th scope="col" className="px-3 font-semibold">Origem</th>
            <th scope="col" className="py-3 pr-5 pl-3 font-semibold">Última leitura</th>
          </tr>
        </thead>
        <tbody>
          {lixeiras.map((l) => (
            <Linha key={l.id} lixeira={l} mostrarOrganizacao={mostrarOrganizacao} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

const Linha = memo(function Linha({ lixeira: l, mostrarOrganizacao }: { lixeira: LixeiraResumo; mostrarOrganizacao: boolean }) {
  const alerta = emAlertaSemComunicacao(l)
  const visao = visaoOcupacao(l)
  const operacional = valorOperacional(visao)
  return (
    <tr className={cn('border-b border-border/70 transition-colors last:border-0 hover:bg-tinta-fraca/80', !l.ativo && 'text-muted-foreground', alerta && 'bg-status-critico/[0.07]')}>
      <td className="py-3 pr-3 pl-5">
        <div className="flex items-center gap-2">
          <Link
            to={`/lixeiras/${l.id}`}
            className="font-heading text-[15px] font-semibold text-forte underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {l.codigo}
          </Link>
          {!l.ativo && <span className="rounded-full border border-border px-1.5 text-[10px] font-semibold uppercase">Desativada</span>}
        </div>
        <p className="max-w-[340px] truncate text-[13px] text-muted-foreground" title={l.descricao}>
          {l.descricao}
        </p>
        {mostrarOrganizacao && <p className="text-[11px] text-muted-foreground">{l.organizacao.nome}</p>}
      </td>
      <td className="px-3">
        {operacional !== null ? (
          <>
            <div className="flex items-center gap-3">
              <span className="w-11 text-right text-[15px] font-semibold text-forte tabular-nums">{operacional}%</span>
              <BarraOcupacao className="flex-1" valor={operacional} estado={l.estado} />
            </div>
            <RotuloOcupacao visao={visao} className="mt-0.5 pl-14" />
          </>
        ) : visao.tipo === 'aguardando' ? (
          <>
            <span className="text-[13px] font-medium text-marca-suave" data-testid="ocupacao-aguardando">
              {TEXTO_AGUARDANDO}
            </span>
            <RotuloOcupacao visao={visao} className="mt-0.5" />
          </>
        ) : (
          <span className="text-[13px] font-medium text-marca-suave">Sem leitura</span>
        )}
      </td>
      <td className="px-3">
        <SeloEstado estado={l.estado} />
      </td>
      <td className="px-3 text-[13px]">
        <div className="flex flex-col items-start gap-0.5">
          <IndicadorConectividade dispositivo={l.dispositivo} />
          {alerta && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-critico-fg">
              <RadioTower className="size-3" aria-hidden />
              nível pode ter subido
            </span>
          )}
        </div>
      </td>
      <td className="px-3">
        <SeloOrigem origem={l.origem} codigoDispositivo={l.dispositivo?.codigo} />
      </td>
      <td className="py-3 pr-5 pl-3 text-[13px] text-muted-foreground">
        {l.ultima_leitura ? (
          <TempoRelativo iso={l.ultima_leitura.medido_em} detalhe={`medida por ${l.ultima_leitura.dispositivo.codigo}`} />
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
})
