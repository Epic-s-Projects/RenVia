import { useId, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ChevronLeft, ChevronRight, ClipboardCheck, Info, PackageCheck, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { ErroApi } from '@/api/cliente'
import type { Alerta, ListaAlertas, LixeiraDetalhe } from '@/api/tipos'
import { Moldura } from '@/components/dominio/Moldura'
import { SeloEstado } from '@/components/dominio/indicadores'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { CHAVE_ALERTAS } from '@/features/alertas/consulta'
import { Secao } from '@/features/lixeiras/detalhe/componentes/Cartoes'
import { formatarDataHora, instanteAtual } from '@/lib/tempo'
import { cn } from '@/lib/utils'
import { type ResultadoColeta, useColetas, useRegistrarColeta } from './consulta'
import { alertasResolvidosPelaColeta, dataLocalParaIso, mensagemDeFalha, rotuloOrigemColeta } from './apresentacao'

/**
 * Coletas manuais: formulário e histórico. O servidor (ColetaService) resolve os alertas abertos até
 * `ocorrida_em` com motivo "coleta". A tela diz isso ANTES, e depois só afirma o que o servidor
 * confirmou, comparando os alertas abertos antes e depois da atualização.
 */
export function PainelColetas({ lixeira, alertasAbertos, carregandoAlertas = false }: { lixeira: LixeiraDetalhe; alertasAbertos: Alerta[]; carregandoAlertas?: boolean }) {
  const [pagina, setPagina] = useState(1)
  const coletas = useColetas(lixeira.id, pagina)

  return (
    <Secao titulo="Coletas" icone={<Truck className="size-4" />}>
      <FormularioColeta lixeira={lixeira} alertasAbertos={alertasAbertos} carregandoAlertas={carregandoAlertas} aoRegistrar={() => setPagina(1)} />

      <div className="mt-6 border-t border-border/70 pt-5">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Histórico de coletas</h3>
        {coletas.isPending ? (
          <div className="mt-3 space-y-2" aria-busy="true" aria-label="Carregando coletas">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : coletas.isError && !coletas.data ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Não foi possível carregar o histórico de coletas.{' '}
            <button type="button" onClick={() => void coletas.refetch()} className="font-medium text-marca-media underline underline-offset-4">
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
                <table className="w-full min-w-[560px] text-[13px] tabular-nums">
                  <thead className="bg-muted/60 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Data e hora</th>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Operador</th>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Origem</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium" title="Ocupação operacional imediatamente antes da coleta">Ocupação antes</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Peso antes</th>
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
                        <td className="px-3 py-2">{c.usuario?.name ?? '—'}</td>
                        <td className="px-3 py-2">{rotuloOrigemColeta(c.origem)}</td>
                        <td className="px-3 py-2 text-right font-semibold text-forte">{c.ocupacao_antes}%</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">
                          {c.peso_antes_kg === null ? '—' : `${c.peso_antes_kg.toLocaleString('pt-BR')} kg`}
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

function FormularioColeta({ lixeira, alertasAbertos, carregandoAlertas, aoRegistrar }: { lixeira: LixeiraDetalhe; alertasAbertos: Alerta[]; carregandoAlertas: boolean; aoRegistrar: () => void }) {
  const idHorario = useId()
  const cliente = useQueryClient()
  const registrar = useRegistrarColeta(lixeira.id)
  const [horario, setHorario] = useState('')
  const enviando = useRef(false) // trava síncrona: o isPending só vira true no render seguinte
  const [resultado, setResultado] = useState<ResultadoColeta | null>(null)
  // Confirmação específica quando a coleta vai encerrar alertas abertos (mudança de estado, não rotina).
  const [confirmando, setConfirmando] = useState<{ ocorridaEm?: string; resolvidos: Alerta[]; continuam: Alerta[] } | null>(null)

  const erro = registrar.error
  const semLeitura = erro instanceof ErroApi && erro.status === 422 && erro.codigo === 'sem_leitura'
  // Etapa 35: lixeira REAL, segunda coleta sem nenhuma medição depois da primeira (a ocupação "antes" seria desconhecida).
  const semMedicaoNova = erro instanceof ErroApi && erro.status === 422 && erro.codigo === 'sem_medicao_apos_coleta'
  const erroHorario = erro instanceof ErroApi && erro.status === 422 && erro.codigo === 'validacao_falhou' ? erro.errosDoCampo('ocorrida_em')[0] : undefined
  const falhaGeral = erro && !semLeitura && !semMedicaoNova && !erroHorario ? mensagemDeFalha(erro) : null

  function abertosAgora(): number | null {
    const dados = cliente.getQueryData<ListaAlertas>([...CHAVE_ALERTAS, 'abertos', lixeira.id])
    return dados ? dados.paginacao.total : null
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (enviando.current || registrar.isPending || carregandoAlertas) return
    const ocorridaEm = horario ? dataLocalParaIso(horario) : undefined
    if (horario && !ocorridaEm) return
    const instante = ocorridaEm ? Date.parse(ocorridaEm) : instanteAtual()
    const { resolvidos, continuamAbertos } = alertasResolvidosPelaColeta(alertasAbertos, instante)
    // Sem alerta a encerrar: fluxo direto, sem confirmação extra. Com alerta: confirma, nomeando quantos e quais.
    if (resolvidos.length > 0) {
      setConfirmando({ ocorridaEm: ocorridaEm ?? undefined, resolvidos, continuam: continuamAbertos })
      return
    }
    executar(ocorridaEm ?? undefined)
  }

  function executar(ocorridaEm: string | undefined) {
    if (enviando.current) return
    const antes = alertasAbertos.length
    enviando.current = true
    setResultado(null)
    registrar.mutate(ocorridaEm, {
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
          <Info className="mt-0.5 size-4 shrink-0 text-marca-suave" aria-hidden />
          <span>
            Registre quando alguém esvaziar <strong className="font-medium text-foreground">{lixeira.codigo}</strong>. O RenVia guarda a ocupação da última leitura
            anterior ao esvaziamento.{' '}
            {alertasAbertos.length > 0 ? (
              <strong className="font-medium text-foreground">
                {alertasAbertos.length === 1 ? 'O alerta aberto desta lixeira será resolvido' : `Os ${alertasAbertos.length} alertas abertos desta lixeira serão resolvidos`}
              </strong>
            ) : (
              'Não há alertas abertos agora.'
            )}
            {alertasAbertos.length > 0 && ' (os abertos até o horário informado), com motivo "coleta". Você confirma antes de enviar.'}
          </span>
        </p>
        {lixeira.origem === 'simulado' && (
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground" data-testid="efeito-da-coleta">
            Lixeira <strong className="font-medium text-foreground">simulada</strong>: a coleta leva a ocupação operacional a <strong className="font-medium text-foreground">0 %</strong>. É um valor derivado da coleta, não uma
            leitura do sensor: nenhuma leitura é criada, e uma nova leitura volta a determinar a ocupação.
          </p>
        )}
        {lixeira.origem === 'real' && (
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground" data-testid="efeito-da-coleta">
            Lixeira <strong className="font-medium text-foreground">real</strong>: a coleta não cria leitura nem zera a ocupação. Ela fica <strong className="font-medium text-foreground">aguardando confirmação</strong> até o
            dispositivo medir de novo.
          </p>
        )}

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
              className="h-10 bg-campo"
            />
          </div>
          <Button type="submit" variant="cta" disabled={registrar.isPending || carregandoAlertas} className="h-10 px-4">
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
          <div role="alert" className="mt-3 flex gap-2.5 rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 p-3 text-sm leading-relaxed text-atencao-fg animate-entrada">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <strong>Ainda não existe uma medição anterior a esse horário.</strong> O RenVia precisa de uma leitura para registrar quanto a lixeira estava ocupada
              antes da coleta, e não inventa esse valor. Escolha um horário depois da primeira leitura ou aguarde o dispositivo enviar uma.
            </span>
          </div>
        )}
        {semMedicaoNova && (
          <div role="alert" className="mt-3 flex gap-2.5 rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 p-3 text-sm leading-relaxed text-atencao-fg animate-entrada">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <strong>Falta uma nova medição para registrar outra coleta.</strong> Esta lixeira real já tem uma coleta depois da última medição. Para registrar outra, é necessária uma nova medição do
              dispositivo após a coleta anterior.
            </span>
          </div>
        )}
        {falhaGeral && (
          <div role="alert" className="mt-3 flex gap-2.5 rounded-lg border border-l-4 border-destructive/60 bg-destructive/10 p-3 text-sm text-destructive animate-entrada">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{falhaGeral}</span>
          </div>
        )}
        {resultado && (
          <div className="mt-3 flex gap-2.5 rounded-lg border border-marca-suave/25 bg-tinta/70 p-3 text-sm leading-relaxed text-forte animate-entrada">
            <PackageCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {resultado.nova ? 'Coleta registrada' : 'Coleta já existente'} em <strong className="tabular-nums">{formatarDataHora(resultado.coleta.ocorrida_em)}</strong>
              {' · '}ocupação antes: <strong className="tabular-nums">{resultado.coleta.ocupacao_antes}%</strong>
              {!resultado.nova && '. Esta já estava registrada (janela de 60 s): nada foi gravado de novo.'}
            </span>
          </div>
        )}
      </div>

      <ConfirmarDialogo
        aberto={confirmando !== null}
        aoFechar={() => setConfirmando(null)}
        titulo={`Registrar coleta e encerrar ${confirmando?.resolvidos.length ?? 0} ${(confirmando?.resolvidos.length ?? 0) === 1 ? 'alerta' : 'alertas'} de ${lixeira.codigo}?`}
        descricao="Registrar a coleta muda o estado da lixeira: o servidor resolve os alertas abaixo, com motivo “coleta”. Isto não se desfaz pela tela."
        rotuloConfirmar={`Registrar coleta e encerrar ${confirmando?.resolvidos.length ?? 0}`}
        aoConfirmar={() => {
          const c = confirmando
          setConfirmando(null)
          if (c) executar(c.ocorridaEm)
        }}
      >
        <ul className="divide-y divide-border/70 overflow-hidden rounded-lg border border-border" aria-label="Alertas que serão encerrados">
          {confirmando?.resolvidos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]">
              <SeloEstado estado={a.severidade} />
              <span className="text-muted-foreground">
                aberto em <span className="tabular-nums">{formatarDataHora(a.aberto_em)}</span> · disparou com <span className="tabular-nums">{Math.round(a.valor_disparo)}%</span>
              </span>
            </li>
          ))}
        </ul>
        {confirmando && confirmando.continuam.length > 0 && (
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            {confirmando.continuam.length === 1 ? '1 alerta aberto depois do horário informado continua aberto.' : `${confirmando.continuam.length} alertas abertos depois do horário informado continuam abertos.`}
          </p>
        )}
      </ConfirmarDialogo>
    </form>
  )
}
