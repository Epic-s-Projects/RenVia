import { Link } from 'react-router'
import { Compass } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTituloPagina } from '@/lib/titulo'

export function PaginaNaoEncontrada() {
  useTituloPagina('Página não encontrada')
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-verde-100 text-verde-700" aria-hidden>
        <Compass className="size-7" />
      </span>
      <h1 className="mt-5 text-3xl font-semibold text-verde-900">Página não encontrada</h1>
      <p className="mt-2 text-sm text-muted-foreground">O endereço não corresponde a nenhuma tela do RenVia.</p>
      <Button asChild variant="outline" className="mt-6">
        <Link to="/lixeiras">Ir para as lixeiras</Link>
      </Button>
    </div>
  )
}
