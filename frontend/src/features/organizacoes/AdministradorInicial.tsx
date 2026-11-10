import { useState, type FormEvent } from 'react'
import { CircleCheck, Clock3, KeyRound, UserRoundPlus } from 'lucide-react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { Organizacao, RespostaOrganizacaoComSenha } from '@/api/tipos'
import { AvisoDeErro, Campo } from '@/components/formulario/Campo'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { SITUACAO_ADMINISTRATIVA } from './apresentacao'
import { designarAdministradorInicial, reemitirSenhaInicial, useCorrigirEmailInicial, useEmissaoDeSenhaInicial } from './consulta'

/**
 * Administrador INICIAL de uma organização (Etapa 24). O superadmin designa o primeiro admin; antes do
 * primeiro acesso dele, reemite a senha temporária ou corrige o e-mail; depois, nada (a gestão passou
 * à organização). O servidor é a garantia (409); aqui só se decide o que oferecer.
 *
 * As senhas temporárias vão direto para `aoEmitirSenha` (estado local da página → modal de exibição
 * única), nunca para `useMutation`, cache, storage ou URL.
 */

const EMAIL_INDISPONIVEL = 'Este e-mail não pode ser usado. Confira se está correto ou use outro.'

/** Bloco institucional da linha da organização: situação + nome/e-mail do inicial (e nada mais). */
export function ResumoAdministracao({ organizacao }: { organizacao: Organizacao }) {
  const { situacao, administrador_inicial: inicial } = organizacao.administracao
  const Icone = situacao === 'ativa' ? CircleCheck : situacao === 'aguardando_primeiro_acesso' ? Clock3 : UserRoundPlus
  return (
    <div className="min-w-0 flex-1 basis-60 text-[13px]">
      <p
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
          situacao === 'ativa' && 'bg-verde-100 text-verde-900',
          situacao === 'aguardando_primeiro_acesso' && 'border border-dashed border-verde-700/40 text-verde-800',
          situacao === 'sem_administrador' && 'bg-status-atencao/20 text-status-atencao-texto',
        )}
        title={SITUACAO_ADMINISTRATIVA[situacao].explicacao}
      >
        <Icone className="size-3" aria-hidden />
        {SITUACAO_ADMINISTRATIVA[situacao].rotulo}
      </p>
      {inicial ? (
        <p className="mt-1 truncate text-muted-foreground">
          <span className="sr-only">Administrador inicial: </span>
          <span className="font-medium text-foreground">{inicial.name}</span> · {inicial.email}
          {!inicial.ativo && <span className="text-destructive"> · conta desativada</span>}
        </p>
      ) : (
        <p className="mt-1 text-muted-foreground">Nenhum administrador designado.</p>
      )}
    </div>
  )
}

/** Designar o primeiro administrador (só `sem_administrador`). */
export function DesignarDialogo({
  organizacao,
  aoFechar,
  aoEmitirSenha,
}: {
  organizacao: Organizacao | null
  aoFechar: () => void
  aoEmitirSenha: (resposta: RespostaOrganizacaoComSenha) => void
}) {
  return (
    <Dialog open={organizacao !== null} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-md">{organizacao && <CorpoDesignar organizacao={organizacao} aoFechar={aoFechar} aoEmitirSenha={aoEmitirSenha} />}</DialogContent>
    </Dialog>
  )
}

