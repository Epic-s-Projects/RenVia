import { useMemo, useState } from 'react'
import { Plus, Search, ShieldCheck, Users } from 'lucide-react'
import { toast } from 'sonner'
import type { Papel, UsuarioAdm } from '@/api/tipos'
import { CabecalhoPagina, MenuAcoes, SeloAtivo, type AcaoMenu } from '@/components/dominio/admin'
import { ErroListaAdm, EsqueletoListaAdm, SemResultadoAdm } from '@/components/dominio/estadosLista'
import { Moldura } from '@/components/dominio/Moldura'
import { Segmentado } from '@/components/dominio/Segmentado'
import { ConfirmarDialogo } from '@/components/formulario/ConfirmarDialogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ExigePapel } from '@/features/auth/ExigePapel'
import { podeAdministrarUsuarios } from '@/features/auth/permissoes'
import { useUsuario } from '@/features/auth/sessao'
import { normalizar } from '@/lib/texto'
import { useTituloPagina } from '@/lib/titulo'
import { useAlternarUsuario, useUsuariosAdm } from './consulta'
import { FormularioUsuario } from './FormularioUsuario'
import { ROTULO_PAPEL_ADM, ehUltimoAdminAtivo, permissoesSobre } from './regras'
import { SenhaDialogo } from './SenhaDialogo'

export function UsuariosPage() {
  return (
    <ExigePapel permite={podeAdministrarUsuarios}>
      <Conteudo />
    </ExigePapel>
  )
}

type FiltroPapel = 'todos' | Papel

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/)
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? (partes.at(-1)?.[0] ?? '') : '')).toUpperCase()
}

