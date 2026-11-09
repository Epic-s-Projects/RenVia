import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { DispositivoAdm, RespostaTokenEmitido, TipoDispositivo } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUsuario } from '@/features/auth/sessao'
import { useOrganizacoes } from '@/features/organizacoes/consulta'
import { type CorpoNovoDispositivo, criarDispositivo, useEmissaoDeToken, useRenomearDispositivo } from './consulta'

const CAMPOS = ['codigo', 'tipo', 'organizacao_id'] as const

export function FormularioDispositivo({
  aberto,
  aoFechar,
  dispositivo,
  aoEmitirToken,
}: {
  aberto: boolean
  aoFechar: () => void
  dispositivo?: DispositivoAdm
  /** Recebe o token em claro da CRIAÇÃO; quem recebe o guarda só em estado local e o descarta ao fechar. */
  aoEmitirToken: (resposta: RespostaTokenEmitido) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-md">{aberto && <Corpo dispositivo={dispositivo} aoFechar={aoFechar} aoEmitirToken={aoEmitirToken} />}</DialogContent>
    </Dialog>
  )
}

function Corpo({ dispositivo, aoFechar, aoEmitirToken }: { dispositivo?: DispositivoAdm; aoFechar: () => void; aoEmitirToken: (r: RespostaTokenEmitido) => void }) {
  const superadmin = useUsuario().papel === 'superadmin'
  const edicao = dispositivo !== undefined
  const renomear = useRenomearDispositivo(dispositivo?.id ?? 0)
  const criacao = useEmissaoDeToken(criarDispositivo)
  const organizacoes = useOrganizacoes(superadmin && !edicao)

  const [codigo, setCodigo] = useState(dispositivo?.codigo ?? '')
  const [tipo, setTipo] = useState<TipoDispositivo | ''>(dispositivo?.tipo ?? '')
  const [organizacaoId, setOrganizacaoId] = useState('')
  const [locais, setLocais] = useState<Record<string, string>>({})

  const erroServidor = edicao ? renomear.erro : criacao.erro
  const pendente = edicao ? renomear.isPending : criacao.pendente
  const erro = (campo: string) => locais[campo] ?? erroDoCampo(erroServidor, campo)

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (pendente) return
    const problemas: Record<string, string> = {}
    if (!codigo.trim()) problemas.codigo = 'Informe o código.'
    if (!edicao && !tipo) problemas.tipo = 'Escolha o tipo.'
    if (!edicao && superadmin && !organizacaoId) problemas.organizacao_id = 'Escolha a organização.'
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return

    if (dispositivo) {
      if (codigo.trim() === dispositivo.codigo) return aoFechar()
      renomear.mutate(codigo.trim(), {
        onSuccess: () => {
          toast.success('Código atualizado.')
          aoFechar()
        },
      })
      return
    }

    const corpo: CorpoNovoDispositivo = { codigo: codigo.trim(), tipo: tipo as TipoDispositivo, ...(superadmin ? { organizacao_id: Number(organizacaoId) } : {}) }
    const resposta = await criacao.emitir(corpo)
    if (resposta) {
      aoFechar()
      aoEmitirToken(resposta)
    }
  }

  const ativas = (organizacoes.data ?? []).filter((o) => o.ativo)

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{edicao ? `Renomear ${dispositivo.codigo}` : 'Novo dispositivo'}</DialogTitle>
        <DialogDescription>
          {edicao
            ? 'Só o código pode mudar. O tipo e a organização ficam como foram criados.'
            : 'Cria o dispositivo e emite o token que ele usa para autenticar. O token aparece uma única vez.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={erroServidor} extras={camposSemLugar(erroServidor, CAMPOS)} />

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

        <Campo rotulo="Código" obrigatorio erro={erro('codigo')} dica="Único na organização. Ex.: ESP32-002.">
          {(p) => <Input {...p} value={codigo} onChange={(e) => setCodigo(e.target.value)} maxLength={32} autoFocus className="h-10 bg-white" />}
        </Campo>

        <Campo
          rotulo="Tipo"
          obrigatorio={!edicao}
          erro={erro('tipo')}
          dica={
            edicao
              ? 'O tipo não muda: ele define a janela de tempo aceita nas leituras e o significado de boot_count.'
              : 'Real: ESP32 físico. Simulado: gerado pelo simulador, pela mesma API. Não muda depois da criação.'
          }
        >
          {(p) => (
            <SelectNativo {...p} value={tipo} onChange={(e) => setTipo(e.target.value as TipoDispositivo | '')} disabled={edicao}>
              <option value="">Selecione…</option>
              <option value="real">Real (ESP32)</option>
              <option value="simulado">Simulado</option>
            </SelectNativo>
          )}
        </Campo>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={pendente}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={pendente}>
          {pendente ? 'Salvando…' : edicao ? 'Salvar código' : 'Criar e emitir token'}
        </Button>
      </DialogFooter>
    </form>
  )
}
