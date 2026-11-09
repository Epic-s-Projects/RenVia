import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RotateCcw, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Error boundary da área de conteúdo: um erro de renderização numa tela vira uma mensagem
 * recuperável dentro do shell, em vez de uma tela branca.
 */
export class LimiteDeErro extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null }

  static getDerivedStateFromError(erro: Error) {
    return { erro }
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error('[RenVia] erro de renderização', erro, info.componentStack)
  }

  render() {
    if (!this.state.erro) return this.props.children
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <TriangleAlert className="mx-auto size-9 text-barra-atencao" aria-hidden />
        <h1 className="mt-4 text-2xl font-semibold text-verde-900">Esta tela encontrou um problema</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          O erro foi registrado no console do navegador. Os seus dados não foram alterados.
        </p>
        <Button variant="outline" className="mt-6" onClick={() => this.setState({ erro: null })}>
          <RotateCcw className="size-4" />
          Tentar de novo
        </Button>
      </div>
    )
  }
}
