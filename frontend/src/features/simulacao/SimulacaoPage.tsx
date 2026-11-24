import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, FlaskConical, Info, Send } from 'lucide-react'
import type { LixeiraSimulavel, LixeiraSimulavelDetalhe, OcupacaoOperacional, ResultadoDoEnvio, SituacaoAlertas } from '@/api/tipos'
import { CabecalhoPagina } from '@/components/dominio/admin'
import { ErroListaAdm, EsqueletoListaAdm } from '@/components/dominio/estadosLista'
import { SeloOrigem } from '@/components/dominio/indicadores'
import { Moldura } from '@/components/dominio/Moldura'
import { AvisoDeErro, Campo, SelectNativo } from '@/components/formulario/Campo'
import { Button } from '@/components/ui/button'
import { ExigePapel } from '@/features/auth/ExigePapel'
import { podeAdministrar } from '@/features/auth/permissoes'
import { formatarDataHora } from '@/lib/tempo'
import { useTituloPagina } from '@/lib/titulo'
import { ControleDeOcupacao } from './ControleDeOcupacao'
import { ocupacaoDe } from './ocupacao'
import { SituacaoDosAlertas } from './SituacaoDosAlertas'
import { useEnviarLeituraSimulada, useLixeiraSimulavel, useLixeirasSimulaveis } from './consulta'

export function SimulacaoPage() {
  return (
    <ExigePapel permite={podeAdministrar}>
      <Conteudo />
    </ExigePapel>
  )
}

function Conteudo() {
  useTituloPagina('Simulador manual')
  const lista = useLixeirasSimulaveis()

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Simulador manual"
        descricao="Envie uma leitura de um dispositivo SIMULADO e veja o dashboard reagir. A leitura passa pelas mesmas regras de qualquer dispositivo; o Laravel calcula a ocupação e decide o estado e os alertas. Cada leitura válida é avaliada na hora."
      />
      <div className="flex gap-3 rounded-lg border border-dashed border-marca-suave/40 bg-card px-4 py-3 text-[13px] leading-relaxed text-marca-media">
        <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          <strong className="font-semibold text-forte">Dados simulados.</strong> Estas leituras são acrescentadas ao histórico da lixeira escolhida como leituras de um dispositivo simulado e podem abrir ou fechar alertas. Nenhuma leitura existente é alterada.
        </p>
      </div>

      {lista.isPending ? (
        <EsqueletoListaAdm linhas={2} />
      ) : lista.isError ? (
        <ErroListaAdm erro={lista.error} aoTentar={() => void lista.refetch()} tentando={lista.isFetching} o="o simulador" />
      ) : lista.data.length === 0 ? (
        <Moldura
          icone={<FlaskConical className="size-7" />}
          titulo="Nenhuma lixeira disponível"
          texto="Não há lixeiras com dispositivos simulados ativos. Cadastre um dispositivo simulado e instale-o em uma lixeira para começar."
          acao={
            <Button asChild variant="outline">
              <Link to="/dispositivos">Ir para Dispositivos</Link>
            </Button>
          }
        />
      ) : (
        <Simulador lixeiras={lista.data} />
      )}
    </div>
  )
}

