import { Suspense, lazy, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Info, Lock, MapPin, MapPinOff } from 'lucide-react'
import { toast } from 'sonner'
import { camposSemLugar, descreverErro, erroDoCampo } from '@/api/erros'
import type { LixeiraDetalhe } from '@/api/tipos'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Recolhivel } from '@/components/formulario/Recolhivel'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { textoDe } from '@/features/mapa/coordenadas'
import { type Coordenadas, formatarCoordenadas, ehSentinelaSemLocalizacao } from '@/features/mapa/localizacao'
import { proximoCodigo } from './codigoSugerido'
import { useAtualizarLixeira, useCriarLixeira } from './consulta'
import { descreverIntervalo, descreverSegundos, minutosParaSegundos, segundosParaMinutos } from './intervalo'
import {
  type GeometriaTexto,
  type IdModelo,
  MODELOS_PREDEFINIDOS,
  ROTULO_PERSONALIZADO,
  geometriaDoModelo,
  modeloDe,
  modeloPorId,
  rotuloDoModelo,
} from './modelos'
import { VALORES_PADRAO, type ValoresLixeira, corpoDaEdicao, corpoDaLixeira, validarLixeira, valoresDe } from './validacao'

/**
 * O seletor de localização (Leaflet) só é BAIXADO quando a pessoa entra no painel do mapa: abrir "Nova
 * lixeira" ou deixar a localização para depois nunca o carrega. Nada aqui importa o Leaflet de forma
 * estática (só o tipo, apagado na compilação) e o seletor não importa este formulário: sem ciclo.
 */
const SeletorLocalizacao = lazy(() => import('@/features/mapa/SeletorLocalizacao').then((m) => ({ default: m.SeletorLocalizacao })))

const CAMPOS = [
  'codigo', 'descricao', 'latitude', 'longitude', 'altura_util_mm', 'zona_morta_mm', 'volume_util_l',
  'limiar_atencao', 'limiar_critico', 'histerese_pct', 'intervalo_envio_s',
] as const

const CAMPOS_AVANCADOS = ['limiar_atencao', 'limiar_critico', 'histerese_pct', 'intervalo_envio_s'] as const
const CAMPOS_GEOMETRIA = ['altura_util_mm', 'zona_morta_mm', 'volume_util_l'] as const

/**
 * Texto da geometria travada. É a explicação do 409 `geometria_com_leituras`, mostrada ANTES (campos
 * desabilitados), não depois do erro, e diz o CAMINHO, não só o impedimento. Não há tela, rota nem
 * mecanismo de recalibração no RenVia: de propósito.
 */
export function TextoGeometriaTravada() {
  return (
    <div className="flex gap-2.5 rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 p-3 text-[13px] leading-relaxed text-atencao-fg">
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="space-y-1.5">
        <p>
          <strong>A geometria está bloqueada</strong> porque esta lixeira já tem leituras: a ocupação gravada em cada uma foi calculada com ela, e mudá-la deixaria o histórico (gráficos e alertas)
          inconsistente.
        </p>
        <p>
          Para recalibrar, as leituras anteriores precisam ser removidas por quem administra o banco: é um procedimento excepcional, e o RenVia não tem tela nem rota para isso, de propósito. Limiares,
          histerese, intervalo de envio e volume podem ser alterados e valem daqui para frente.
        </p>
      </div>
    </div>
  )
}

