import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, useNavigation } from 'react-router'
import { Building2, ChevronDown, KeyRound, Landmark, LogOut, Menu } from 'lucide-react'
import { toast } from 'sonner'
import type { Usuario } from '@/api/tipos'
import { Assinatura, SeloOds9, Simbolo } from '@/components/marca/Marca'
import { LimiteDeErro } from '@/components/layout/LimiteDeErro'
import { SeletorDeTema } from '@/components/tema/SeletorDeTema'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useAlertasAbertos } from '@/features/alertas/consulta'
import { ROTULO_PAPEL, useSair, useUsuario } from '@/features/auth/sessao'
import { cn } from '@/lib/utils'
import { navegacaoPara } from './navegacao'

/**
 * Shell autenticado. O cromo (sidebar, cabeçalho, rodapé) é verde profundo e carrega a marca;
 * o conteúdo fica num painel de fundo próprio (claro ou escuro, conforme o tema), encaixado no cromo
 * (canto superior esquerdo arredondado).
 *
 * Etapa 24: o MESMO cromo serve aos dois shells, com menu e contexto escolhidos pelo papel
 * (navegacaoPara): o institucional do superadmin (só Organizações, sem contador de alertas) e o
 * organizacional de admin e operador.
 */
export function AppShell() {
  const usuario = useUsuario()
  const location = useLocation()
  const [menuAberto, setMenuAberto] = useState(false)
  const navegando = useNavigation().state === 'loading'

  return (
    <div className="min-h-dvh bg-cromo lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      {/* Barra fina de progresso enquanto o código da próxima tela é baixado (chunks por rota). */}
      <div aria-hidden className={cn('pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden', !navegando && 'hidden')}>
        <div className="h-full w-1/3 animate-brilho bg-roxo-claro motion-reduce:animate-none" style={{ backgroundSize: '300% 100%' }} />
      </div>
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium text-forte focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Pular para o conteúdo
      </a>

      <aside className="sticky top-0 hidden h-dvh lg:block">
        <BarraLateral usuario={usuario} />
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 bg-cromo px-4 text-white sm:px-6 lg:static">
          <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="-ml-1 flex size-10 items-center justify-center rounded-lg text-white/85 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-roxo-claro focus-visible:outline-none lg:hidden"
                aria-label="Abrir menu"
              >
                <Menu className="size-5" />
              </button>
            </SheetTrigger>
            <SheetContent side="left" showCloseButton={false} className="w-[280px] max-w-[85vw] border-none bg-cromo p-0 text-white">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SheetDescription className="sr-only">Navegação principal do RenVia</SheetDescription>
              <BarraLateral usuario={usuario} aoNavegar={() => setMenuAberto(false)} />
            </SheetContent>
          </Sheet>

          <Simbolo className="h-7 lg:hidden" />

          <ContextoOrganizacao usuario={usuario} />

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <SeletorDeTema />
            <MenuUsuario usuario={usuario} />
          </div>
        </header>

        <main id="conteudo" className="flex-1 bg-background lg:rounded-tl-[28px] dark:lg:border-t dark:lg:border-l dark:lg:border-border">
          {/* A chave por rota reinicia a animação de entrada a cada troca de página. */}
          <div key={location.pathname} className="mx-auto w-full max-w-[1440px] animate-entrada px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
            <LimiteDeErro>
              <Outlet />
            </LimiteDeErro>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 bg-cromo px-4 py-3 text-xs text-white/55 sm:px-6 lg:px-10">
          <span>RenVia · telemetria e gestão de pontos de descarte</span>
          <span>Projeto acadêmico · Sistemas de Informação · FHO</span>
        </footer>
      </div>
    </div>
  )
}

