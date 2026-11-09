import type { ReactNode } from 'react'
import { CloudOff, PackageOpen, RefreshCw, SearchX } from 'lucide-react'
import { ErroApi, ErroConexao } from '@/api/cliente'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

/** Carregamento: a forma da tela, nunca um spinner. */
export function EsqueletoLixeiras() {
  return (
    <div aria-busy="true" aria-label="Carregando lixeiras" className="space-y-6">
      <div className="grid gap-3 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-[74px] rounded-xl" />
      <Skeleton className="h-10 max-w-md rounded-lg" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="mt-2.5 h-3.5 w-4/5" />
            <Skeleton className="mt-1.5 h-3.5 w-3/5" />
            <div className="mt-6 flex items-end justify-between">
              <Skeleton className="h-10 w-20" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
            <Skeleton className="mt-3 h-2 w-full rounded-full" />
            <div className="mt-5 flex justify-between border-t border-border/70 pt-3">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Moldura({ icone, titulo, texto, acao }: { icone: ReactNode; titulo: string; texto: string; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-verde-700/25 bg-card/60 px-6 py-14 text-center animate-entrada">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-verde-100 text-verde-700" aria-hidden>
        {icone}
      </span>
      <h2 className="mt-5 text-xl font-semibold text-verde-900">{titulo}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{texto}</p>
      {acao && <div className="mt-6">{acao}</div>}
    </div>
  )
}

export function ErroLixeiras({ erro, tentarNovamente, tentando }: { erro: unknown; tentarNovamente: () => void; tentando: boolean }) {
  const texto =
    erro instanceof ErroConexao
      ? 'A API do RenVia não respondeu. Confira se o servidor está em execução e tente de novo.'
      : erro instanceof ErroApi
        ? `O servidor respondeu com erro (${erro.status} · ${erro.codigo}).`
        : 'Ocorreu um erro inesperado ao montar a lista.'
  return (
    <Moldura
      icone={<CloudOff className="size-7" />}
      titulo="Não foi possível carregar as lixeiras"
      texto={texto}
      acao={
        <Button variant="outline" onClick={tentarNovamente} disabled={tentando}>
          <RefreshCw className="size-4" />
          {tentando ? 'Tentando…' : 'Tentar novamente'}
        </Button>
      }
    />
  )
}

export function SemLixeiras({ superadmin }: { superadmin: boolean }) {
  return (
    <Moldura
      icone={<PackageOpen className="size-7" />}
      titulo="Nenhuma lixeira cadastrada"
      texto={
        superadmin
          ? 'Nenhuma organização tem lixeiras cadastradas ainda.'
          : 'Sua organização ainda não tem lixeiras. O cadastro é feito por um administrador da organização.'
      }
    />
  )
}

export function SemResultado({ limpar }: { limpar: () => void }) {
  return (
    <Moldura
      icone={<SearchX className="size-7" />}
      titulo="Nenhuma lixeira corresponde aos filtros"
      texto="Ajuste a busca ou remova os filtros para ver todas as lixeiras."
      acao={
        <Button variant="outline" onClick={limpar}>
          Limpar filtros
        </Button>
      }
    />
  )
}
