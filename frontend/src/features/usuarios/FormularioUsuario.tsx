import { useState, type FormEvent } from 'react'
import { Eye, EyeOff, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { camposSemLugar, erroDoCampo } from '@/api/erros'
import type { UsuarioAdm } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useUsuario } from '@/features/auth/sessao'
import { useOrganizacoes } from '@/features/organizacoes/consulta'
import { type CorpoEdicaoUsuario, type CorpoNovoUsuario, useAtualizarUsuario, useCriarUsuario } from './consulta'
import { PAPEIS_ATRIBUIVEIS, ROTULO_PAPEL_ADM, ehUltimoAdminAtivo, permissoesSobre } from './regras'
import { validarUsuario } from './validacao'

const CAMPOS = ['name', 'email', 'password', 'password_confirmation', 'papel', 'organizacao_id'] as const

/** O 422 de e-mail repetido pode significar "existe em outra organização" (UNIQUE no sistema todo): a mensagem não diz onde. */
const EMAIL_INDISPONIVEL = 'Este e-mail não pode ser usado. Confira se está correto ou use outro.'

export function FormularioUsuario({
  aberto,
  aoFechar,
  usuario,
  todos,
}: {
  aberto: boolean
  aoFechar: () => void
  usuario?: UsuarioAdm
  todos: readonly UsuarioAdm[]
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-lg">{aberto && <Corpo usuario={usuario} todos={todos} aoFechar={aoFechar} />}</DialogContent>
    </Dialog>
  )
}

function Corpo({ usuario, todos, aoFechar }: { usuario?: UsuarioAdm; todos: readonly UsuarioAdm[]; aoFechar: () => void }) {
  const ator = useUsuario()
  const superadmin = ator.papel === 'superadmin'
  const edicao = usuario !== undefined
  const criar = useCriarUsuario()
  const atualizar = useAtualizarUsuario(usuario?.id ?? 0)
  const acao = edicao ? atualizar : criar
  const organizacoes = useOrganizacoes(superadmin && !edicao)

  const [v, setV] = useState({
    name: usuario?.name ?? '',
    email: usuario?.email ?? '',
    password: '',
    confirmacao: '',
    papel: (usuario && usuario.papel !== 'superadmin' ? usuario.papel : 'operador') as 'admin' | 'operador',
    organizacaoId: '',
  })
  const [mostrar, setMostrar] = useState(false)
  const [locais, setLocais] = useState<Record<string, string>>({})
  const definir = <K extends keyof typeof v>(k: K, valor: (typeof v)[K]) => setV((a) => ({ ...a, [k]: valor }))

  const permissoes = usuario ? permissoesSobre(usuario, ator, todos) : null
  const papelTravado = permissoes?.editarPapel ?? null
  const rebaixandoUltimo = usuario !== undefined && v.papel === 'operador' && ehUltimoAdminAtivo(usuario, todos)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (acao.isPending) return
    const problemas = validarUsuario({ ...v, criando: !edicao, exigeOrganizacao: superadmin && !edicao })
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

    const corpo: CorpoNovoUsuario = {
      name: v.name.trim(),
      email: v.email.trim(),
      password: v.password,
      password_confirmation: v.confirmacao,
      papel: v.papel,
      // Admin NUNCA envia a organização (422): ela vem da sessão. Só o superadmin escolhe.
      ...(superadmin ? { organizacao_id: Number(v.organizacaoId) } : {}),
    }
    criar.mutate(corpo, {
      onSuccess: () => {
        toast.success('Usuário criado.', { description: 'Passe a senha inicial por um canal seguro; a pessoa pode trocá-la depois.' })
        aoFechar()
      },
    })
  }

  const erroEmailServidor = erroDoCampo(acao.erro, 'email') ? EMAIL_INDISPONIVEL : undefined
  const erro = (campo: string) => locais[campo] ?? (campo === 'email' ? erroEmailServidor : erroDoCampo(acao.erro, campo))
  const ativas = (organizacoes.data ?? []).filter((o) => o.ativo)

  return (
    <form onSubmit={enviar} noValidate className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{edicao ? `Editar ${usuario.name}` : 'Novo usuário'}</DialogTitle>
        <DialogDescription>
          {edicao
            ? 'Nome, e-mail e papel. A organização de um usuário não muda depois de criado.'
            : 'Não há cadastro público: os usuários nascem aqui. O papel define o que a pessoa pode fazer.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <AvisoDeErro erro={acao.erro} extras={camposSemLugar(acao.erro, CAMPOS)} />

        {superadmin && !edicao && (
          <Campo rotulo="Organização" obrigatorio erro={erro('organizacao_id')} dica="A organização não pode ser trocada depois.">
            {(p) => (
              <SelectNativo {...p} value={v.organizacaoId} onChange={(e) => definir('organizacaoId', e.target.value)} disabled={organizacoes.isPending}>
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
          dica={
            papelTravado ??
            'Administrador gerencia usuários e cadastros da organização. Operador consulta e registra coletas e reconhecimentos.'
          }
        >
          {(p) =>
            edicao && usuario.papel === 'superadmin' ? (
              <Input {...p} value={ROTULO_PAPEL_ADM.superadmin} disabled className="h-10" />
            ) : (
              <SelectNativo {...p} value={v.papel} onChange={(e) => definir('papel', e.target.value as 'admin' | 'operador')} disabled={Boolean(papelTravado)}>
                {PAPEIS_ATRIBUIVEIS.map((papel) => (
                  <option key={papel} value={papel}>
                    {ROTULO_PAPEL_ADM[papel]}
                  </option>
                ))}
              </SelectNativo>
            )
          }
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
          <>
            <Campo rotulo="Senha inicial" obrigatorio erro={erro('password')} dica="Mínimo de 8 caracteres.">
              {(p) => (
                <div className="relative">
                  <Input
                    {...p}
                    type={mostrar ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={v.password}
                    onChange={(e) => definir('password', e.target.value)}
                    className="h-10 bg-white pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrar((m) => !m)}
                    aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={mostrar}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-verde-900 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {mostrar ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              )}
            </Campo>
            <Campo rotulo="Confirmar senha" obrigatorio erro={erro('password_confirmation')}>
              {(p) => <Input {...p} type={mostrar ? 'text' : 'password'} autoComplete="new-password" value={v.confirmacao} onChange={(e) => definir('confirmacao', e.target.value)} className="h-10 bg-white" />}
            </Campo>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={acao.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="cta" disabled={acao.isPending}>
          {acao.isPending ? 'Salvando…' : edicao ? 'Salvar alterações' : 'Criar usuário'}
        </Button>
      </DialogFooter>
    </form>
  )
}
