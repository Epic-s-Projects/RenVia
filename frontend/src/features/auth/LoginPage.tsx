import { useEffect, useId, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { AlertCircle, ArrowRight, Eye, EyeOff, Gauge, Layers, ShieldCheck, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { ErroApi, ErroConexao } from '@/api/cliente'
import { Assinatura, SeloOds9, Simbolo } from '@/components/marca/Marca'
import { SeletorDeTema } from '@/components/tema/SeletorDeTema'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useTituloPagina } from '@/lib/titulo'
import { destinoAposLogin } from './retorno'
import { useEntrar, useSessao } from './sessao'

type ErrosCampo = { email?: string; password?: string }

/** Traduz a falha do login em mensagem. Decide por status/código, nunca pelo texto (contrato §3). */
function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ErroApi) {
    switch (erro.codigo) {
      case 'credenciais_invalidas':
        return 'E-mail ou senha inválidos.'
      case 'limite_excedido':
        return 'Muitas tentativas de login.'
      case 'acesso_negado':
        // Login vindo de origem fora de SANCTUM_STATEFUL_DOMAINS: a mensagem do servidor explica.
        return erro.message
      case 'csrf_invalido':
        return 'A verificação de segurança expirou. Recarregue a página e tente de novo.'
      case 'validacao_falhou':
        return 'Confira os campos destacados.'
    }
    return `O servidor recusou o login (${erro.status}).`
  }
  if (erro instanceof ErroConexao) {
    return 'Não foi possível conectar ao servidor do RenVia. Verifique se a API está em execução.'
  }
  return 'Erro inesperado ao entrar.'
}

