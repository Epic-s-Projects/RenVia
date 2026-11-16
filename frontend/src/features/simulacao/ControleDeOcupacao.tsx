import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ocupacaoDe } from './ocupacao'

/**
 * Ocupação DESEJADA: deslizante + campo numérico + atalhos pelos limiares da lixeira. É o que o usuário PEDE; o
 * estado efetivo e os alertas são do Laravel. O texto do campo é o estado; o deslizante acompanha o valor
 * válido.
 */
export function ControleDeOcupacao({
  texto,
  aoMudar,
  limiares,
  desabilitado,
}: {
  texto: string
  aoMudar: (texto: string) => void
  limiares: { atencao: number; critico: number }
  desabilitado?: boolean
}) {
  const id = useId()
  const valor = ocupacaoDe(texto)
  const atalhos = [
    { rotulo: 'Vazia', valor: 0 },
    { rotulo: 'Atenção', valor: limiares.atencao },
    { rotulo: 'Crítico', valor: limiares.critico },
    { rotulo: 'Cheia', valor: 100 },
  ]

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-4">
        <label htmlFor={`${id}-numero`} className="text-sm font-medium text-forte">
          Ocupação desejada
        </label>
        <div className="relative w-28">
          <Input
            id={`${id}-numero`}
            inputMode="numeric"
            autoComplete="off"
            value={texto}
            onChange={(e) => aoMudar(e.target.value)}
            disabled={desabilitado}
            aria-invalid={valor === null ? true : undefined}
            aria-describedby={valor === null ? `${id}-erro` : undefined}
            className="h-10 bg-campo pr-8 text-right text-base tabular-nums"
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">%</span>
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={valor ?? 0}
        onChange={(e) => aoMudar(e.target.value)}
        disabled={desabilitado}
        aria-label="Ocupação desejada, de 0 a 100 por cento"
        className="h-2 w-full cursor-pointer accent-solido disabled:cursor-not-allowed disabled:opacity-60"
      />

      <div className="flex flex-wrap gap-2">
        {atalhos.map((a) => (
          <Button key={a.rotulo} type="button" variant="outline" size="sm" disabled={desabilitado} aria-pressed={valor === a.valor} onClick={() => aoMudar(String(a.valor))}>
            {a.rotulo} · {a.valor} %
          </Button>
        ))}
      </div>

      {valor === null && (
        <p id={`${id}-erro`} className="text-[13px] text-destructive">
          Informe um número inteiro de 0 a 100.
        </p>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        É a ocupação que você <strong className="font-medium text-forte">pede</strong>, não o estado da lixeira. O Laravel converte em distância, calcula a ocupação gravada e decide os alertas.
      </p>
    </div>
  )
}
