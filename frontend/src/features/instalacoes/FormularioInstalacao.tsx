import { useState, type FormEvent } from 'react'
import { Info } from 'lucide-react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useDispositivos } from '@/features/dispositivos/consulta'
import { useLixeiras } from '@/features/lixeiras/consulta'
import { type CorpoNovaInstalacao, useCriarInstalacao } from './consulta'
import { daMesmaOrganizacao, motivoDispositivoIndisponivel, motivoLixeiraIndisponivel } from './elegibilidade'
import { validarInstalacao } from './validacao'

const CAMPOS = ['dispositivo_id', 'lixeira_id', 'peso_offset', 'peso_escala', 'observacao'] as const

/**
 * Instala um dispositivo numa lixeira, AGORA. Os dois caminhos levam aqui: a partir da lixeira
 * (`lixeiraId` fixo) ou a partir do dispositivo (`dispositivoId` fixo).
 */
export function FormularioInstalacao({
  aberto,
  aoFechar,
  lixeiraId,
  dispositivoId,
}: {
  aberto: boolean
  aoFechar: () => void
  lixeiraId?: number
  dispositivoId?: number
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-lg">{aberto && <Corpo lixeiraFixa={lixeiraId} dispositivoFixo={dispositivoId} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

function Corpo({ lixeiraFixa, dispositivoFixo, aoFechar }: { lixeiraFixa?: number; dispositivoFixo?: number; aoFechar: () => void }) {
  const lixeiras = useLixeiras()
  const dispositivos = useDispositivos()
  const criar = useCriarInstalacao()

  const [lixeiraId, setLixeiraId] = useState(lixeiraFixa ? String(lixeiraFixa) : '')
  const [dispositivoId, setDispositivoId] = useState(dispositivoFixo ? String(dispositivoFixo) : '')
  const [comPeso, setComPeso] = useState(false)
  const [pesoOffset, setPesoOffset] = useState('')
  const [pesoEscala, setPesoEscala] = useState('')
  const [observacao, setObservacao] = useState('')
  const [locais, setLocais] = useState<Record<string, string>>({})

  const lixeiraEscolhida = lixeiras.data?.find((l) => String(l.id) === lixeiraId) ?? null
  const dispositivoEscolhido = dispositivos.data?.find((d) => String(d.id) === dispositivoId) ?? null

  // Só entra o que é da MESMA organização da outra ponta (regra de aplicação, §7).
  const opcoesLixeira = daMesmaOrganizacao(lixeiras.data ?? [], dispositivoEscolhido?.organizacao.id ?? null)
  const opcoesDispositivo = daMesmaOrganizacao(dispositivos.data ?? [], lixeiraEscolhida?.organizacao.id ?? null)
  const carregando = lixeiras.isPending || dispositivos.isPending
  const erroDeCarga = (lixeiras.isError && !lixeiras.data) || (dispositivos.isError && !dispositivos.data)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (criar.isPending) return
    const problemas = validarInstalacao({ lixeiraId, dispositivoId, comPeso, pesoOffset, pesoEscala })
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return
    const corpo: CorpoNovaInstalacao = {
      dispositivo_id: Number(dispositivoId),
      lixeira_id: Number(lixeiraId),
      ...(comPeso ? { peso_offset: Number(pesoOffset), peso_escala: Number(pesoEscala.trim().replace(',', '.')) } : {}),
      ...(observacao.trim() ? { observacao: observacao.trim() } : {}),
    }
    criar.mutate(corpo, {
      onSuccess: () => {
        toast.success('Dispositivo instalado.', { description: 'A instalação começa agora. As leituras dele passam a valer para esta lixeira.' })
        aoFechar()
      },
    })
  }

  const erro = (campo: string) => locais[campo] ?? erroDoCampo(criar.erro, campo)

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>Instalar dispositivo</DialogTitle>
        <DialogDescription>
          Vincula um dispositivo a uma lixeira a partir de agora. Cada lixeira tem no máximo um dispositivo instalado, e cada dispositivo fica em uma lixeira só.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={criar.erro} extras={camposSemLugar(criar.erro, CAMPOS)} />
        {carregando ? (
          <div className="space-y-3" aria-busy="true" aria-label="Carregando opções">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : erroDeCarga ? (
          <p role="alert" className="text-sm text-destructive">
            Não foi possível carregar as lixeiras e os dispositivos. Feche e tente de novo.
          </p>
        ) : (
          <>
            <Campo rotulo="Lixeira" obrigatorio erro={erro('lixeira_id')}>
              {(p) => (
                <SelectNativo {...p} value={lixeiraId} onChange={(e) => setLixeiraId(e.target.value)} disabled={lixeiraFixa !== undefined}>
                  <option value="">Selecione…</option>
                  {opcoesLixeira.map((l) => {
                    const motivo = motivoLixeiraIndisponivel(l)
                    return (
                      <option key={l.id} value={l.id} disabled={motivo !== null}>
                        {l.codigo}
                        {motivo ? ` — ${motivo}` : ''}
                      </option>
                    )
                  })}
                </SelectNativo>
              )}
            </Campo>
            <Campo rotulo="Dispositivo" obrigatorio erro={erro('dispositivo_id')}>
              {(p) => (
                <SelectNativo {...p} value={dispositivoId} onChange={(e) => setDispositivoId(e.target.value)} disabled={dispositivoFixo !== undefined}>
                  <option value="">Selecione…</option>
                  {opcoesDispositivo.map((d) => {
                    const motivo = motivoDispositivoIndisponivel(d)
                    return (
                      <option key={d.id} value={d.id} disabled={motivo !== null}>
                        {d.codigo} ({d.tipo === 'real' ? 'real' : 'simulado'})
                        {motivo ? ` — ${motivo}` : ''}
                      </option>
                    )
                  })}
                </SelectNativo>
              )}
            </Campo>
            {lixeiraEscolhida && dispositivoEscolhido && lixeiraEscolhida.organizacao.id !== dispositivoEscolhido.organizacao.id && (
              <p role="alert" className="text-[13px] text-destructive">
                Lixeira e dispositivo precisam ser da mesma organização.
              </p>
            )}
            <p className="flex gap-2 rounded-lg bg-background p-3 text-[13px] leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0 text-marca-suave" aria-hidden />
              <span>Só aparecem lixeiras e dispositivos da mesma organização. Os indisponíveis ficam esmaecidos com o motivo.</span>
            </p>

            <fieldset className="space-y-3 rounded-lg border border-border p-3.5">
              <legend className="px-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Peso (opcional)</legend>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="checkbox" checked={comPeso} onChange={(e) => setComPeso(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
                <span>Este dispositivo tem módulo de peso calibrado</span>
              </label>
              {comPeso && (
                <div className="grid gap-3 sm:grid-cols-2 animate-entrada">
                  <Campo rotulo="Offset (zero da balança)" obrigatorio erro={erro('peso_offset')} dica="Número inteiro, como lido sem carga.">
                    {(p) => <Input {...p} inputMode="numeric" value={pesoOffset} onChange={(e) => setPesoOffset(e.target.value)} className="h-10 bg-campo tabular-nums" />}
                  </Campo>
                  <Campo rotulo="Escala" obrigatorio erro={erro('peso_escala')} dica="Positiva, até 4 casas. peso = (bruto − offset) ÷ escala.">
                    {(p) => <Input {...p} inputMode="decimal" value={pesoEscala} onChange={(e) => setPesoEscala(e.target.value)} className="h-10 bg-campo tabular-nums" />}
                  </Campo>
                </div>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                A calibração <strong className="font-medium text-foreground">não se edita</strong>. Para recalibrar, encerre esta instalação e crie outra: o peso já gravado continua
                coerente com a calibração em que foi medido.
              </p>
            </fieldset>

            <Campo rotulo="Observação" erro={erro('observacao')} dica="Opcional. Ex.: motivo da troca do dispositivo.">
              {(p) => <Input {...p} value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={2000} className="h-10 bg-campo" />}
            </Campo>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={criar.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={criar.isPending || carregando || erroDeCarga}>
          {criar.isPending ? 'Instalando…' : 'Instalar agora'}
        </Button>
      </DialogFooter>
    </form>
  )
}