function CorpoDesignar({ organizacao, aoFechar, aoEmitirSenha }: { organizacao: Organizacao; aoFechar: () => void; aoEmitirSenha: (r: RespostaOrganizacaoComSenha) => void }) {
  const emissao = useEmissaoDeSenhaInicial(designarAdministradorInicial)
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [locais, setLocais] = useState<Record<string, string>>({})

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (emissao.pendente) return
    const problemas: Record<string, string> = {}
    if (!nome.trim()) problemas.name = 'Informe o nome.'
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) problemas.email = 'Informe um e-mail válido.'
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return
    const resposta = await emissao.emitir({ id: organizacao.id, corpo: { name: nome.trim(), email: email.trim() } })
    if (resposta) {
      aoFechar()
      aoEmitirSenha(resposta)
    }
  }

  const erro = (campo: string) => locais[campo] ?? (campo === 'email' && erroDoCampo(emissao.erro, 'email') ? EMAIL_INDISPONIVEL : erroDoCampo(emissao.erro, campo))

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>Designar administrador inicial</DialogTitle>
        <DialogDescription>
          Primeiro administrador de <strong className="font-semibold text-foreground">{organizacao.nome}</strong>. Depois que ele ativar a conta, a gestão da equipe e dos dados
          passa a ser da organização: você não poderá editá-lo, desativá-lo nem redefinir a senha dele.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={emissao.erro} extras={camposSemLugar(emissao.erro, ['name', 'email'])} />
        <Campo rotulo="Nome" obrigatorio erro={erro('name')}>
          {(p) => <Input {...p} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoFocus className="h-10 bg-white" />}
        </Campo>
        <Campo rotulo="E-mail" obrigatorio erro={erro('email')} dica="É o login dele. Único em todo o sistema.">
          {(p) => <Input {...p} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} className="h-10 bg-white" />}
        </Campo>
        <p className="flex gap-2.5 rounded-lg bg-verde-100/70 p-3 text-[13px] leading-relaxed text-verde-700">
          <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            O sistema gera uma <strong className="font-semibold text-verde-900">senha temporária</strong>, mostrada uma única vez. Você a entrega ao administrador, que cria a senha
            pessoal no primeiro acesso.
          </span>
        </p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={emissao.pendente}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={emissao.pendente}>
          {emissao.pendente ? 'Salvando…' : 'Designar e gerar senha'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Caso A: a senha temporária se perdeu antes do primeiro acesso (só `aguardando_primeiro_acesso`). */
export function ReemitirDialogo({
  organizacao,
  aoFechar,
  aoEmitirSenha,
}: {
  organizacao: Organizacao | null
  aoFechar: () => void
  aoEmitirSenha: (resposta: RespostaOrganizacaoComSenha) => void
}) {
  const emissao = useEmissaoDeSenhaInicial(reemitirSenhaInicial)
  const inicial = organizacao?.administracao.administrador_inicial

  async function confirmar() {
    if (!organizacao || emissao.pendente) return
    const resposta = await emissao.emitir(organizacao.id)
    if (resposta) {
      aoFechar()
      aoEmitirSenha(resposta)
    }
  }

  return (
    <ConfirmarDialogo
      aberto={organizacao !== null}
      aoFechar={() => {
        emissao.limparErro()
        aoFechar()
      }}
      titulo="Reemitir a senha temporária?"
      descricao={
        <>
          Para <strong className="font-semibold text-foreground">{inicial?.name}</strong> ({inicial?.email}), que ainda não fez o primeiro acesso. A senha temporária anterior deixa
          de valer na hora.
        </>
      }
      rotuloConfirmar="Gerar nova senha temporária"
      pendente={emissao.pendente}
      erro={emissao.erro}
      aoConfirmar={() => void confirmar()}
    />
  )
}

/** Corrigir o e-mail do inicial (digitado errado), só antes do primeiro acesso. */
export function CorrigirEmailDialogo({ organizacao, aoFechar }: { organizacao: Organizacao | null; aoFechar: () => void }) {
  return (
    <Dialog open={organizacao !== null} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-md">{organizacao && <CorpoCorrigir organizacao={organizacao} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

function CorpoCorrigir({ organizacao, aoFechar }: { organizacao: Organizacao; aoFechar: () => void }) {
  const corrigir = useCorrigirEmailInicial(organizacao.id)
  const inicial = organizacao.administracao.administrador_inicial
  const [email, setEmail] = useState(inicial?.email ?? '')
  const [local, setLocal] = useState<string | undefined>()

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (corrigir.isPending) return
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setLocal('Informe um e-mail válido.')
    setLocal(undefined)
    if (email.trim() === inicial?.email) return aoFechar()
    corrigir.mutate(email.trim(), {
      onSuccess: () => {
        toast.success('E-mail corrigido.', { description: 'A senha temporária continua a mesma: o administrador entra com o e-mail novo.' })
        aoFechar()
      },
    })
  }

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>Corrigir e-mail do administrador inicial</DialogTitle>
        <DialogDescription>Só é possível antes do primeiro acesso. Depois, quem cuida das contas é a própria organização.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={corrigir.erro} extras={camposSemLugar(corrigir.erro, ['email'])} />
        <Campo rotulo="E-mail" obrigatorio erro={local ?? (erroDoCampo(corrigir.erro, 'email') ? EMAIL_INDISPONIVEL : undefined)}>
          {(p) => <Input {...p} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} autoFocus className="h-10 bg-white" />}
        </Campo>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={corrigir.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={corrigir.isPending}>
          {corrigir.isPending ? 'Salvando…' : 'Salvar e-mail'}
        </Button>
      </DialogFooter>
    </form>
  )
}
