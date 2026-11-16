import { useNavigate } from 'react-router'
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Assinatura, SeloOds9, Simbolo } from '@/components/marca/Marca'
import { SeletorDeTema } from '@/components/tema/SeletorDeTema'
import { Button } from '@/components/ui/button'
import { useTituloPagina } from '@/lib/titulo'
import { FormularioSenhaPropria } from './FormularioSenhaPropria'
import { inicioDoPapel } from './permissoes'
import { ROTULO_PAPEL, useSair, useSessao } from './sessao'

/**
 * Primeiro acesso (Etapa 24; sem redigitar a temporária desde a Etapa 27): a conta foi criada, ou a senha
 * redefinida, por outra pessoa, e a senha atual é a temporária, JÁ conferida no login (é ela que criou a
 * sessão). Aqui só se pede a senha nova e a confirmação (PUT /auth/primeiro-acesso). Até o titular criar a
 * própria senha, o backend só responde a /auth/me, /auth/senha, /auth/primeiro-acesso e /auth/logout (403
 * `senha_pendente` no resto); esta tela é a única montada (ExigeSenhaDefinida), sem o shell e sem nenhuma
 * consulta de dados.
 */
export function PrimeiroAcessoPage() {
  useTituloPagina('Crie sua senha pessoal')
  // Não useUsuario(): se a sessão expirar durante o envio (401), ela vira `null` por um instante antes de
  // a guarda levar ao login, e lançar erro aqui seria um erro de renderização à toa.
  const usuario = useSessao().data
  const sair = useSair()
  const navigate = useNavigate()

  if (!usuario) return null
  const papel = usuario.papel

  function concluir() {
    toast.success('Senha pessoal criada.', { description: 'A partir de agora, entre com ela. Ninguém mais a conhece.' })
    navigate(inicioDoPapel(papel), { replace: true })
  }

  function encerrar() {
    sair.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })
  }

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative isolate flex flex-col overflow-hidden bg-cromo px-6 py-6 text-white sm:px-10 lg:min-h-dvh lg:px-12 lg:py-10 dark:lg:border-r dark:lg:border-border">
        <Simbolo decorativo className="pointer-events-none absolute -right-28 -bottom-40 -z-10 h-[620px] opacity-[0.045] lg:h-[760px]" />
        <Assinatura className="h-8 self-start lg:h-11" />

        <div className="mt-5 max-w-md lg:mt-auto lg:mb-auto">
          <p className="hidden text-xs font-medium tracking-[0.18em] text-roxo-claro uppercase sm:block">Primeiro acesso</p>
          <h2 className="text-2xl leading-tight font-semibold text-balance text-white sm:mt-3 sm:text-3xl lg:text-[40px] lg:leading-[1.1]">
            Sua senha, só sua.
          </h2>
          <p className="mt-4 hidden max-w-sm text-[15px] leading-relaxed text-white/72 lg:block">
            A senha temporária foi gerada pelo sistema e entregue por quem criou a sua conta. Trocá-la agora garante que só você consiga entrar com o seu e-mail.
          </p>
        </div>

        <footer className="mt-10 hidden items-center gap-3 text-xs text-white/60 lg:flex">
          <SeloOds9 />
          <span>
            Projeto acadêmico · Sistemas de Informação · FHO
            <br />
            Alinhado à ODS 9: indústria, inovação e infraestrutura
          </span>
        </footer>
      </aside>

      <main className="relative flex items-start justify-center px-4 py-10 sm:items-center sm:px-8">
        <SeletorDeTema sobre="conteudo" className="absolute top-4 right-4" />
        <div className="w-full max-w-[400px] animate-entrada">
          <span className="flex size-11 items-center justify-center rounded-xl bg-solido text-white" aria-hidden>
            <KeyRound className="size-5" />
          </span>
          <h1 className="mt-5 text-[30px] leading-tight font-semibold text-forte">Crie sua senha pessoal</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Você entrou com a senha temporária, que já foi conferida. Agora crie uma senha pessoal, que só você conheça, para acessar a plataforma.
          </p>

          <dl className="mt-5 rounded-lg border border-border bg-card px-4 py-3 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Conta</dt>
              <dd className="truncate font-medium text-forte">{usuario.email}</dd>
            </div>
            <div className="mt-1 flex justify-between gap-3">
              <dt className="text-muted-foreground">Papel</dt>
              <dd className="font-medium text-forte">
                {ROTULO_PAPEL[usuario.papel]}
                {usuario.organizacao && <span className="font-normal text-muted-foreground"> · {usuario.organizacao.nome}</span>}
              </dd>
            </div>
          </dl>

          <div className="mt-7">
            <FormularioSenhaPropria modo="primeiro_acesso" rotuloEnviar="Criar senha e entrar" aoConcluir={concluir} />
          </div>

          <div className="mt-7 flex gap-3 rounded-lg bg-tinta/70 p-3.5 text-[13px] leading-relaxed text-marca-suave">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <span className="font-medium text-forte">Saiu antes de terminar?</span> Entre de novo com a mesma senha temporária. Se a perdeu, peça uma nova a quem criou a sua conta; não há recuperação por e-mail.
            </p>
          </div>

          <Button type="button" variant="ghost" onClick={encerrar} disabled={sair.isPending} className="mt-4 w-full text-muted-foreground">
            <LogOut className="size-4" />
            {sair.isPending ? 'Saindo…' : 'Sair sem criar a senha'}
          </Button>
        </div>
      </main>
    </div>
  )
}