export function LoginPage() {
  useTituloPagina('Entrar')
  const sessao = useSessao()
  const entrar = useEntrar()
  const navigate = useNavigate()
  const location = useLocation()
  const idErro = useId()

  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [errosCampo, setErrosCampo] = useState<ErrosCampo>({})
  const [aguardar, setAguardar] = useState(0)

  // O destino depende de QUEM entrou (papel, senha pendente, mesma conta que a sessão que expirou), então
  // só se calcula com o usuário em mãos: `destinoAposLogin` em retorno.ts. O `state` vem do histórico.
  const estadoDeRetorno: unknown = location.state

  // Contagem regressiva do Retry-After (429).
  useEffect(() => {
    if (aguardar <= 0) return
    const t = window.setTimeout(() => setAguardar((s) => s - 1), 1000)
    return () => window.clearTimeout(t)
  }, [aguardar])

  // Já há sessão (recarregou a página de login, ou voltou pelo histórico): segue para o painel.
  if (sessao.data && !entrar.isPending) return <Navigate to={destinoAposLogin(sessao.data, estadoDeRetorno)} replace />

  function validar(): ErrosCampo {
    const erros: ErrosCampo = {}
    if (!email.trim()) erros.email = 'Informe o e-mail.'
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) erros.email = 'Informe um e-mail válido.'
    if (!senha) erros.password = 'Informe a senha.'
    return erros
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (entrar.isPending || aguardar > 0) return
    const erros = validar()
    setErrosCampo(erros)
    if (erros.email || erros.password) return

    entrar.mutate(
      { email: email.trim(), password: senha },
      {
        onSuccess: (usuario) => {
          toast.success(`Olá, ${usuario.name}.`, { description: 'Sessão iniciada.' })
          navigate(destinoAposLogin(usuario, estadoDeRetorno), { replace: true })
        },
        onError: (erro) => {
          if (erro instanceof ErroApi && erro.status === 422) {
            setErrosCampo({
              email: erro.errosDoCampo('email')[0],
              password: erro.errosDoCampo('password')[0],
            })
          }
          if (erro instanceof ErroApi && erro.status === 429) setAguardar(erro.retryAfter ?? 60)
          if (erro instanceof ErroApi && erro.codigo === 'credenciais_invalidas') setSenha('')
        },
      },
    )
  }

  const erroGeral = entrar.isError ? mensagemDeErro(entrar.error) : null
  const hostErrado = window.location.hostname === '127.0.0.1'

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* ── Coluna da marca ─────────────────────────────────────────────── */}
      <aside className="relative isolate flex flex-col overflow-hidden bg-cromo px-6 py-6 text-white sm:px-10 lg:min-h-dvh lg:px-12 lg:py-10 dark:lg:border-r dark:lg:border-border">
        <Simbolo
          decorativo
          className="pointer-events-none absolute -right-28 -bottom-40 -z-10 h-[620px] opacity-[0.045] lg:h-[760px]"
        />
        <Assinatura className="h-8 self-start lg:h-11" />

        <div className="mt-5 max-w-md lg:mt-auto lg:mb-auto">
          <p className="hidden text-xs font-medium tracking-[0.18em] text-roxo-claro uppercase sm:block">Telemetria de resíduos</p>
          <h2 className="text-2xl leading-tight font-semibold sm:mt-3 text-balance text-white sm:text-3xl lg:text-[40px] lg:leading-[1.1]">
            Cada ponto de descarte, medido e acompanhado.
          </h2>
          <p className="mt-4 hidden max-w-sm text-[15px] leading-relaxed text-white/72 lg:block">
            Sensores enviam a distância até o conteúdo; o RenVia calcula a ocupação, abre e encerra alertas e mostra
            onde agir primeiro.
          </p>

          <ul className="mt-8 hidden space-y-3.5 text-sm text-white/80 lg:block">
            <li className="flex items-center gap-3">
              <Gauge className="size-4 text-roxo-claro" aria-hidden />
              Ocupação calculada a partir do sensor ultrassônico
            </li>
            <li className="flex items-center gap-3">
              <TriangleAlert className="size-4 text-roxo-claro" aria-hidden />
              Alertas de atenção e crítico, com histerese
            </li>
            <li className="flex items-center gap-3">
              <Layers className="size-4 text-roxo-claro" aria-hidden />
              Dispositivos reais e simulados, sempre identificados
            </li>
          </ul>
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

      {/* ── Formulário ──────────────────────────────────────────────────── */}
      <main className="relative flex items-start justify-center px-4 py-10 sm:items-center sm:px-8">
        <SeletorDeTema sobre="conteudo" className="absolute top-4 right-4" />
        <form noValidate onSubmit={enviar} className="w-full max-w-[380px] animate-entrada" aria-describedby={erroGeral ? idErro : undefined}>
          <h1 className="text-[32px] leading-none font-semibold text-forte">Entrar</h1>
          <p className="mt-2 text-sm text-muted-foreground">Acesse o painel da sua organização.</p>

          {hostErrado && (
            <div className="mt-6 flex gap-2.5 rounded-lg border border-status-atencao bg-status-atencao/15 p-3 text-sm text-atencao-fg">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Esta página está em <strong>127.0.0.1</strong>. O login só funciona em{' '}
                <a className="font-semibold underline" href={window.location.href.replace('127.0.0.1', 'localhost')}>
                  localhost
                </a>
                .
              </span>
            </div>
          )}

          <div className="mt-8 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={errosCampo.email ? true : undefined}
                aria-describedby={errosCampo.email ? 'email-erro' : undefined}
                className="h-11 bg-campo px-3 text-[15px]"
                placeholder="voce@organizacao.com.br"
              />
              {errosCampo.email && (
                <p id="email-erro" className="text-[13px] text-destructive">
                  {errosCampo.email}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="senha">Senha</Label>
              <div className="relative">
                <Input
                  id="senha"
                  type={mostrarSenha ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  aria-invalid={errosCampo.password ? true : undefined}
                  aria-describedby={errosCampo.password ? 'senha-erro' : undefined}
                  className="h-11 bg-campo pr-11 pl-3 text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setMostrarSenha((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-forte focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={mostrarSenha}
                >
                  {mostrarSenha ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errosCampo.password && (
                <p id="senha-erro" className="text-[13px] text-destructive">
                  {errosCampo.password}
                </p>
              )}
            </div>
          </div>

          <div aria-live="polite">
            {erroGeral && (
              <div
                id={idErro}
                role="alert"
                className="mt-6 flex gap-2.5 rounded-lg border border-destructive/25 bg-destructive/[0.06] p-3 text-sm text-destructive animate-entrada"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {erroGeral}
                  {aguardar > 0 && <> Tente novamente em <strong className="tabular-nums">{aguardar} s</strong>.</>}
                </span>
              </div>
            )}
          </div>

          <Button
            type="submit"
            variant="cta"
            disabled={entrar.isPending || aguardar > 0}
            className={cn('mt-6 h-11 w-full text-[15px]', entrar.isPending && 'cursor-progress')}
          >
            {entrar.isPending ? 'Entrando…' : 'Entrar'}
            {!entrar.isPending && <ArrowRight className="size-4 transition-transform group-hover/button:translate-x-0.5" />}
          </Button>

          <div className="mt-8 flex gap-3 rounded-lg bg-tinta/70 p-3.5 text-[13px] leading-relaxed text-marca-suave">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <span className="font-medium text-forte">Esqueceu a senha?</span> Entre em contato com o administrador
              da sua organização. Não há cadastro público nem recuperação por e-mail.
            </p>
          </div>
        </form>
      </main>
    </div>
  )
}
