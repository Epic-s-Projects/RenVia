import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Cpu, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import type { DispositivoAdm, Papel } from '@/api/tipos'
import { CabecalhoPagina, MenuAcoes, SeloAtivo, type AcaoMenu } from '@/components/dominio/admin'
import { ErroListaAdm, EsqueletoListaAdm, SemResultadoAdm } from '@/components/dominio/estadosLista'
import { Moldura } from '@/components/dominio/Moldura'
import { Segmentado } from '@/components/dominio/Segmentado'
import { SeloOrigem, TempoRelativo } from '@/components/dominio/indicadores'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { podeAdministrar } from '@/features/auth/permissoes'
import { useUsuario } from '@/features/auth/sessao'
import { EncerrarInstalacaoDialogo, type InstalacaoParaEncerrar } from '@/features/instalacoes/EncerrarInstalacaoDialogo'
import { FormularioInstalacao } from '@/features/instalacoes/FormularioInstalacao'
import { rotuloFirmware } from '@/features/lixeiras/detalhe/apresentacao'
import { normalizar } from '@/lib/texto'
import { useTituloPagina } from '@/lib/titulo'
import { rotacionarToken, useAlternarDispositivo, useDispositivos, useEmissaoDeToken } from './consulta'
import { FormularioDispositivo } from './FormularioDispositivo'
import { DispositivoSimuladoCriado } from './DispositivoSimuladoCriado'
import { ModalToken, type TokenEmitido } from './ModalToken'

type Filtro = 'todos' | 'real' | 'simulado'

/**
 * Dispositivos da organização. Admin e operador LEEM; só o admin cria e altera. O operador vê a lista
 * sem menus e sem o botão (o servidor responderia 403: a tela só evita oferecer). O superadmin nem
 * chega aqui (SomenteOrganizacional, Etapa 24).
 */