function BarraLateral({ usuario, aoNavegar }: { usuario: Usuario; aoNavegar?: () => void }) {
  const secoes = navegacaoPara(usuario.papel)

  return (
    <nav aria-label="Principal" className="relative isolate flex h-full flex-col overflow-hidden px-3 text-white">
      <Simbolo decorativo className="pointer-events-none absolute -bottom-20 -left-24 -z-10 h-[420px] opacity-[0.04]" />

      <div className="px-3 pt-6 pb-9">
        <Assinatura className="h-9" />
      </div>

      <div className="flex-1 space-y-7 overflow-y-auto">
        {secoes.map((secao) => (
          <div key={secao.titulo}>
            <p className="px-3 pb-2 text-[11px] font-medium tracking-[0.14em] text-white/55 uppercase">{secao.titulo}</p>
            <ul className="space-y-0.5">
              {secao.itens.map((item) => {
                const Icone = item.icone
                if (!item.disponivel) {
                  return (
                    <li key={item.caminho}>
                      <span
                        aria-disabled="true"
                        className="flex h-10 cursor-default items-center gap-3 rounded-lg px-3 text-sm text-white/40"
                        title="Disponível numa próxima etapa"
                      >
                        <Icone className="size-[18px]" aria-hidden />
                        {item.rotulo}
                        <span className="ml-auto rounded-full border border-white/15 px-1.5 py-px text-[10px] tracking-wide text-white/45">
                          em breve
                        </span>
                      </span>
                    </li>
                  )
                }
                return (
                  <li key={item.caminho}>
                    <NavLink
                      to={item.caminho}
                      onClick={aoNavegar}
                      className={({ isActive }) =>
                        cn(
                          'relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-roxo-claro focus-visible:outline-none',
                          isActive
                            ? 'bg-white/[0.09] text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-roxo'
                            : 'text-white/72 hover:bg-white/[0.06] hover:text-white',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icone className={cn('size-[18px]', isActive && 'text-roxo-claro')} aria-hidden />
                          {item.rotulo}
                          {item.contador === 'alertas' && <ContadorAlertas />}
                        </>
                      )}
                    </NavLink>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 border-t border-white/10 px-3 py-4 text-[11px] leading-snug text-white/55">
        <SeloOds9 className="size-8" />
        <span>Alinhado à ODS 9: indústria, inovação e infraestrutura</span>
      </div>
    </nav>
  )
}

/**
 * Alertas abertos ao lado do item "Alertas". Preenchimento com texto escuro (como os selos de estado):
 * crítico se houver algum crítico aberto, senão atenção. Zero alertas = nada (sem selo "0").
 */
function ContadorAlertas() {
  const abertos = useAlertasAbertos()
  const dados = abertos.data
  if (!dados || dados.paginacao.total === 0) return null
  const critico = dados.alertas.some((a) => a.severidade === 'critico')
  return (
    <span
      className={cn(
        'ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums',
        critico ? 'bg-status-critico text-status-critico-texto' : 'bg-status-atencao text-status-atencao-texto',
      )}
    >
      {dados.paginacao.total}
      <span className="sr-only"> {dados.paginacao.total === 1 ? 'alerta aberto' : 'alertas abertos'}</span>
    </span>
  )
}

/**
 * Contexto da sessão no cabeçalho. Etapa 24: decidido pelo PAPEL. O superadmin está na administração
 * institucional (ele não tem acesso aos dados das organizações; não é "todas as organizações").
 */
function ContextoOrganizacao({ usuario }: { usuario: Usuario }) {
  const institucional = usuario.papel === 'superadmin'
  return (
    <div className="hidden min-w-0 items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] py-1.5 pr-3.5 pl-2.5 text-sm text-white/85 sm:flex">
      {institucional ? <Landmark className="size-4 shrink-0 text-roxo-claro" aria-hidden /> : <Building2 className="size-4 shrink-0 text-white/60" aria-hidden />}
      <span className="truncate">{institucional ? 'Administração institucional' : usuario.organizacao?.nome}</span>
    </div>
  )
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/)
  const primeira = partes[0]?.[0] ?? ''
  const ultima = partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : ''
  return (primeira + ultima).toUpperCase()
}

function MenuUsuario({ usuario }: { usuario: Usuario }) {
  const sair = useSair()
  const navigate = useNavigate()

  function encerrar() {
    sair.mutate(undefined, {
      onSuccess: () => {
        toast('Sessão encerrada.', { description: 'Até a próxima.' })
        navigate('/login', { replace: true })
      },
      onError: () => toast.error('Não foi possível sair agora. Tente novamente.'),
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-3 rounded-full py-1 pr-2 pl-1 text-left transition-colors hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-roxo-claro focus-visible:outline-none sm:pr-3"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-verde-700 text-[13px] font-semibold text-white ring-2 ring-white/10">
            {iniciais(usuario.name)}
          </span>
          <span className="hidden leading-tight sm:block">
            <span className="block max-w-[180px] truncate text-sm font-medium text-white">{usuario.name}</span>
            <span className="block text-xs text-white/60">{ROTULO_PAPEL[usuario.papel]}</span>
          </span>
          <ChevronDown className="hidden size-4 text-white/50 sm:block" aria-hidden />
          <span className="sr-only">Menu do usuário</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-56">
        {/* Nome, e-mail e organização já aparecem no cabeçalho. Só abaixo de `sm`, onde o nome some do botão,
            uma linha curta mantém a identificação de quem está logado. */}
        <DropdownMenuLabel className="truncate px-2 py-2 text-sm font-medium text-foreground sm:hidden">{usuario.name}</DropdownMenuLabel>
        <DropdownMenuSeparator className="sm:hidden" />
        <DropdownMenuItem onSelect={() => navigate('/minha-senha')} className="cursor-pointer gap-2.5 py-2">
          <KeyRound className="size-4" />
          Alterar minha senha
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Neutro em repouso; no hover/foco (o Radix move o foco com o ponteiro) fica vermelho, texto e ícone. */}
        <DropdownMenuItem
          onSelect={encerrar}
          disabled={sair.isPending}
          className="cursor-pointer gap-2.5 py-2 focus:bg-destructive/10 focus:text-destructive focus:**:text-destructive! dark:focus:bg-destructive/20"
        >
          <LogOut className="size-4" />
          {sair.isPending ? 'Saindo…' : 'Sair'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
