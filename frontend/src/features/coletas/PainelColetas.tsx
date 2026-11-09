import { useId, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ChevronLeft, ChevronRight, ClipboardCheck, Info, PackageCheck, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { ErroApi } from '@/api/cliente'
import type { ListaAlertas, LixeiraDetalhe } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { CHAVE_ALERTAS } from '@/features/alertas/consulta'
import { Secao } from '@/features/lixeiras/detalhe/componentes/Cartoes'
import { formatarDataHora } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { type ResultadoColeta, useColetas, useRegistrarColeta } from './consulta'
import { dataLocalParaIso, mensagemDeFalha, rotuloOrigemColeta } from './apresentacao'

/**
 * Coletas manuais: formulário e histórico. O servidor (ColetaService) resolve os alertas abertos até
 * `ocorrida_em` com motivo "coleta". A tela diz isso ANTES, e depois só afirma o que o servidor
 * confirmou, comparando os alertas abertos antes e depois da atualização.
 */
export function PainelColetas({ lixeira, alertasAbertos }: { lixeira: LixeiraDetalhe; alertasAbertos: number }) {
  const [pagina, setPagina] = useState(1)
  const coletas = useColetas(lixeira.id, pagina)

  return (
    <Secao titulo="Coletas" icone={<Truck className="size-4" />}>
      <FormularioColeta lixeira={lixeira} alertasAbertos={alertasAbertos} aoRegistrar={() => setPagina(1)} />

      <div className="mt-6 border-t border-border/70 pt-5">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Histórico</h3>
        {coletas.isPending ? (
          <div className="mt-3 space-y-2" aria-busy="true" aria-label="Carregando coletas">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : coletas.isError && !coletas.data ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Não foi possível carregar o histórico de coletas.{' '}
            <button type="button" onClick={() => void coletas.refetch()} className="font-medium text-verde-800 underline underline-offset-4">
              Tentar novamente
            </button>
          </p>
        ) : coletas.data && coletas.data.coletas.length === 0 ? (
          <div className="mt-3">
            <Moldura
              compacta
              icone={<PackageCheck className="size-6" />}
              titulo="Nenhuma coleta registrada"
              texto="Quando alguém esvaziar esta lixeira, registre a coleta acima: ela fica aqui com a ocupação de antes do esvaziamento."
            />
          </div>
        ) : (
          coletas.data && (
            <>
              <div className={cn('mt-3 overflow-x-auto rounded-lg border border-border transition-opacity', coletas.isPlaceholderData && 'opacity-60')}>
                <table className="w-full min-w-[480px] text-[13px] tabular-nums">
                  <thead className="bg-muted/60 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Ocorrida em</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Ocupação antes</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Peso antes</th>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Registrada por</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {coletas.data.coletas.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2">
                          {formatarDataHora(c.ocorrida_em)}
                          {Math.abs(Date.parse(c.registrada_em) - Date.parse(c.ocorrida_em)) > 60_000 && (
                            <span className="block text-[11px] text-muted-foreground">registrada em {formatarDataHora(c.registrada_em)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-verde-900">{c.ocupacao_antes}%</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">
                          {c.peso_antes_kg === null ? '—' : `${c.peso_antes_kg.toLocaleString('pt-BR')} kg`}
                        </td>
                        <td className="px-3 py-2">
                          {c.usuario?.name ?? '—'} <span className="text-muted-foreground">· {rotuloOrigemColeta(c.origem)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {coletas.data.paginacao.ultima_pagina > 1 && (
                <div className="mt-3 flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span className="tabular-nums">
                    {coletas.data.paginacao.total} {coletas.data.paginacao.total === 1 ? 'coleta' : 'coletas'}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="icon-sm" className="bg-card" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} aria-label="Página anterior">
                      <ChevronLeft className="size-4" />
                    </Button>
                    <span className="tabular-nums">
                      {pagina} / {coletas.data.paginacao.ultima_pagina}
                    </span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="bg-card"
                      disabled={pagina >= coletas.data.paginacao.ultima_pagina}
                      onClick={() => setPagina(pagina + 1)}
                      aria-label="Próxima página"
                    >
                      <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )
        )}
      </div>
    </Secao>
  )
}

function FormularioColeta({ lixeira, alertasAbertos, aoRegistrar }: { lixeira: LixeiraDetalhe; alertasAbertos: number; aoRegistrar: () => void }) {
  const idHorario = useId()
  const cliente = useQueryClient()
  const registrar = useRegistrarColeta(lixeira.id)
  const [horario, setHorario] = useState('')
  const enviando = useRef(false) // trava síncrona: o isPending só vira true no render seguinte
  const [resultado, setResultado] = useState<ResultadoColeta | null>(null)

  const erro = registrar.error
  const semLeitura = erro instanceof ErroApi && erro.status === 422 && erro.codigo === 'sem_leitura'
  const erroHorario = erro instanceof ErroApi && erro.status === 422 && erro.codigo === 'validacao_falhou' ? erro.errosDoCampo('ocorrida_em')[0] : undefined
  const falhaGeral = erro && !semLeitura && !erroHorario ? mensagemDeFalha(erro) : null

  function abertosAgora(): number | null {
    const dados = cliente.getQueryData<ListaAlertas>([...CHAVE_ALERTAS, 'abertos', lixeira.id])
    return dados ? dados.paginacao.total : null
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (enviando.current || registrar.isPending) return
    const antes = alertasAbertos
    const ocorridaEm = horario ? dataLocalParaIso(horario) : undefined
    if (horario && !ocorridaEm) return
    enviando.current = true
    setResultado(null)
    registrar.mutate(ocorridaEm ?? undefined, {
      onSuccess: (r) => {
        setResultado(r)
        setHorario('')
        aoRegistrar()
        if (!r.nova) {
          toast.info('Esta coleta já estava registrada.', {
            description: `Já existe uma coleta desta lixeira em ${formatarDataHora(r.coleta.ocorrida_em)} (janela de 60 s). Nada foi gravado de novo.`,
          })
          return
        }
        // Depois da atualização dos alertas (o onSuccess do hook aguarda a invalidação), conta o que o servidor fechou.
        const depois = abertosAgora()
        const resolvidos = depois === null ? null : Math.max(0, antes - depois)
        toast.success('Coleta registrada.', {
          description:
            resolvidos === null || antes === 0
              ? `Ocupação antes da coleta: ${r.coleta.ocupacao_antes}%.`
              : resolvidos > 0
                ? `Ocupação antes: ${r.coleta.ocupacao_antes}%. O servidor resolveu ${resolvidos} ${resolvidos === 1 ? 'alerta aberto' : 'alertas abertos'}.`
                : `Ocupação antes: ${r.coleta.ocupacao_antes}%. Os alertas abertos continuam abertos (abriram depois do horário informado).`,
        })
      },
      onSettled: () => {
        enviando.current = false
      },
    })
  }

  return (
    <form onSubmit={enviar} noValidate>
      <div className="rounded-lg bg-background p-4">
        <p className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-verde-700" aria-hidden />
          <span>
            Registre quando alguém esvaziar <strong className="font-medium text-foreground">{lixeira.codigo}</strong>. O RenVia guarda a ocupação da última leitura
            anterior ao esvaziamento.{' '}
            {alertasAbertos > 0 ? (
              <strong className="font-medium text-foreground">
                {alertasAbertos === 1 ? 'O alerta aberto desta lixeira será resolvido' : `Os ${alertasAbertos} alertas abertos desta lixeira serão resolvidos`}
              </strong>
            ) : (
              'Não há alertas abertos agora.'
            )}
            {alertasAbertos > 0 && ' (os abertos até o horário informado), com motivo "coleta".'}
          </span>
        </p>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-56 space-y-1.5">
            <Label htmlFor={idHorario}>
              Quando ocorreu <span className="font-normal text-muted-foreground">(opcional; vazio = agora)</span>
            </Label>
            <Input
              id={idHorario}
              type="datetime-local"
              value={horario}
              onChange={(e) => setHorario(e.target.value)}
              aria-invalid={erroHorario ? true : undefined}
              aria-describedby={erroHorario ? `${idHorario}-erro` : undefined}
              className="h-10 bg-white"
            />
          </div>
          <Button type="submit" variant="cta" disabled={registrar.isPending} className="h-10 px-4">
            <ClipboardCheck className="size-4" />
            {registrar.isPending ? 'Registrando…' : 'Registrar coleta'}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Aceito de 30 dias atrás até 5 minutos à frente. Dois registros com menos de 60 s de diferença contam como um só.</p>

        {erroHorario && (
          <p id={`${idHorario}-erro`} role="alert" className="mt-2 text-[13px] text-destructive">
            {erroHorario}
          </p>
        )}
      </div>

      <div aria-live="polite">
        {semLeitura && (
          <div role="alert" className="mt-3 flex gap-2.5 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-sm leading-relaxed text-status-atencao-texto animate-entrada">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <strong>Ainda não existe uma medição anterior a esse horário.</strong> O RenVia precisa de uma leitura para registrar quanto a lixeira estava ocupada
              antes da coleta, e não inventa esse valor. Escolha um horário depois da primeira leitura ou aguarde o dispositivo enviar uma.
            </span>
          </div>
        )}
        {falhaGeral && (
          <div role="alert" className="mt-3 flex gap-2.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] p-3 text-sm text-destructive animate-entrada">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{falhaGeral}</span>
          </div>
        )}
        {resultado && (
          <div className="mt-3 flex gap-2.5 rounded-lg border border-verde-700/25 bg-verde-100/70 p-3 text-sm leading-relaxed text-verde-900 animate-entrada">
            <PackageCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {resultado.nova ? 'Coleta registrada' : 'Coleta já existente'} em <strong className="tabular-nums">{formatarDataHora(resultado.coleta.ocorrida_em)}</strong>
              {' · '}ocupação antes: <strong className="tabular-nums">{resultado.coleta.ocupacao_antes}%</strong>
              {!resultado.nova && '. Esta já estava registrada (janela de 60 s): nada foi gravado de novo.'}
            </span>
          </div>
        )}
      </div>
    </form>
  )
}
