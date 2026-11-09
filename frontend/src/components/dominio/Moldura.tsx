import type { ReactNode } from 'react'

/** Moldura de estado vazio / erro: tracejada, com ícone, título e texto que explicam o que aconteceu. */
export function Moldura({
  icone,
  titulo,
  texto,
  acao,
  compacta = false,
}: {
  icone: ReactNode
  titulo: string
  texto: ReactNode
  acao?: ReactNode
  compacta?: boolean
}) {
  return (
    <div
      className={`flex flex-col items-center rounded-2xl border border-dashed border-verde-700/25 bg-card/60 text-center animate-entrada ${compacta ? 'px-5 py-9' : 'px-6 py-14'}`}
    >
      <span className="flex size-14 items-center justify-center rounded-2xl bg-verde-100 text-verde-700" aria-hidden>
        {icone}
      </span>
      <h2 className="mt-5 text-xl font-semibold text-verde-900">{titulo}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{texto}</p>
      {acao && <div className="mt-6">{acao}</div>}
    </div>
  )
}
