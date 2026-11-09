import { useMemo, useState } from 'react'
import { Building2, Mail, MapPin, Phone, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import type { Organizacao } from '@/api/tipos'
import { CabecalhoPagina, MenuAcoes, SeloAtivo } from '@/components/dominio/admin'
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
        descricao="Quem usa o RenVia. Desativar uma organização impede o login dos usuários dela; lixeiras, dispositivos e histórico continuam. Nada é excluído."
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
          texto="Crie a primeira organização; depois, um administrador para ela em Usuários."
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
                  <SeloAtivo ativo={o.ativo} />
                  <MenuAcoes
                    rotuloAcessivel={`Ações de ${o.nome}`}
                    acoes={[
                      { rotulo: 'Editar dados', aoAcionar: () => setFormulario({ organizacao: o }) },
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
          <li>Lixeiras, dispositivos, leituras e alertas continuam como estão (nada é excluído).</li>
          <li>Dá para reativar a qualquer momento.</li>
        </ul>
      </ConfirmarDialogo>
    </div>
  )
}