function Conteudo() {
  useTituloPagina('Usuários')
  const ator = useUsuario()
  const superadmin = ator.papel === 'superadmin'
  const consulta = useUsuariosAdm()
  const alternar = useAlternarUsuario()
  const [papel, setPapel] = useState<FiltroPapel>('todos')
  const [busca, setBusca] = useState('')
  const [formulario, setFormulario] = useState<{ usuario?: UsuarioAdm } | null>(null)
  const [senha, setSenha] = useState<UsuarioAdm | null>(null)
  const [desativando, setDesativando] = useState<UsuarioAdm | null>(null)

  const lista = consulta.data
  const visiveis = useMemo(() => {
    const termo = normalizar(busca)
    return (lista ?? []).filter((u) => (papel === 'todos' || u.papel === papel) && (!termo || normalizar(`${u.name} ${u.email} ${u.organizacao?.nome ?? ''}`).includes(termo)))
  }, [lista, papel, busca])

  function ativar(u: UsuarioAdm) {
    alternar.mutate({ id: u.id, ativo: true }, { onSuccess: () => toast.success(`${u.name} reativado.`) })
  }

  function confirmarDesativacao() {
    if (!desativando) return
    const u = desativando
    alternar.mutate(
      { id: u.id, ativo: false },
      {
        onSuccess: () => {
          toast.success(`${u.name} desativado.`, { description: 'A sessão dessa pessoa termina na próxima requisição.' })
          setDesativando(null)
        },
      },
    )
  }

  function acoesDe(u: UsuarioAdm, todos: readonly UsuarioAdm[]): AcaoMenu[] {
    const p = permissoesSobre(u, ator, todos)
    return [
      { rotulo: 'Editar dados e papel', aoAcionar: () => setFormulario({ usuario: u }), desabilitadaPor: p.editar ?? undefined },
      { rotulo: 'Redefinir senha', aoAcionar: () => setSenha(u), desabilitadaPor: p.redefinirSenha ?? undefined },
      u.ativo
        ? { rotulo: 'Desativar usuário', aoAcionar: () => setDesativando(u), desabilitadaPor: p.desativar ?? undefined, perigo: true, separadorAntes: true }
        : { rotulo: 'Reativar usuário', aoAcionar: () => ativar(u), desabilitadaPor: p.editar ?? undefined, separadorAntes: true },
    ]
  }

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Usuários"
        descricao={
          superadmin
            ? 'Administradores e operadores de todas as organizações. Não há cadastro público; superadmins vêm do seeder e não são criados por aqui.'
            : `Quem acessa o RenVia em ${ator.organizacao?.nome}. Não há cadastro público. Desativar é lógico: a pessoa perde o acesso e o histórico fica.`
        }
        acao={
          <Button variant="cta" onClick={() => setFormulario({})} className="h-10 px-4">
            <Plus className="size-4" /> Novo usuário
          </Button>
        }
      />

      {consulta.isPending ? (
        <EsqueletoListaAdm />
      ) : consulta.isError && !lista ? (
        <ErroListaAdm erro={consulta.error} aoTentar={() => void consulta.refetch()} tentando={consulta.isFetching} o="os usuários" />
      ) : !lista || lista.length === 0 ? (
        <Moldura
          icone={<Users className="size-7" />}
          titulo="Nenhum usuário"
          texto="Crie o primeiro usuário."
          acao={
            <Button variant="cta" onClick={() => setFormulario({})}>
              <Plus className="size-4" /> Novo usuário
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-0 flex-1 basis-64 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome ou e-mail" aria-label="Buscar usuários" className="h-10 bg-card pl-9" />
            </div>
            <Segmentado
              rotulo="Papel"
              valor={papel}
              onChange={setPapel}
              opcoes={[
                { valor: 'todos', rotulo: 'Todos', contagem: lista.length },
                { valor: 'admin', rotulo: 'Administradores', contagem: lista.filter((u) => u.papel === 'admin').length },
                { valor: 'operador', rotulo: 'Operadores', contagem: lista.filter((u) => u.papel === 'operador').length },
              ]}
            />
          </div>

          {visiveis.length === 0 ? (
            <SemResultadoAdm
              aoLimpar={() => {
                setBusca('')
                setPapel('todos')
              }}
            />
          ) : (
            <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
              {visiveis.map((u) => {
                const ultimo = ehUltimoAdminAtivo(u, lista)
                return (
                  <li key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-verde-100 text-sm font-semibold text-verde-800" aria-hidden>
                      {iniciais(u.name)}
                    </span>
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-verde-900">{u.name}</span>
                        {u.id === ator.id && <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Você</span>}
                      </p>
                      <p className="truncate text-[13px] text-muted-foreground">{u.email}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-verde-100 px-2.5 py-1 text-xs font-medium text-verde-900">{ROTULO_PAPEL_ADM[u.papel]}</span>
                      {ultimo && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full border border-status-atencao bg-status-atencao/15 px-2 py-0.5 text-[11px] font-semibold text-status-atencao-texto"
                          title="Único administrador ativo da organização: não pode ser desativado nem rebaixado."
                        >
                          <ShieldCheck className="size-3" aria-hidden /> Último admin
                        </span>
                      )}
                      {superadmin && <span className="text-[13px] text-muted-foreground">{u.organizacao?.nome ?? 'Todas as organizações'}</span>}
                    </div>
                    <SeloAtivo ativo={u.ativo} />
                    <MenuAcoes rotuloAcessivel={`Ações de ${u.name}`} acoes={acoesDe(u, lista)} />
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      <FormularioUsuario aberto={formulario !== null} aoFechar={() => setFormulario(null)} usuario={formulario?.usuario} todos={lista ?? []} />
      <SenhaDialogo usuario={senha} aoFechar={() => setSenha(null)} />

      <ConfirmarDialogo
        aberto={desativando !== null}
        aoFechar={() => {
          setDesativando(null)
          alternar.reset()
        }}
        titulo={`Desativar ${desativando?.name ?? ''}?`}
        descricao="A pessoa perde o acesso e a sessão aberta termina na próxima requisição. O cadastro e o histórico continuam; dá para reativar depois."
        rotuloConfirmar="Desativar usuário"
        perigo
        pendente={alternar.isPending}
        erro={alternar.erro}
        aoConfirmar={confirmarDesativacao}
      />
    </div>
  )
}
