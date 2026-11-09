import { useState, type FormEvent, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { LixeiraDetalhe } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUsuario } from '@/features/auth/sessao'
import { useOrganizacoes } from '@/features/organizacoes/consulta'
import { useAtualizarLixeira, useCriarLixeira } from './consulta'
import { VALORES_PADRAO, type ValoresLixeira, corpoDaEdicao, corpoDaLixeira, validarLixeira, valoresDe } from './validacao'

const CAMPOS = [
  'codigo', 'descricao', 'latitude', 'longitude', 'altura_util_mm', 'zona_morta_mm', 'volume_util_l',
  'limiar_atencao', 'limiar_critico', 'histerese_pct', 'intervalo_envio_s', 'organizacao_id',
] as const

/**
 * Texto da geometria travada. É a mesma explicação do 409 `geometria_com_leituras`, mostrada ANTES
 * (campos desabilitados), não depois do erro.
 */
export function TextoGeometriaTravada() {
  return (
    <div className="flex gap-2.5 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-[13px] leading-relaxed text-status-atencao-texto">
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="space-y-1.5">
        <p>
          <strong>Altura útil e zona morta estão travadas:</strong> esta lixeira já tem leituras, e a ocupação gravada em cada uma foi calculada com esta geometria. Mudar agora deixaria o
          histórico (gráficos e alertas) inconsistente.
        </p>
        <p>
          Para calibrar de novo, as leituras de teste precisam ser removidas do banco de dados por quem administra o servidor: o RenVia não tem tela nem rota para apagar leituras, de propósito.
          Limiares, histerese e intervalo de envio podem ser alterados e valem daqui para frente.
        </p>
      </div>
    </div>
  )
}

export function FormularioLixeira({ aberto, aoFechar, lixeira }: { aberto: boolean; aoFechar: () => void; lixeira?: LixeiraDetalhe }) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-2xl">{aberto && <Corpo lixeira={lixeira} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{titulo}</legend>
      {children}
    </fieldset>
  )
}