function Simulador({ lixeiras }: { lixeiras: LixeiraSimulavel[] }) {
  const [escolhida, setId] = useState<number | null>(lixeiras.length === 1 ? (lixeiras[0]?.id ?? null) : null)
  // A lista pode mudar (uma lixeira deixou de ser elegível): nunca manter selecionada uma que sumiu.
  const id = escolhida !== null && lixeiras.some((l) => l.id === escolhida) ? escolhida : null

  return (
    <div className="space-y-5">
      <div className="max-w-xl">
        <Campo rotulo="Lixeira" obrigatorio dica="Só aparecem lixeiras da sua organização com um dispositivo simulado ativo instalado.">
          {(p) => (
            <SelectNativo {...p} value={id ?? ''} onChange={(e) => setId(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">Selecione uma lixeira…</option>
              {lixeiras.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.codigo} — {l.descricao}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
      </div>

      {id !== null && <Painel key={id} id={id} />}
    </div>
  )
}

function Painel({ id }: { id: number }) {
  const detalhe = useLixeiraSimulavel(id)
  const enviar = useEnviarLeituraSimulada(id)
  const [texto, setTexto] = useState('50')
  const ocupacao = ocupacaoDe(texto)

  const lixeira = detalhe.data

  function disparar() {
    if (ocupacao === null || enviar.isPending) return
    enviar.mutate(ocupacao)
  }

  if (detalhe.isPending) return <EsqueletoListaAdm linhas={2} />
  if (detalhe.isError) return <ErroListaAdm erro={detalhe.error} aoTentar={() => void detalhe.refetch()} tentando={detalhe.isFetching} o="a lixeira" />

  // Logo depois de um envio, a situação é a da resposta (já traz o estado novo); o detalhe se atualiza em seguida.
  const alertas: SituacaoAlertas = enviar.data?.alertas ?? lixeira!.alertas

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-5">
        <ResumoDaLixeira lixeira={lixeira!} />

        <section aria-label="Enviar leitura" className="space-y-4 rounded-xl border border-border bg-card p-5">
          <ControleDeOcupacao texto={texto} aoMudar={setTexto} limiares={lixeira!.limiares} desabilitado={enviar.isPending} />
          <AvisoDeErro erro={enviar.erro} />
          <Button type="button" variant="cta" onClick={disparar} disabled={ocupacao === null || enviar.isPending} className="h-11 w-full text-[15px] sm:w-auto sm:px-8">
            <Send className="size-4" aria-hidden />
            {enviar.isPending ? 'Enviando…' : 'Enviar leitura'}
          </Button>
        </section>
      </div>

      <div className="space-y-5">
        {enviar.data && <ResultadoDoEnvioCartao resultado={enviar.data} lixeiraId={id} codigo={lixeira!.codigo} resolucao={lixeira!.resolucao_pct} />}
        <section className="rounded-xl border border-border bg-card p-5">
          <SituacaoDosAlertas alertas={alertas} />
        </section>
      </div>

    </div>
  )
}

function ResumoDaLixeira({ lixeira }: { lixeira: LixeiraSimulavelDetalhe }) {
  const { geometria, limiares, ultima_leitura: ultima, historico, dispositivo } = lixeira
  return (
    <section aria-label="Lixeira escolhida" className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold text-forte">{lixeira.codigo}</h2>
        <SeloOrigem origem="simulado" codigoDispositivo={dispositivo?.codigo} />
        {dispositivo && <span className="text-xs text-muted-foreground">dispositivo {dispositivo.codigo}</span>}
      </div>
      <p className="text-sm text-muted-foreground">{lixeira.descricao}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] sm:grid-cols-3">
        <Item rotulo="Altura útil" valor={`${geometria.altura_util_mm} mm`} />
        <Item rotulo="Zona morta" valor={`${geometria.zona_morta_mm} mm`} />
        <Item rotulo="Resolução" valor={`${lixeira.resolucao_pct.toLocaleString('pt-BR')} pt/mm`} />
        <Item rotulo="Limiares" valor={`${limiares.atencao} % · ${limiares.critico} % (histerese ${limiares.histerese_pct})`} />
        <Item rotulo="Última leitura" valor={ultima ? `${ultima.ocupacao_pct} % · ${formatarDataHora(ultima.medido_em)}` : 'Nenhuma'} />
        <Item rotulo="Ocupação operacional" valor={textoOperacional(lixeira.ocupacao_operacional)} />
        <Item rotulo="Histórico" valor={`${historico.total_leituras.toLocaleString('pt-BR')} ${historico.total_leituras === 1 ? 'leitura' : 'leituras'}`} />
      </dl>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
        <Button asChild variant="outline" size="sm">
          <Link to={`/lixeiras/${lixeira.id}`}>Registrar coleta desta lixeira</Link>
        </Button>
        <span className="text-xs text-muted-foreground">A coleta leva a ocupação operacional a 0 %, sem criar leitura; uma nova leitura volta a determinar a ocupação.</span>
      </div>
    </section>
  )
}

/** O que o Laravel considera a ocupação válida agora (Etapa 35); a última leitura é só a medição do sensor. */
function textoOperacional(o: OcupacaoOperacional): string {
  if (o.base === 'coleta_simulada') return '0 % · esvaziada por coleta simulada'
  if (o.valor_pct === null) return o.base === 'anterior_a_coleta' ? 'aguardando confirmação' : 'sem leitura'
  return `${o.valor_pct} %`
}

const Item = ({ rotulo, valor }: { rotulo: string; valor: string }) => (
  <div>
    <dt className="text-muted-foreground">{rotulo}</dt>
    <dd className="font-medium text-forte tabular-nums">{valor}</dd>
  </div>
)

function ResultadoDoEnvioCartao({ resultado, lixeiraId, codigo, resolucao }: { resultado: ResultadoDoEnvio; lixeiraId: number; codigo: string; resolucao: number }) {
  const { leitura } = resultado
  return (
    <section aria-label="Resultado do envio" aria-live="polite" className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-forte">Leitura enviada</h3>
        <span className="text-xs text-muted-foreground">simulada · {formatarDataHora(leitura.medido_em)}</span>
      </div>
      <dl className="grid grid-cols-3 gap-3 text-[13px]">
        <Item rotulo="Pedida" valor={`${leitura.ocupacao_pedida} %`} />
        <Item rotulo="Gravada" valor={`${leitura.ocupacao_gravada} %`} />
        <Item rotulo="Distância" valor={`${leitura.distancia_mm} mm`} />
      </dl>
      {!leitura.exata && (
        <p className="flex gap-2 rounded-lg border border-l-4 border-status-atencao bg-status-atencao/20 px-3 py-2.5 text-[13px] leading-relaxed text-atencao-fg">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong className="font-semibold">Ocupação aproximada.</strong> A geometria desta lixeira (cada milímetro vale {resolucao.toLocaleString('pt-BR')} ponto percentual) não permite exatamente {leitura.ocupacao_pedida} %: o
            servidor gravou {leitura.ocupacao_gravada} %, o valor mais próximo possível.
          </span>
        </p>
      )}
      <Button asChild variant="outline" size="sm">
        <Link to={`/lixeiras/${lixeiraId}`}>
          Ver {codigo} no dashboard <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </Button>
    </section>
  )
}
