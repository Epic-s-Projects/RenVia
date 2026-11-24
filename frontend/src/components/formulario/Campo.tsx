import { useId, type ComponentProps, type ReactNode } from 'react'
import { AlertCircle, Info, ShieldAlert } from 'lucide-react'
import type { ErroDescrito } from '@/api/erros'
import { AjudaDoCampo } from '@/components/formulario/AjudaDoCampo'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

interface PropsControle {
  id: string
  'aria-invalid'?: true
  'aria-describedby'?: string
}

/**
 * Campo de formulário: rótulo, controle, dica e mensagem de erro ligados por aria. O controle é
 * recebido por função para receber o `id` e os atributos de acessibilidade certos.
 */
export function Campo({
  rotulo,
  obrigatorio = false,
  dica,
  ajuda,
  erro,
  className,
  children,
}: {
  rotulo: string
  obrigatorio?: boolean
  dica?: ReactNode
  /** Texto de ajuda sob demanda: ícone "i" ao lado do rótulo que abre um popover por clique, toque ou teclado. */
  ajuda?: ReactNode
  erro?: string
  className?: string
  children: (props: PropsControle) => ReactNode
}) {
  const id = useId()
  const idDica = `${id}-dica`
  const idErro = `${id}-erro`
  const descritoPor = [erro ? idErro : null, dica ? idDica : null].filter(Boolean).join(' ') || undefined
  const rotuloDoCampo = (
    <Label htmlFor={id}>
      {rotulo}
      {obrigatorio && (
        <span className="text-muted-foreground" aria-hidden>
          {' '}
          *
        </span>
      )}
    </Label>
  )
  return (
    <div className={cn('space-y-1.5', className)}>
      {ajuda ? (
        <div className="flex items-center gap-0.5">
          {rotuloDoCampo}
          <AjudaDoCampo campo={rotulo}>{ajuda}</AjudaDoCampo>
        </div>
      ) : (
        rotuloDoCampo
      )}
      {children({ id, 'aria-invalid': erro ? true : undefined, 'aria-describedby': descritoPor })}
      {dica && (
        <p id={idDica} className="text-xs leading-relaxed text-muted-foreground">
          {dica}
        </p>
      )}
      {erro && (
        <p id={idErro} className="text-[13px] text-destructive">
          {erro}
        </p>
      )}
    </div>
  )
}

/** `<select>` nativo estilizado: acessível por padrão e bom no celular. */
export function SelectNativo({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-10 w-full rounded-lg border border-input bg-campo px-3 text-sm text-foreground transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  )
}

/**
 * Aviso no topo do formulário, pela CLASSE do erro: permissão e conflito são informação (âmbar);
 * validação, conexão e o resto são erro (vermelho).
 */
export function AvisoDeErro({ erro, extras = [], className }: { erro: ErroDescrito | null; extras?: string[]; className?: string }) {
  if (!erro) return null
  const informativo = erro.classe === 'conflito' || erro.classe === 'permissao' || erro.classe === 'nao_encontrado'
  const Icone = erro.classe === 'permissao' ? ShieldAlert : informativo ? Info : AlertCircle
  return (
    <div
      role="alert"
      className={cn(
        'flex gap-2.5 rounded-lg border p-3 text-sm leading-relaxed animate-entrada',
        informativo ? 'border-l-4 border-status-atencao bg-status-atencao/20 text-atencao-fg' : 'border-l-4 border-destructive/60 bg-destructive/10 text-destructive',
        className,
      )}
    >
      <Icone className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p>{erro.mensagem}</p>
        {extras.length > 0 && (
          <ul className="mt-1 list-disc pl-4">
            {extras.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
