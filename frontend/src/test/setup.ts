import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

// Datas formatadas no fuso do projeto, para as asserções não dependerem da máquina de quem roda.
// (globalThis, para não exigir os tipos do Node no tsconfig do app)
;(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/Sao_Paulo'

// jsdom não tem matchMedia (usado por prefers-reduced-motion).
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (consulta: string) => ({
    matches: false,
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }),
})

// Radix (menus, diálogos) usa APIs que o jsdom não implementa.
class ResizeObserverFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverFalso)
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.setPointerCapture ??= () => {}
Element.prototype.releasePointerCapture ??= () => {}
Element.prototype.scrollIntoView ??= () => {}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.stubGlobal('ResizeObserver', ResizeObserverFalso)
  localStorage.clear()
  sessionStorage.clear()
  // Tema (Etapa 26): a classe do <html> é estado global; cada teste começa no claro, como a primeira visita.
  document.documentElement.classList.remove('dark')
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})