export function FormularioLixeira({
  aberto,
  aoFechar,
  lixeira,
  codigosExistentes,
}: {
  aberto: boolean
  aoFechar: () => void
  lixeira?: LixeiraDetalhe
  /** Códigos já cadastrados, da lista carregada, só para SUGERIR o próximo (nunca reserva). Omitido = sem sugestão. */
  codigosExistentes?: readonly string[]
}) {
  // O mapa é um PAINEL dentro deste mesmo Dialog (nunca um segundo diálogo). O estado vive aqui, no
  // nível do Dialog, porque o Escape e o clique fora são tratados por ele.
  const [painelAberto, setPainelAberto] = useState(false)
  const noPainel = aberto && painelAberto
  const fechar = () => {
    setPainelAberto(false)
    aoFechar()
  }
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent
        // Mais largo no painel do mapa (o formulário fica em max-w-2xl): o mapa ganha espaço para interagir.
        className={noPainel ? 'max-w-3xl' : 'max-w-2xl'}
        // No painel do mapa, Escape e clique fora SÓ saem do painel (ou nada): nunca fecham o cadastro inteiro.
        // O fechamento do cadastro é explícito: "Cancelar" ou o botão de fechar.
        onEscapeKeyDown={(e) => {
          if (!noPainel) return
          e.preventDefault()
          setPainelAberto(false)
        }}
        onInteractOutside={(e) => noPainel && e.preventDefault()}
      >
        {aberto && <Corpo lixeira={lixeira} aoFechar={fechar} codigosExistentes={codigosExistentes} painelAberto={noPainel} definirPainelAberto={setPainelAberto} />}
      </DialogContent>
    </Dialog>
  )
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{titulo}</legend>
      {children}
    </fieldset>
  )
}

function Nota({ children, destaque = false }: { children: ReactNode; destaque?: boolean }) {
  return (
    <p
      className={`flex gap-2 rounded-lg px-3 py-2.5 text-[13px] leading-relaxed ${destaque ? 'border border-l-4 border-status-atencao bg-status-atencao/20 text-atencao-fg' : 'bg-tinta/70 text-marca-suave'}`}
    >
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}

type ModoLocalizacao = 'depois' | 'agora'

const decimais = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 6, maximumFractionDigits: 6 })

/**
 * Localização na CRIAÇÃO: exatamente duas opções. "Definir depois" (padrão) não mostra mapa nem campos e
 * envia (0, 0); "Definir agora" leva ao painel do mapa e, confirmada a escolha, mostra o resumo. O ponto
 * fica só no estado do formulário até "Criar lixeira" (nada é gravado antes).
 */
function SecaoLocalizacaoNova({
  modo,
  aoMudarModo,
  localizacao,
  erro,
  aoAbrirMapa,
  refRadioAgora,
  refBotaoMapa,
}: {
  modo: ModoLocalizacao
  aoMudarModo: (m: ModoLocalizacao) => void
  localizacao: Coordenadas | null
  erro?: string
  aoAbrirMapa: () => void
  refRadioAgora: React.RefObject<HTMLInputElement | null>
  refBotaoMapa: React.RefObject<HTMLButtonElement | null>
}) {
  const opcao = (valor: ModoLocalizacao, titulo: string, texto: string, ref?: React.RefObject<HTMLInputElement | null>) => (
    <label
      className={`flex cursor-pointer gap-3 rounded-lg border px-3.5 py-3 text-[13px] leading-relaxed transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
        modo === valor ? 'border-solido bg-tinta/70' : 'border-border bg-card hover:bg-tinta/40'
      }`}
    >
      <input ref={ref} type="radio" name="localizacao-da-lixeira" value={valor} checked={modo === valor} onChange={() => aoMudarModo(valor)} className="mt-0.5 size-4 shrink-0 accent-solido" />
      <span>
        <span className="block font-medium text-forte">{titulo}</span>
        <span className="block text-muted-foreground">{texto}</span>
      </span>
    </label>
  )

  return (
    <Secao titulo="Localização">
      <div className="grid gap-2.5 sm:grid-cols-2">
        {opcao('depois', 'Definir depois', 'Você pode cadastrar a lixeira agora e definir sua posição no mapa depois.')}
        {opcao('agora', 'Definir agora', 'Escolha o ponto no mapa ou digite as coordenadas.', refRadioAgora)}
      </div>

      <div aria-live="polite" className="text-[13px] leading-relaxed">
        {modo === 'depois' ? (
          <div className="flex gap-2.5 text-muted-foreground">
            <MapPinOff className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <strong className="font-medium text-forte">Localização não definida.</strong> A lixeira será criada sem localização e aparecerá em &ldquo;Lixeiras sem localização&rdquo; até você definir o ponto
              no mapa. Isso não impede o recebimento de leituras.
            </p>
          </div>
        ) : localizacao ? (
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
            <div className="flex gap-2.5">
              <MapPin className="mt-0.5 size-4 shrink-0 text-roxo-texto" aria-hidden />
              <div>
                <p className="font-medium text-forte">Localização definida</p>
                <p className="tabular-nums text-muted-foreground">Latitude: {decimais(localizacao.latitude)}</p>
                <p className="tabular-nums text-muted-foreground">Longitude: {decimais(localizacao.longitude)}</p>
              </div>
            </div>
            <Button ref={refBotaoMapa} type="button" variant="outline" size="sm" onClick={aoAbrirMapa}>
              Alterar localização
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border px-4 py-3">
            <p className="text-muted-foreground">
              <strong className="font-medium text-forte">Ponto pendente.</strong> Escolha a localização no mapa ou selecione &ldquo;Definir depois&rdquo;.
            </p>
            <Button ref={refBotaoMapa} type="button" variant="outline" size="sm" onClick={aoAbrirMapa}>
              Escolher no mapa
            </Button>
          </div>
        )}
      </div>
      {erro && <p className="text-[13px] text-destructive">{erro}</p>}
    </Secao>
  )
}