function Corpo({ lixeira, aoFechar }: { lixeira?: LixeiraDetalhe; aoFechar: () => void }) {
  const superadmin = useUsuario().papel === 'superadmin'
  const edicao = lixeira !== undefined
  const criar = useCriarLixeira()
  const atualizar = useAtualizarLixeira(lixeira?.id ?? 0)
  const acao = edicao ? atualizar : criar
  const organizacoes = useOrganizacoes(superadmin && !edicao)

  const inicial: ValoresLixeira = lixeira ? valoresDe(lixeira) : VALORES_PADRAO
  const [v, setV] = useState<ValoresLixeira>(inicial)
  const [organizacaoId, setOrganizacaoId] = useState('')
  const [locais, setLocais] = useState<Record<string, string>>({})
  const definir = (campo: keyof ValoresLixeira, valor: string) => setV((a) => ({ ...a, [campo]: valor }))

  // Geometria travada quando há leituras. A tela de detalhe já mostra `ultima_leitura`; sem ela, não há leituras.
  const geometriaTravada = lixeira?.ultima_leitura != null

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (acao.isPending) return
    const problemas: Record<string, string> = { ...validarLixeira(v) }
    if (!edicao && superadmin && !organizacaoId) problemas.organizacao_id = 'Escolha a organização.'
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return

    if (lixeira) {
      const corpo = corpoDaEdicao(inicial, v)
      if (Object.keys(corpo).length === 0) return aoFechar()
      atualizar.mutate(corpo, {
        onSuccess: () => {
          toast.success('Lixeira atualizada.', { description: 'Mudanças em limiares, histerese e intervalo valem para as próximas leituras.' })
          aoFechar()
        },
      })
      return
    }
    criar.mutate(
      { ...corpoDaLixeira(v), ...(superadmin ? { organizacao_id: Number(organizacaoId) } : {}) },
      {
        onSuccess: () => {
          toast.success('Lixeira criada.', { description: 'Falta instalar um dispositivo para ela começar a receber leituras.' })
          aoFechar()
        },
      },
    )
  }

  const erro = (campo: string) => locais[campo] ?? erroDoCampo(acao.erro, campo)
  const ativas = (organizacoes.data ?? []).filter((o) => o.ativo)
  const campoTexto = (campo: keyof ValoresLixeira, rotulo: string, extra: { dica?: string; max?: number; modo?: 'numeric' | 'decimal'; travado?: boolean; autoFocus?: boolean; sufixo?: string } = {}) => (
    <Campo key={campo} rotulo={rotulo} obrigatorio erro={erro(campo)} dica={extra.dica}>
      {(p) => (
        <div className="relative">
          <Input
            {...p}
            value={v[campo]}
            onChange={(e) => definir(campo, e.target.value)}
            inputMode={extra.modo}
            maxLength={extra.max}
            disabled={extra.travado}
            autoFocus={extra.autoFocus}
            className={`h-10 bg-white tabular-nums ${extra.sufixo ? 'pr-11' : ''}`}
          />
          {extra.sufixo && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">{extra.sufixo}</span>}
        </div>
      )}
    </Campo>
  )

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{edicao ? `Editar ${lixeira.codigo}` : 'Nova lixeira'}</DialogTitle>
        <DialogDescription>
          {edicao
            ? 'A organização da lixeira não muda. Para trocar o dispositivo, use a instalação.'
            : 'Cadastra o ponto de descarte. Depois, instale um dispositivo nele para começar a receber leituras.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-6">
        <AvisoDeErro erro={acao.erro} extras={camposSemLugar(acao.erro, CAMPOS)} />

        <Secao titulo="Identificação">
          {superadmin && !edicao && (
            <Campo rotulo="Organização" obrigatorio erro={erro('organizacao_id')} dica="Não pode ser trocada depois.">
              {(p) => (
                <SelectNativo {...p} value={organizacaoId} onChange={(e) => setOrganizacaoId(e.target.value)} disabled={organizacoes.isPending}>
                  <option value="">{organizacoes.isPending ? 'Carregando…' : 'Selecione…'}</option>
                  {ativas.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nome}
                    </option>
                  ))}
                </SelectNativo>
              )}
            </Campo>
          )}
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            {campoTexto('codigo', 'Código', { max: 32, dica: 'Único na organização. Ex.: REN-021.', autoFocus: true })}
            {campoTexto('descricao', 'Descrição', { max: 120 })}
          </div>
        </Secao>

        <Secao titulo="Localização">
          <div className="grid gap-4 sm:grid-cols-2">
            {campoTexto('latitude', 'Latitude', { modo: 'decimal', dica: 'Use 0 e 0 enquanto não houver a localização: o mapa só usa coordenadas reais.' })}
            {campoTexto('longitude', 'Longitude', { modo: 'decimal' })}
          </div>
        </Secao>

        <Secao titulo="Geometria">
          {geometriaTravada && <TextoGeometriaTravada />}
          <div className="grid gap-4 sm:grid-cols-3">
            {campoTexto('altura_util_mm', 'Altura útil', { modo: 'numeric', sufixo: 'mm', travado: geometriaTravada, dica: 'Do sensor ao fundo da lixeira vazia.' })}
            {campoTexto('zona_morta_mm', 'Zona morta', { modo: 'numeric', sufixo: 'mm', travado: geometriaTravada, dica: 'Faixa perto do sensor onde ele não mede bem.' })}
            {campoTexto('volume_util_l', 'Volume útil', { modo: 'decimal', sufixo: 'L' })}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            ocupação = (altura útil − distância) ÷ (altura útil − zona morta). O dispositivo envia só a distância; o RenVia calcula o resto com estes números.
          </p>
        </Secao>

        <Secao titulo="Alertas e envio">
          <div className="grid gap-4 sm:grid-cols-3">
            {campoTexto('limiar_atencao', 'Atenção abre em', { modo: 'numeric', sufixo: '%' })}
            {campoTexto('limiar_critico', 'Crítico abre em', { modo: 'numeric', sufixo: '%' })}
            {campoTexto('histerese_pct', 'Histerese', { modo: 'numeric', sufixo: 'pts', dica: 'O alerta fecha abaixo do limiar menos a histerese.' })}
          </div>
          <div className="sm:max-w-[240px]">
            {campoTexto('intervalo_envio_s', 'Intervalo de envio', { modo: 'numeric', sufixo: 's', dica: 'A conectividade considera offline após 3× este valor.' })}
          </div>
        </Secao>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={acao.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={acao.isPending}>
          {acao.isPending ? 'Salvando…' : edicao ? 'Salvar alterações' : 'Criar lixeira'}
        </Button>
      </DialogFooter>
    </form>
  )
}