export function DispositivosPage() {
  useTituloPagina('Dispositivos')
  const papel: Papel = useUsuario().papel
  const admin = podeAdministrar(papel)
  const consulta = useDispositivos()
  const alternar = useAlternarDispositivo()
  const rotacao = useEmissaoDeToken(rotacionarToken)

  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [busca, setBusca] = useState('')
  const [formulario, setFormulario] = useState<{ dispositivo?: DispositivoAdm } | null>(null)
  const [instalando, setInstalando] = useState<DispositivoAdm | null>(null)
  const [encerrando, setEncerrando] = useState<InstalacaoParaEncerrar | null>(null)
  const [desativando, setDesativando] = useState<DispositivoAdm | null>(null)
  const [rotacionando, setRotacionando] = useState<DispositivoAdm | null>(null)
  // O token em claro vive SÓ aqui, em estado local, e é zerado ao concluir (ModalToken).
  const [emissao, setEmissao] = useState<TokenEmitido | null>(null)
  // Dispositivo SIMULADO recém-criado (sem token): só uma confirmação e o próximo passo.
  const [simuladoCriado, setSimuladoCriado] = useState<DispositivoAdm | null>(null)

  const lista = consulta.data
  const visiveis = useMemo(() => {
    const termo = normalizar(busca)
    return (lista ?? []).filter(
      (d) => (filtro === 'todos' || d.tipo === filtro) && (!termo || normalizar(`${d.codigo} ${d.instalacao_ativa?.lixeira.codigo ?? ''} ${d.organizacao.nome}`).includes(termo)),
    )
  }, [lista, filtro, busca])

  async function confirmarRotacao() {
    if (!rotacionando) return
    const alvo = rotacionando
    const resposta = await rotacao.emitir(alvo.id)
    if (resposta) {
      setRotacionando(null)
      setEmissao({ codigo: alvo.codigo, token: resposta.token, motivo: 'rotacionado', tipo: alvo.tipo })
    }
  }

  function confirmarDesativacao() {
    if (!desativando) return
    const alvo = desativando
    alternar.mutate(
      { id: alvo.id, ativo: false },
      {
        onSuccess: () => {
          toast.success(`${alvo.codigo} desativado.`, { description: 'A API do dispositivo passa a responder 403.' })
          setDesativando(null)
        },
      },
    )
  }

  function acoesDe(d: DispositivoAdm): AcaoMenu[] {
    const instalada = d.instalacao_ativa
    return [
      { rotulo: 'Renomear (código)', aoAcionar: () => setFormulario({ dispositivo: d }) },
      instalada
        ? {
            rotulo: `Encerrar instalação em ${instalada.lixeira.codigo}`,
            aoAcionar: () => setEncerrando({ id: instalada.id, codigoLixeira: instalada.lixeira.codigo, codigoDispositivo: d.codigo }),
          }
        : { rotulo: 'Instalar em uma lixeira…', aoAcionar: () => setInstalando(d), desabilitadaPor: d.ativo ? undefined : 'Dispositivo desativado não pode ser instalado.' },
      {
        rotulo: d.tipo === 'simulado' ? 'Gerar token para o simulador Python…' : 'Rotacionar token…',
        aoAcionar: () => setRotacionando(d),
        separadorAntes: true,
      },
      d.ativo
        ? { rotulo: 'Desativar dispositivo', aoAcionar: () => setDesativando(d), perigo: true }
        : {
            rotulo: 'Reativar dispositivo',
            aoAcionar: () => alternar.mutate({ id: d.id, ativo: true }, { onSuccess: () => toast.success(`${d.codigo} reativado.`) }),
          },
    ]
  }

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Dispositivos"
        descricao={
          admin
            ? 'ESP32 reais e simulados. O token de um ESP32 só aparece quando é criado ou rotacionado; um simulado não precisa de token no dashboard (gere um só para o simulador Python). Nada é excluído: desative.'
            : 'Dispositivos da sua organização (somente leitura).'
        }
        acao={
          admin && (
            <Button variant="cta" onClick={() => setFormulario({})} className="h-10 px-4">
              <Plus className="size-4" /> Novo dispositivo
            </Button>
          )
        }
      />

      {consulta.isPending ? (
        <EsqueletoListaAdm />
      ) : consulta.isError && !lista ? (
        <ErroListaAdm erro={consulta.error} aoTentar={() => void consulta.refetch()} tentando={consulta.isFetching} o="os dispositivos" />
      ) : !lista || lista.length === 0 ? (
        <Moldura
          icone={<Cpu className="size-7" />}
          titulo="Nenhum dispositivo cadastrado"
          texto={admin ? 'Crie um dispositivo: um real (ESP32) recebe o token para enviar leituras; um simulado serve ao Simulador manual do dashboard.' : 'Ainda não há dispositivos na sua organização.'}
          acao={
            admin ? (
              <Button variant="cta" onClick={() => setFormulario({})}>
                <Plus className="size-4" /> Novo dispositivo
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-0 flex-1 basis-64 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por código ou lixeira" aria-label="Buscar dispositivos" className="h-10 bg-card pl-9" />
            </div>
            <Segmentado
              rotulo="Tipo"
              valor={filtro}
              onChange={setFiltro}
              opcoes={[
                { valor: 'todos', rotulo: 'Todos', contagem: lista.length },
                { valor: 'real', rotulo: 'Reais', contagem: lista.filter((d) => d.tipo === 'real').length },
                { valor: 'simulado', rotulo: 'Simulados', contagem: lista.filter((d) => d.tipo === 'simulado').length },
              ]}
            />
          </div>

          {visiveis.length === 0 ? (
            <SemResultadoAdm
              aoLimpar={() => {
                setBusca('')
                setFiltro('todos')
              }}
            />
          ) : (
            <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
              {visiveis.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4 sm:px-5">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-forte">{d.codigo}</span>
                      <SeloOrigem origem={d.tipo} />
                    </p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">Firmware: {rotuloFirmware(d.firmware)}</p>
                  </div>

                  <dl className="grid flex-1 basis-72 grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                    <div>
                      <dt className="text-xs text-muted-foreground">Instalado em</dt>
                      <dd className="font-medium">
                        {d.instalacao_ativa ? (
                          <Link to={`/lixeiras/${d.instalacao_ativa.lixeira.id}`} className="text-marca-media underline-offset-4 hover:underline">
                            {d.instalacao_ativa.lixeira.codigo}
                          </Link>
                        ) : (
                          <span className="font-normal text-muted-foreground">Sem instalação</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Último contato</dt>
                      <dd className="font-medium">
                        {d.ultimo_contato_em ? <TempoRelativo iso={d.ultimo_contato_em} /> : <span className="font-normal text-muted-foreground">Nunca comunicou</span>}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">RSSI</dt>
                      <dd className="tabular-nums">{d.rssi === null ? <span className="text-muted-foreground">—</span> : `${d.rssi} dBm`}</dd>
                    </div>
                  </dl>

                  <SeloAtivo ativo={d.ativo} />
                  {admin && <MenuAcoes rotuloAcessivel={`Ações de ${d.codigo}`} acoes={acoesDe(d)} />}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <FormularioDispositivo
        aberto={formulario !== null}
        aoFechar={() => setFormulario(null)}
        dispositivo={formulario?.dispositivo}
        aoEmitirToken={(r) => setEmissao({ codigo: r.dispositivo.codigo, token: r.token, motivo: 'criado', tipo: r.dispositivo.tipo })}
        aoCriarSimulado={setSimuladoCriado}
      />
      <DispositivoSimuladoCriado
        dispositivo={simuladoCriado}
        aoFechar={() => setSimuladoCriado(null)}
        aoInstalar={(d) => {
          setSimuladoCriado(null)
          setInstalando(d)
        }}
      />
      <FormularioInstalacao aberto={instalando !== null} aoFechar={() => setInstalando(null)} dispositivoId={instalando?.id} />
      <EncerrarInstalacaoDialogo instalacao={encerrando} aoFechar={() => setEncerrando(null)} />

      <ConfirmarDialogo
        aberto={desativando !== null}
        aoFechar={() => {
          setDesativando(null)
          alternar.reset()
        }}
        titulo={`Desativar ${desativando?.codigo ?? ''}?`}
        descricao="Um dispositivo desativado deixa de autenticar: a API responde 403 até ele ser reativado. O cadastro e o histórico continuam."
        rotuloConfirmar="Desativar dispositivo"
        perigo
        pendente={alternar.isPending}
        erro={alternar.erro}
        aoConfirmar={confirmarDesativacao}
      />

      <ConfirmarDialogo
        aberto={rotacionando !== null}
        aoFechar={() => {
          setRotacionando(null)
          rotacao.limparErro()
        }}
        titulo={rotacionando?.tipo === 'simulado' ? `Gerar token para o simulador Python de ${rotacionando.codigo}?` : `Rotacionar o token de ${rotacionando?.codigo ?? ''}?`}
        descricao={
          rotacionando?.tipo === 'simulado' ? (
            <>
              Só é preciso para o <strong className="font-semibold text-foreground">simulador Python</strong>: o Simulador manual do dashboard não usa token. Gerar um novo token{' '}
              <strong className="font-semibold text-foreground">invalida o anterior</strong>, se houver, e o simulador Python que o usava deixa de autenticar até receber o novo.
            </>
          ) : (
            <>
              O token atual de <strong className="font-semibold text-foreground">{rotacionando?.codigo}</strong> <strong className="font-semibold text-foreground">deixa de valer na hora</strong>.
              O dispositivo não autentica até receber o novo.
            </>
          )
        }
        rotuloConfirmar={rotacionando?.tipo === 'simulado' ? `Gerar token de ${rotacionando.codigo}` : `Rotacionar token de ${rotacionando?.codigo ?? ''}`}
        perigo
        pendente={rotacao.pendente}
        erro={rotacao.erro}
        aoConfirmar={() => void confirmarRotacao()}
      >
        <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
          {rotacionando?.instalacao_ativa && (
            <li>
              Ele está instalado em <strong className="font-medium text-foreground">{rotacionando.instalacao_ativa.lixeira.codigo}</strong>: a lixeira para de receber leituras até o novo token ser gravado no firmware.
            </li>
          )}
          <li>
            {rotacionando?.tipo === 'simulado'
              ? 'O novo token aparece uma única vez. Copie-o para a configuração do simulador Python.'
              : 'O novo token aparece uma única vez. Para um ESP32, ele precisa ser regravado no firmware (secrets.h).'}
          </li>
        </ul>
      </ConfirmarDialogo>

      <ModalToken emissao={emissao} aoConcluir={() => setEmissao(null)} />
    </div>
  )
}
