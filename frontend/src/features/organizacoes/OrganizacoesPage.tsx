import { useMemo, useState } from 'react'
import { Building2, Mail, MapPin, Phone, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import type { Organizacao, RespostaOrganizacaoComSenha } from '@/api/tipos'
import { ModalSenhaTemporaria, type SenhaEmitida } from '@/components/credencial/ModalSenhaTemporaria'
import { CabecalhoPagina, MenuAcoes, SeloAtivo, type AcaoMenu } from '@/components/dominio/admin'
import { ErroListaAdm, EsqueletoListaAdm, SemResultadoAdm } from '@/components/dominio/estadosLista'
import { Moldura } from '@/components/dominio/Moldura'
import { Segmentado } from '@/components/dominio/Segmentado'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ExigePapel } from '@/features/auth/ExigePapel'
import { podeAdministrarOrganizacoes } from '@/features/auth/permissoes'
import { useTituloPagina } from '@/lib/titulo'
import { normalizar } from '@/lib/texto'
import { CorrigirEmailDialogo, DesignarDialogo, ReemitirDialogo, ResumoAdministracao } from './AdministradorInicial'
import { ROTULO_TIPO_ORGANIZACAO } from './apresentacao'
import { useAlternarOrganizacao, useOrganizacoes } from './consulta'
import { FormularioOrganizacao } from './FormularioOrganizacao'

export function OrganizacoesPage() {
  return (
    <ExigePapel permite={podeAdministrarOrganizacoes}>
      <Conteudo />
    </ExigePapel>
  )
}

type Filtro = 'todas' | 'ativas' | 'inativas'

