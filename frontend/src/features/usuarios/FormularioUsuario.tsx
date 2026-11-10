import { useState, type FormEvent } from 'react'
import { KeyRound, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { RespostaUsuarioComSenha, UsuarioAdm } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUsuario } from '@/features/auth/sessao'
import { type CorpoEdicaoUsuario, type CorpoNovoUsuario, criarUsuario, useAtualizarUsuario, useEmissaoDeSenha } from './consulta'
import { PAPEIS_ATRIBUIVEIS, ROTULO_PAPEL_ADM, ehUltimoAdminAtivo, permissoesSobre } from './regras'
import { validarUsuario } from './validacao'

const CAMPOS = ['name', 'email', 'papel'] as const

/** O 422 de e-mail repetido pode significar "existe em outra organização" (UNIQUE no sistema todo): a mensagem não diz onde. */
const EMAIL_INDISPONIVEL = 'Este e-mail não pode ser usado. Confira se está correto ou use outro.'

/**
 * Criar ou editar um usuário da organização (Etapa 24: só o admin).
 *
 * Na CRIAÇÃO não há campo de senha: o servidor gera uma senha temporária, devolvida uma única vez. Ela
 * vai direto para `aoEmitirSenha` (estado local da página, que abre o modal de exibição única); nunca
 * passa por `useMutation`, cache, storage ou URL.
 */
export function FormularioUsuario({
  aberto,
  aoFechar,
  usuario,
  todos,
  aoEmitirSenha,
}: {
  aberto: boolean
  aoFechar: () => void
  usuario?: UsuarioAdm
  todos: readonly UsuarioAdm[]
  aoEmitirSenha: (resposta: RespostaUsuarioComSenha) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-lg">{aberto && <Corpo usuario={usuario} todos={todos} aoFechar={aoFechar} aoEmitirSenha={aoEmitirSenha} />}</DialogContent>
    </Dialog>
  )
}

function Corpo({
  usuario,
  todos,
  aoFechar,
  aoEmitirSenha,
}: {
  usuario?: UsuarioAdm
  todos: readonly UsuarioAdm[]
  aoFechar: () => void
  aoEmitirSenha: (resposta: RespostaUsuarioComSenha) => void
}) {
  const ator = useUsuario()
  const edicao = usuario !== undefined
  const criacao = useEmissaoDeSenha(criarUsuario)
  const atualizar = useAtualizarUsuario(usuario?.id ?? 0)
  const erroServidor = edicao ? atualizar.erro : criacao.erro
  const pendente = edicao ? atualizar.isPending : criacao.pendente

  const [v, setV] = useState({
    name: usuario?.name ?? '',
    email: usuario?.email ?? '',
    papel: (usuario && usuario.papel !== 'superadmin' ? usuario.papel : 'operador') as 'admin' | 'operador',
  })
  const [locais, setLocais] = useState<Record<string, string>>({})
  const definir = <K extends keyof typeof v>(k: K, valor: (typeof v)[K]) => setV((a) => ({ ...a, [k]: valor }))

  const permissoes = usuario ? permissoesSobre(usuario, ator, todos) : null
  const papelTravado = permissoes?.editarPapel ?? null
  const rebaixandoUltimo = usuario !== undefined && v.papel === 'operador' && ehUltimoAdminAtivo(usuario, todos)

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (pendente) return
    const problemas = validarUsuario(v)
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) return

    if (usuario) {
      const corpo: CorpoEdicaoUsuario = {}
      if (v.name.trim() !== usuario.name) corpo.name = v.name.trim()
      if (v.email.trim() !== usuario.email) corpo.email = v.email.trim()
      if (!papelTravado && v.papel !== usuario.papel) corpo.papel = v.papel
      if (Object.keys(corpo).length === 0) return aoFechar()
      atualizar.mutate(corpo, {
        onSuccess: () => {
          toast.success('Usuário atualizado.')
          aoFechar()
        },
      })
      return
    }

    // Sem senha e sem organização: o servidor gera a senha temporária; a organização é a do admin.
    const corpo: CorpoNovoUsuario = { name: v.name.trim(), email: v.email.trim(), papel: v.papel }
    const resposta = await criacao.emitir(corpo)
    if (resposta) {
      aoFechar()
      aoEmitirSenha(resposta)
    }
  }

  const erroEmailServidor = erroDoCampo(erroServidor, 'email') ? EMAIL_INDISPONIVEL : undefined
  const erro = (campo: string) => locais[campo] ?? (campo === 'email' ? erroEmailServidor : erroDoCampo(erroServidor, campo))

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{edicao ? `Editar ${usuario.name}` : 'Novo usuário'}</DialogTitle>
        <DialogDescription>
          {edicao
            ? 'Nome, e-mail e papel. A organização de um usuário não muda depois de criado.'
            : `Não há cadastro público: os usuários de ${ator.organizacao?.nome ?? 'sua organização'} nascem aqui. O papel define o que a pessoa pode fazer.`}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={erroServidor} extras={camposSemLugar(erroServidor, CAMPOS)} />

        <Campo rotulo="Nome" obrigatorio erro={erro('name')}>
          {(p) => <Input {...p} value={v.name} onChange={(e) => definir('name', e.target.value)} maxLength={120} autoFocus className="h-10 bg-white" />}
        </Campo>
        <Campo rotulo="E-mail" obrigatorio erro={erro('email')} dica="É o login. Único em todo o sistema.">
          {(p) => <Input {...p} type="email" autoComplete="off" value={v.email} onChange={(e) => definir('email', e.target.value)} maxLength={160} className="h-10 bg-white" />}
        </Campo>

        <Campo
          rotulo="Papel"
          obrigatorio
          erro={erro('papel')}
          dica={papelTravado ?? 'Administrador gerencia usuários e cadastros da organização. Operador consulta e registra coletas e reconhecimentos.'}
        >
          {(p) => (
            <SelectNativo {...p} value={v.papel} onChange={(e) => definir('papel', e.target.value as 'admin' | 'operador')} disabled={Boolean(papelTravado)}>
              {PAPEIS_ATRIBUIVEIS.map((papel) => (
                <option key={papel} value={papel}>
                  {ROTULO_PAPEL_ADM[papel]}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        {rebaixandoUltimo && (
          <p role="status" className="flex gap-2 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-[13px] leading-relaxed text-status-atencao-texto">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Este é o <strong>último administrador ativo</strong> de {usuario?.organizacao?.nome}. O servidor vai recusar o rebaixamento (a organização não pode ficar sem
              administrador).
            </span>
          </p>
        )}

        {!edicao && (
          <p className="flex gap-2.5 rounded-lg bg-verde-100/70 p-3 text-[13px] leading-relaxed text-verde-700">
            <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Você não escolhe a senha de outra pessoa: o sistema gera uma <strong className="font-semibold text-verde-900">senha temporária</strong>, mostrada uma única vez
              ao concluir. No primeiro acesso, a pessoa cria a senha dela.
            </span>
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={pendente}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={pendente}>
          {pendente ? 'Salvando…' : edicao ? 'Salvar alterações' : 'Criar e gerar senha temporária'}
        </Button>
      </DialogFooter>
    </form>
  )
}
