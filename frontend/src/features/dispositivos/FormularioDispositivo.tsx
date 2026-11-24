import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { DispositivoAdm, TipoDispositivo } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { type CorpoNovoDispositivo, criarDispositivo, useEmissaoDeToken, useRenomearDispositivo } from './consulta'

const CAMPOS = ['codigo', 'tipo'] as const

export function FormularioDispositivo({
  aberto,
  aoFechar,
  dispositivo,
  aoEmitirToken,
  aoCriarSimulado,
}: {
  aberto: boolean
  aoFechar: () => void
  dispositivo?: DispositivoAdm
  /** Dispositivo REAL: recebe o token em claro da CRIAÇÃO; quem recebe o guarda só em estado local e o descarta ao fechar. */
  aoEmitirToken: (resposta: { dispositivo: DispositivoAdm; token: string }) => void
  /** Dispositivo SIMULADO: criado sem token. Só confirma e orienta o próximo passo. */
  aoCriarSimulado: (dispositivo: DispositivoAdm) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-md">{aberto && <Corpo dispositivo={dispositivo} aoFechar={aoFechar} aoEmitirToken={aoEmitirToken} aoCriarSimulado={aoCriarSimulado} />}</DialogContent>
    </Dialog>
  )
}

/** Etapa 24: só o admin chega aqui; a organização é sempre a dele (nunca vai no corpo). */
function Corpo({
  dispositivo,
  aoFechar,
  aoEmitirToken,
  aoCriarSimulado,
}: {
  dispositivo?: DispositivoAdm
  aoFechar: () => void
  aoEmitirToken: (r: { dispositivo: DispositivoAdm; token: string }) => void
  aoCriarSimulado: (d: DispositivoAdm) => void
}) {
  const edicao = dispositivo !== undefined
  const renomear = useRenomearDispositivo(dispositivo?.id ?? 0)
  const criacao = useEmissaoDeToken(criarDispositivo)

  const [codigo, setCodigo] = useState(dispositivo?.codigo ?? '')
  const [tipo, setTipo] = useState<TipoDispositivo | ''>(dispositivo?.tipo ?? '')
  const [locais, setLocais] = useState<Record<string, string>>({})

  const erroServidor = edicao ? renomear.erro : criacao.erro
  const pendente = edicao ? renomear.isPending : criacao.pendente
  const erro = (campo: string) => locais[campo] ?? erroDoCampo(erroServidor, campo)

  // Texto e estado do botão de criação, num lugar só. Só o tipo REAL emite token; sem tipo escolhido ainda
  // não sabemos o que será criado, então o texto é neutro e o botão fica desabilitado.
  const rotuloCriar = tipo === 'real' ? 'Criar e emitir token' : 'Criar dispositivo'
  const semTipo = !edicao && !tipo

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (pendente) return
    const problemas: Record<string, string> = {}
    if (!codigo.trim()) problemas.codigo = 'Informe o código.'
    if (!edicao && !tipo) problemas.tipo = 'Escolha o tipo.'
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

    const corpo: CorpoNovoDispositivo = { codigo: codigo.trim(), tipo: tipo as TipoDispositivo }
    const resposta = await criacao.emitir(corpo)
    if (resposta) {
      aoFechar()
      // Se a resposta trouxe um token (REAL), ele é SEMPRE exibido: nunca se perde um segredo emitido.
      if (resposta.token) aoEmitirToken({ dispositivo: resposta.dispositivo, token: resposta.token })
      else aoCriarSimulado(resposta.dispositivo)
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{edicao ? `Renomear ${dispositivo.codigo}` : 'Novo dispositivo'}</DialogTitle>
        <DialogDescription>
          {edicao
            ? 'Só o código pode mudar. O tipo e a organização ficam como foram criados.'
            : tipo === 'simulado'
              ? 'Cria o dispositivo simulado. Nenhum token é mostrado: o Simulador manual do dashboard usa a sua sessão.'
              : tipo === 'real'
                ? 'Cria o dispositivo e emite o token que ele usa para autenticar. O token aparece uma única vez.'
                : 'Informe o código e escolha o tipo do dispositivo. O que acontece na criação depende do tipo.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={erroServidor} extras={camposSemLugar(erroServidor, CAMPOS)} />

        <Campo rotulo="Código" obrigatorio erro={erro('codigo')} dica="Único na organização. Ex.: ESP32-002.">
          {(p) => <Input {...p} value={codigo} onChange={(e) => setCodigo(e.target.value)} maxLength={32} autoFocus className="h-10 bg-campo" />}
        </Campo>

        <Campo
          rotulo="Tipo"
          obrigatorio={!edicao}
          erro={erro('tipo')}
          dica={
            edicao
              ? 'O tipo não muda: ele define a janela de tempo aceita nas leituras e o significado de boot_count.'
              : 'Real: ESP32 físico. Simulado: para demonstração e testes, sem hardware. Não muda depois da criação.'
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
        <Button type="submit" variant="cta" disabled={pendente || semTipo}>
          {pendente ? 'Salvando…' : edicao ? 'Salvar código' : rotuloCriar}
        </Button>
      </DialogFooter>
    </form>
  )
}