function Conteudo() {
  useTituloPagina('Organizações')
  const consulta = useOrganizacoes()
  const alternar = useAlternarOrganizacao()
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [busca, setBusca] = useState('')
  const [formulario, setFormulario] = useState<{ organizacao?: Organizacao } | null>(null)
  const [desativando, setDesativando] = useState<Organizacao | null>(null)
  const [designando, setDesignando] = useState<Organizacao | null>(null)
  const [reemitindo, setReemitindo] = useState<Organizacao | null>(null)
  const [corrigindo, setCorrigindo] = useState<Organizacao | null>(null)
  // A senha temporária do administrador inicial: SÓ neste estado local, enquanto o modal está aberto.
  const [senhaEmitida, setSenhaEmitida] = useState<SenhaEmitida | null>(null)

  const exibirSenha = (motivo: SenhaEmitida['motivo']) => (r: RespostaOrganizacaoComSenha) => {
    const inicial = r.organizacao.administracao.administrador_inicial
    if (inicial) setSenhaEmitida({ nome: inicial.name, email: inicial.email, senha: r.senha_temporaria, motivo })
  }

  /** O que o superadmin pode fazer pelo administrador inicial, conforme a situação (o servidor confirma: 409). */
  function acoesDeAdministracao(o: Organizacao): AcaoMenu[] {
    const inativa = o.ativo ? undefined : 'Reative a organização antes.'
    switch (o.administracao.situacao) {
      case 'sem_administrador':
        return [{ rotulo: 'Designar administrador inicial', aoAcionar: () => setDesignando(o), desabilitadaPor: inativa, separadorAntes: true }]
      case 'aguardando_primeiro_acesso':
        return [
          { rotulo: 'Reemitir senha temporária', aoAcionar: () => setReemitindo(o), desabilitadaPor: inativa, separadorAntes: true },
          { rotulo: 'Corrigir e-mail do administrador', aoAcionar: () => setCorrigindo(o), desabilitadaPor: inativa },
        ]
      case 'ativa':
        return []
    }
  }

  const lista = consulta.data
  const visiveis = useMemo(() => {
    const termo = normalizar(busca)
    return (lista ?? []).filter(
      (o) =>
        (filtro === 'todas' || (filtro === 'ativas') === o.ativo) &&
        (!termo || normalizar(`${o.nome} ${o.cnpj} ${o.cidade} ${o.estado}`).includes(termo)),
    )
  }, [lista, filtro, busca])

  function ativar(o: Organizacao) {
    alternar.mutate({ id: o.id, ativo: true }, { onSuccess: () => toast.success(`${o.nome} reativada.`, { description: 'Os usuários dela voltam a poder entrar.' }) })
  }

  function confirmarDesativacao() {
    if (!desativando) return
    const o = desativando
    alternar.mutate(
      { id: o.id, ativo: false },
      {
        onSuccess: () => {
          toast.success(`${o.nome} desativada.`, { description: 'Os usuários dela perdem a sessão na próxima requisição.' })
          setDesativando(null)
        },
      },
    )
  }

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Organizações"
        descricao="Cadastro institucional de quem usa o RenVia. Você cadastra a organização e designa o administrador inicial; a partir da ativação dele, a equipe e os dados (lixeiras, alertas, dispositivos, coletas) pertencem à própria organização e não ficam visíveis aqui."
        acao={
          <Button variant="cta" onClick={() => setFormulario({})} className="h-10 px-4">
            <Plus className="size-4" /> Nova organização
          </Button>
        }
      />

      {consulta.isPending ? (
        <EsqueletoListaAdm />
      ) : consulta.isError && !lista ? (
        <ErroListaAdm erro={consulta.error} aoTentar={() => void consulta.refetch()} tentando={consulta.isFetching} o="as organizações" />
      ) : !lista || lista.length === 0 ? (
        <Moldura
          icone={<Building2 className="size-7" />}
          titulo="Nenhuma organização cadastrada"
          texto="Crie a primeira organização; depois, designe o administrador inicial dela."
          acao={
            <Button variant="cta" onClick={() => setFormulario({})}>
              <Plus className="size-4" /> Nova organização
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-0 flex-1 basis-64 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, CNPJ ou cidade" aria-label="Buscar organizações" className="h-10 bg-card pl-9" />
            </div>
            <Segmentado
              rotulo="Situação"
              valor={filtro}
              onChange={setFiltro}
              opcoes={[
                { valor: 'todas', rotulo: 'Todas', contagem: lista.length },
                { valor: 'ativas', rotulo: 'Ativas', contagem: lista.filter((o) => o.ativo).length },
                { valor: 'inativas', rotulo: 'Inativas', contagem: lista.filter((o) => !o.ativo).length },
              ]}
            />
          </div>

          {visiveis.length === 0 ? (
            <SemResultadoAdm
              aoLimpar={() => {
                setBusca('')
                setFiltro('todas')
              }}
            />
          ) : (
            <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
              {visiveis.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4 sm:px-5">
                  <div className="min-w-0 flex-1 basis-72">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-verde-900">{o.nome}</span>
                      <span className="rounded-full bg-verde-100 px-2 py-0.5 text-[11px] font-medium text-verde-800">{ROTULO_TIPO_ORGANIZACAO[o.tipo]}</span>
                    </p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">{o.cnpj}</p>
                  </div>
                  <dl className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-[13px] text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="size-3.5 shrink-0" aria-hidden />
                      <dt className="sr-only">Cidade</dt>
                      <dd>
                        {o.cidade} · {o.estado}
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Mail className="size-3.5 shrink-0" aria-hidden />
                      <dt className="sr-only">E-mail</dt>
                      <dd className="truncate">{o.email}</dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Phone className="size-3.5 shrink-0" aria-hidden />
                      <dt className="sr-only">Telefone</dt>
                      <dd>{o.telefone}</dd>
                    </div>
                  </dl>
                  <ResumoAdministracao organizacao={o} />
                  <SeloAtivo ativo={o.ativo} />
                  <MenuAcoes
                    rotuloAcessivel={`Ações de ${o.nome}`}
                    acoes={[
                      { rotulo: 'Editar dados', aoAcionar: () => setFormulario({ organizacao: o }) },
                      ...acoesDeAdministracao(o),
                      o.ativo
                        ? { rotulo: 'Desativar organização', aoAcionar: () => setDesativando(o), perigo: true, separadorAntes: true }
                        : { rotulo: 'Reativar organização', aoAcionar: () => ativar(o), separadorAntes: true },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <FormularioOrganizacao aberto={formulario !== null} aoFechar={() => setFormulario(null)} organizacao={formulario?.organizacao} />
      <DesignarDialogo organizacao={designando} aoFechar={() => setDesignando(null)} aoEmitirSenha={exibirSenha('criado')} />
      <ReemitirDialogo organizacao={reemitindo} aoFechar={() => setReemitindo(null)} aoEmitirSenha={exibirSenha('reemitido')} />
      <CorrigirEmailDialogo organizacao={corrigindo} aoFechar={() => setCorrigindo(null)} />
      {/* Concluir zera o estado: a senha some do DOM e não fica em lugar nenhum. */}
      <ModalSenhaTemporaria emissao={senhaEmitida} aoConcluir={() => setSenhaEmitida(null)} />

      <ConfirmarDialogo
        aberto={desativando !== null}
        aoFechar={() => {
          setDesativando(null)
          alternar.reset()
        }}
        titulo={`Desativar ${desativando?.nome ?? ''}?`}
        descricao="Efeito em cascata: ninguém desta organização consegue mais entrar, e quem está logado perde a sessão na próxima requisição."
        rotuloConfirmar="Desativar organização"
        perigo
        digitar={desativando?.nome}
        pendente={alternar.isPending}
        erro={alternar.erro}
        aoConfirmar={confirmarDesativacao}
      >
        <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
          <li>Os dados da organização continuam como estão (nada é excluído).</li>
          <li>Desativar o cadastro não dá a você acesso aos dados dela.</li>
          <li>Dá para reativar a qualquer momento.</li>
        </ul>
      </ConfirmarDialogo>
    </div>
  )
}