const geometriaDe = (v: ValoresLixeira): GeometriaTexto => ({ altura_util_mm: v.altura_util_mm, zona_morta_mm: v.zona_morta_mm, volume_util_l: v.volume_util_l })

/** Etapa 24: só o admin chega aqui; a organização é sempre a dele (nunca vai no corpo). */
function Corpo({
  lixeira,
  aoFechar,
  codigosExistentes,
  painelAberto,
  definirPainelAberto,
}: {
  lixeira?: LixeiraDetalhe
  aoFechar: () => void
  codigosExistentes?: readonly string[]
  painelAberto: boolean
  definirPainelAberto: (aberto: boolean) => void
}) {
  const edicao = lixeira !== undefined
  const criar = useCriarLixeira()
  const atualizar = useAtualizarLixeira(lixeira?.id ?? 0)
  const acao = edicao ? atualizar : criar

  // Edição: os valores ATUAIS da lixeira, nunca os padrões (limiares, intervalo, coordenadas e geometria
  // personalizados são preservados). Criação: padrões do contrato + código sugerido.
  const inicial: ValoresLixeira = lixeira ? valoresDe(lixeira) : VALORES_PADRAO
  // Calculada UMA vez, ao abrir: a lista pode mudar depois (atualização a cada 30 s) e o campo já é da pessoa.
  const [sugestao] = useState(() => (!edicao && codigosExistentes ? proximoCodigo(codigosExistentes) : null))
  const [v, setV] = useState<ValoresLixeira>(() => (lixeira ? valoresDe(lixeira) : { ...VALORES_PADRAO, codigo: sugestao ?? '' }))
  // Criação: o modelo começa SEM escolha (nada é decidido em silêncio). Edição: o que a geometria atual for.
  const [modelo, setModelo] = useState<IdModelo | ''>(() => (lixeira ? modeloDe(geometriaDe(valoresDe(lixeira))) : ''))
  const [minutos, setMinutos] = useState(() => segundosParaMinutos(inicial.intervalo_envio_s))
  const [avancadoAberto, setAvancadoAberto] = useState(false)
  const [locais, setLocais] = useState<Record<string, string>>({})
  const [avisoTroca, setAvisoTroca] = useState<string | null>(null)
  const [bloqueioConfirmado, setBloqueioConfirmado] = useState(false)
  const [falhouConexao, setFalhouConexao] = useState(false)
  // Localização na criação. `localizacao` é o último ponto CONFIRMADO no mapa (nunca um rascunho) e só é
  // enviado com o modo "agora"; com "depois" vai (0, 0), mesmo que um ponto antigo tenha ficado guardado.
  const [modoLocalizacao, setModoLocalizacao] = useState<ModoLocalizacao>('depois')
  const [localizacao, setLocalizacao] = useState<Coordenadas | null>(null)
  const radioAgora = useRef<HTMLInputElement>(null)
  const botaoMapa = useRef<HTMLButtonElement>(null)
  const abertoPor = useRef<'radio' | 'botao'>('botao')
  const estavaNoPainel = useRef(false)

  // Ao voltar do mapa, o foco volta ao controle que o abriu (o painel o tirou da tela).
  useEffect(() => {
    if (painelAberto) {
      estavaNoPainel.current = true
      return
    }
    if (!estavaNoPainel.current) return
    estavaNoPainel.current = false
    ;(abertoPor.current === 'radio' ? radioAgora : botaoMapa).current?.focus()
  }, [painelAberto])

  const limparErroLocalizacao = () =>
    setLocais((a) => {
      if (!('localizacao' in a)) return a
      const resto = { ...a }
      delete resto.localizacao
      return resto
    })
  function abrirMapa(origem: 'radio' | 'botao') {
    abertoPor.current = origem
    definirPainelAberto(true)
  }
  function mudarModoLocalizacao(novo: ModoLocalizacao) {
    setModoLocalizacao(novo)
    limparErroLocalizacao()
    if (novo === 'agora' && !localizacao) abrirMapa('radio')
  }
  /** Medidas personalizadas, guardadas ao trocar para um modelo: escolher "Personalizado" de novo as devolve. */
  const personalizadas = useRef<GeometriaTexto | null>(null)

  const definir = (campo: keyof ValoresLixeira, valor: string) => setV((a) => ({ ...a, [campo]: valor }))

  // Geometria travada quando há leituras (a tela de detalhe já mostra `ultima_leitura`; sem ela, não há
  // leituras) ou depois que o servidor disse 409. Nunca se tenta de novo contra o bloqueio.
  const geometriaTravada = lixeira?.ultima_leitura != null || bloqueioConfirmado
  const predefinido = modelo !== '' && modelo !== 'personalizado' ? modeloPorId(modelo) : undefined
  const mostrarCamposGeometria = modelo === 'personalizado' || geometriaTravada

  function escolherModelo(novo: IdModelo | '') {
    if (novo === modelo) return
    setAvisoTroca(null)
    const atual = geometriaDe(v)
    if (modelo === 'personalizado') personalizadas.current = atual

    if (novo === '') {
      setModelo('')
      return
    }
    if (novo === 'personalizado') {
      // Recupera as medidas personalizadas guardadas; senão parte das atuais (do modelo escolhido, ou vazio).
      const base = personalizadas.current ?? (modelo === '' ? { altura_util_mm: '', zona_morta_mm: VALORES_PADRAO.zona_morta_mm, volume_util_l: '' } : atual)
      setV((a) => ({ ...a, ...base }))
      setModelo('personalizado')
      return
    }
    const escolhido = modeloPorId(novo)!
    const perdeu = modelo === 'personalizado' && modeloDe(atual) === 'personalizado' && (atual.altura_util_mm.trim() !== '' || atual.volume_util_l.trim() !== '')
    setV((a) => ({ ...a, ...geometriaDoModelo(escolhido) }))
    setModelo(novo)
    if (perdeu) setAvisoTroca(`As medidas personalizadas foram guardadas e substituídas pelas do modelo ${escolhido.nome}. Escolha "Personalizado" para recuperá-las.`)
  }

  function aoDigitarMinutos(texto: string) {
    setMinutos(texto)
    // Inválido vira '' no estado: a validação mostra o erro e nada sai para o servidor.
    definir('intervalo_envio_s', minutosParaSegundos(texto) ?? '')
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (acao.isPending) return
    const problemas: Record<string, string> = { ...validarLixeira(v) }
    // A localização não se edita aqui (sem campos): nada a mostrar nem a bloquear.
    delete problemas.latitude
    delete problemas.longitude
    if (!edicao && modelo === '') {
      problemas.modelo = 'Escolha o modelo do recipiente.'
      for (const campo of CAMPOS_GEOMETRIA) delete problemas[campo]
    }
    if (!edicao && modoLocalizacao === 'agora' && !localizacao) problemas.localizacao = 'Escolha o ponto no mapa ou selecione “Definir depois”.'
    setLocais(problemas)
    if (Object.keys(problemas).length > 0) {
      if (CAMPOS_AVANCADOS.some((c) => problemas[c])) setAvancadoAberto(true)
      return
    }

    // Falha de conexão: a operação pode ter sido concluída. Se a próxima tentativa der 422 de código
    // repetido, a tela explica que é provável que a lixeira já exista (ver a dica do código).
    const aoFalhar = (e: unknown) => {
      const d = descreverErro(e)
      if (d.classe === 'conexao') setFalhouConexao(true)
      if (d.codigo === 'geometria_com_leituras') {
        // O servidor é a garantia e disse que há leituras: trava e volta a geometria (altura, zona morta e
        // volume: o modelo escolhido era um conjunto só) ao que está gravado, para a próxima tentativa não
        // repetir o pedido recusado. Tudo o mais que foi digitado (descrição, limiares...) fica como está.
        setBloqueioConfirmado(true)
        setV((a) => ({ ...a, ...geometriaDe(inicial) }))
        setModelo(modeloDe(geometriaDe(inicial)))
      }
    }

    if (lixeira) {
      const corpo = corpoDaEdicao(inicial, v)
      if (Object.keys(corpo).length === 0) return aoFechar()
      atualizar.mutate(corpo, {
        onSuccess: () => {
          toast.success('Lixeira atualizada.', { description: 'Mudanças em limiares, histerese e intervalo valem para as próximas leituras.' })
          aoFechar()
        },
        onError: aoFalhar,
      })
      return
    }
    criar.mutate(
      // Sem organizacao_id: é sempre a do admin logado (Etapa 24). A localização vem do MODO escolhido no
      // envio: "agora" com ponto confirmado leva esse ponto; "depois" leva (0, 0), a sentinela, nunca um
      // ponto antigo.
      corpoDaLixeira(
        modoLocalizacao === 'agora' && localizacao
          ? { ...v, latitude: textoDe(localizacao.latitude), longitude: textoDe(localizacao.longitude) }
          : { ...v, latitude: '0', longitude: '0' },
      ),
      {
        onSuccess: () => {
          toast.success('Lixeira criada.', { description: 'Falta instalar um dispositivo para ela começar a receber leituras.' })
          aoFechar()
        },
        onError: aoFalhar,
      },
    )
  }

  const erro = (campo: string) => locais[campo] ?? erroDoCampo(acao.erro, campo)
  const temErroAvancado = CAMPOS_AVANCADOS.some((c) => erro(c))
  const errosGeometriaOcultos = mostrarCamposGeometria ? [] : CAMPOS_GEOMETRIA.map((c) => erro(c)).filter((m): m is string => Boolean(m))

  const campoTexto = (
    campo: keyof ValoresLixeira,
    rotulo: string,
    extra: { dica?: string; max?: number; modo?: 'numeric' | 'decimal'; travado?: boolean; autoFocus?: boolean; sufixo?: string; placeholder?: string } = {},
  ) => (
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
            placeholder={extra.placeholder}
            className={`h-10 bg-campo tabular-nums ${extra.sufixo ? 'pr-11' : ''}`}
          />
          {extra.sufixo && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">{extra.sufixo}</span>}
        </div>
      )}
    </Campo>
  )

  // Código repetido logo depois de uma falha de conexão: provavelmente a lixeira JÁ foi criada.
  const codigoRepetidoAposFalha = falhouConexao && !edicao && Boolean(erroDoCampo(acao.erro, 'codigo'))
  const dicaCodigo = codigoRepetidoAposFalha
    ? 'Atenção: a tentativa anterior terminou em falha de conexão e pode ter sido concluída. Confira a lista de lixeiras antes de mudar o código.'
    : sugestao && v.codigo === sugestao
      ? 'Sugestão a partir da lista atual (não é reserva: se outra pessoa usar o mesmo código antes, o sistema avisa). Único na organização.'
      : 'Único na organização. Ex.: REN-021.'

  const semLocalizacao = !lixeira || ehSentinelaSemLocalizacao({ latitude: lixeira.latitude, longitude: lixeira.longitude })

  return (
    <>
    {/* O formulário continua MONTADO (só escondido) enquanto o painel do mapa está aberto: nenhum campo,
        modelo, valor personalizado, limiar ou erro é reiniciado. */}
    <form onSubmit={enviar} noValidate hidden={painelAberto} className={painelAberto ? 'hidden' : 'flex min-h-0 flex-col'}>
      <DialogHeader>
        <DialogTitle>{edicao ? `Editar ${lixeira.codigo}` : 'Nova lixeira'}</DialogTitle>
        <DialogDescription>
          {edicao
            ? 'A organização da lixeira não muda. Para trocar o dispositivo, use a instalação.'
            : 'Informe o código, a descrição e o modelo do recipiente. O resto já vem com valores iniciais, que você pode rever em Configurações avançadas.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-5">
        <AvisoDeErro erro={acao.erro} extras={camposSemLugar(acao.erro, CAMPOS)} />

        <Secao titulo="Identificação">
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            {campoTexto('codigo', 'Código', { max: 32, dica: dicaCodigo, autoFocus: edicao || !sugestao })}
            {campoTexto('descricao', 'Descrição', { max: 120, placeholder: 'Lixeira do corredor — Bloco A', autoFocus: !edicao && Boolean(sugestao) })}
          </div>
        </Secao>

        <Secao titulo="Recipiente">
          {geometriaTravada && <TextoGeometriaTravada />}
          <Campo
            rotulo="Modelo do recipiente"
            obrigatorio
            erro={erro('modelo')}
            dica="Os modelos são configurações de referência adotadas neste projeto (as mesmas do simulador), não medidas padrão de mercado para recipientes de 10, 30 ou 50 litros."
          >
            {(p) => (
              <SelectNativo {...p} value={modelo} disabled={geometriaTravada} onChange={(e) => escolherModelo(e.target.value as IdModelo | '')}>
                {!edicao && <option value="">Selecione o modelo…</option>}
                {MODELOS_PREDEFINIDOS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {rotuloDoModelo(m)}
                  </option>
                ))}
                <option value="personalizado">{ROTULO_PERSONALIZADO}</option>
              </SelectNativo>
            )}
          </Campo>

          {avisoTroca && (
            <p role="status" className="text-[13px] leading-relaxed text-atencao-fg">
              {avisoTroca}
            </p>
          )}

          {predefinido && !mostrarCamposGeometria && (
            <dl aria-live="polite" aria-label={`Medidas do modelo ${predefinido.nome}`} className="grid grid-cols-3 gap-3 rounded-lg border border-border bg-card px-4 py-3 text-[13px]">
              <div>
                <dt className="text-muted-foreground">Altura útil</dt>
                <dd className="font-medium text-forte tabular-nums">{predefinido.alturaUtilMm} mm</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Zona morta</dt>
                <dd className="font-medium text-forte tabular-nums">{predefinido.zonaMortaMm} mm</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Volume</dt>
                <dd className="font-medium text-forte tabular-nums">{predefinido.litros} L</dd>
              </div>
            </dl>
          )}

          {mostrarCamposGeometria && (
            <div className="grid gap-4 sm:grid-cols-3">
              {campoTexto('altura_util_mm', 'Altura útil', { modo: 'numeric', sufixo: 'mm', travado: geometriaTravada, dica: 'Do sensor ao fundo da lixeira vazia.' })}
              {campoTexto('zona_morta_mm', 'Zona morta', { modo: 'numeric', sufixo: 'mm', travado: geometriaTravada, dica: 'Faixa perto do sensor onde ele não mede bem.' })}
              {campoTexto('volume_util_l', 'Volume útil', { modo: 'decimal', sufixo: 'L' })}
            </div>
          )}

          {errosGeometriaOcultos.length > 0 && (
            <ul className="list-disc pl-5 text-[13px] text-destructive">
              {errosGeometriaOcultos.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}

          {modelo !== '' && modelo !== 'personalizado' && !geometriaTravada && (
            <Nota>As dimensões precisam corresponder ao recipiente e à posição do sensor. Confirme as medidas antes de receber as primeiras leituras.</Nota>
          )}
          {/* Personalizado: UM aviso só (conferir as medidas + bloqueio depois das leituras). O bloqueio não some: evita o 409. */}
          {modelo === 'personalizado' && !geometriaTravada && (
            <Nota destaque>Confira as medidas do recipiente e a posição do sensor antes de receber leituras. Depois disso, a geometria ficará bloqueada para preservar o histórico.</Nota>
          )}
        </Secao>

        {!edicao && (
          <SecaoLocalizacaoNova
            modo={modoLocalizacao}
            aoMudarModo={mudarModoLocalizacao}
            localizacao={localizacao}
            erro={erro('localizacao') ?? erroDoCampo(acao.erro, 'latitude') ?? erroDoCampo(acao.erro, 'longitude')}
            aoAbrirMapa={() => abrirMapa('botao')}
            refRadioAgora={radioAgora}
            refBotaoMapa={botaoMapa}
          />
        )}
        {edicao && (
        <Secao titulo="Localização">
          {semLocalizacao ? (
            <div className="flex gap-2.5 text-[13px] leading-relaxed text-muted-foreground">
              <MapPinOff className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                <strong className="font-medium text-forte">Localização não definida.</strong> O ponto será definido depois, no mapa. Até lá a lixeira aparece em &ldquo;Lixeiras sem localização&rdquo;,
                e isso não impede o recebimento de leituras.
              </p>
            </div>
          ) : (
            <div className="flex gap-2.5 text-[13px] leading-relaxed text-muted-foreground">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                <strong className="font-medium text-forte">Localização definida:</strong> <span className="tabular-nums">{formatarCoordenadas({ latitude: lixeira.latitude, longitude: lixeira.longitude })}</span>. Para
                alterar, use o mapa; este formulário não a modifica.
              </p>
            </div>
          )}
        </Secao>
        )}

        <Recolhivel
          titulo="Configurações avançadas"
          resumo={`Alertas: atenção em ${v.limiar_atencao} %, crítico em ${v.limiar_critico} %, histerese ${v.histerese_pct} pts · envio a cada ${descreverIntervalo(v.intervalo_envio_s)}`}
          aberta={avancadoAberto}
          aoAlternar={setAvancadoAberto}
          forcarAberta={temErroAvancado}
        >
          {predefinido && !mostrarCamposGeometria && (
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              <strong className="font-medium text-forte">Geometria (definida pelo modelo {predefinido.nome}):</strong> altura útil {predefinido.alturaUtilMm} mm, zona morta {predefinido.zonaMortaMm} mm, volume{' '}
              {predefinido.litros} L. Para outras medidas, escolha &ldquo;Personalizado&rdquo; em Modelo do recipiente.
            </p>
          )}

          <Secao titulo="Alertas">
            <div className="grid gap-4 sm:grid-cols-3">
              {campoTexto('limiar_atencao', 'Atenção abre em', { modo: 'numeric', sufixo: '%' })}
              {campoTexto('limiar_critico', 'Crítico abre em', { modo: 'numeric', sufixo: '%' })}
              {campoTexto('histerese_pct', 'Histerese', { modo: 'numeric', sufixo: 'pts', dica: 'O alerta fecha abaixo do limiar menos a histerese.' })}
            </div>
          </Secao>

          <Secao titulo="Envio de leituras">
            <div className="sm:max-w-[280px]">
              <Campo
                rotulo="Intervalo de envio"
                obrigatorio
                erro={erro('intervalo_envio_s')}
                dica={`${v.intervalo_envio_s ? `= ${descreverSegundos(v.intervalo_envio_s)}. ` : ''}Frequência esperada de comunicação do dispositivo; a conectividade considera offline após 3× este tempo.`}
              >
                {(p) => (
                  <div className="relative">
                    <Input {...p} value={minutos} onChange={(e) => aoDigitarMinutos(e.target.value)} inputMode="decimal" className="h-10 bg-campo pr-14 tabular-nums" />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">min</span>
                  </div>
                )}
              </Campo>
            </div>
          </Secao>
        </Recolhivel>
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
    {painelAberto && (
      <Suspense fallback={<p role="status" className="px-6 py-12 text-center text-sm text-muted-foreground">Carregando o mapa…</p>}>
        <SeletorLocalizacao
          modo="selecao"
          inicial={localizacao}
          aoConfirmar={(c) => {
            setLocalizacao(c)
            setModoLocalizacao('agora')
            limparErroLocalizacao()
            definirPainelAberto(false)
          }}
          aoVoltar={() => definirPainelAberto(false)}
        />
      </Suspense>
    )}
    </>
  )
}
