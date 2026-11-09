import { CloudOff, RefreshCw, SearchX } from 'lucide-react'
import { descreverErro } from '@/api/erros'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Moldura } from './Moldura'

/** Carregamento das listas administrativas: a forma das linhas, nunca um spinner. */
export function EsqueletoListaAdm({ linhas = 5 }: { linhas?: number }) {
  return (
    <div aria-busy="true" aria-label="Carregando" className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="flex items-center gap-4 p-4 sm:px-5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-3.5 w-72 max-w-full" />
          </div>
          <Skeleton className="hidden h-6 w-20 rounded-full sm:block" />
          <Skeleton className="size-8 rounded-lg" />
        </div>
      ))}
    </div>
  )
}

export function ErroListaAdm({ erro, aoTentar, tentando, o }: { erro: unknown; aoTentar: () => void; tentando: boolean; o: string }) {
  const d = descreverErro(erro)
  return (
    <Moldura
      icone={<CloudOff className="size-7" />}
      titulo={`Não foi possível carregar ${o}`}
      texto={d.classe === 'permissao' ? d.mensagem : d.classe === 'conexao' ? 'A API do RenVia não respondeu. Confira se o servidor está em execução.' : d.mensagem}
      acao={
        d.classe === 'permissao' ? undefined : (
          <Button variant="outline" onClick={aoTentar} disabled={tentando}>
            <RefreshCw className="size-4" /> {tentando ? 'Tentando…' : 'Tentar novamente'}
          </Button>
        )
      }
    />
  )
}

export function SemResultadoAdm({ aoLimpar }: { aoLimpar: () => void }) {
  return (
    <Moldura
      compacta
      icone={<SearchX className="size-6" />}
      titulo="Nada encontrado"
      texto="Nenhum registro corresponde à busca e aos filtros."
      acao={
        <Button variant="outline" onClick={aoLimpar}>
          Limpar filtros
        </Button>
      }
    />
  )
}
