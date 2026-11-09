import { useEffect } from 'react'

/** Título da aba: "Lixeiras · RenVia". */
export function useTituloPagina(titulo: string): void {
  useEffect(() => {
    document.title = `${titulo} · RenVia`
  }, [titulo])
}
