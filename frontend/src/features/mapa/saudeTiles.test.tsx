import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { AvisoMapaBase } from './saudeTiles'
import { LIMITE_ERROS_DE_TILE, useSaudeDosTiles } from './useSaudeDosTiles'

/** Saúde dos tiles: só erros REAIS e SEGUIDOS declaram o mapa base indisponível; lentidão não conta. */

const falhar = (r: { current: ReturnType<typeof useSaudeDosTiles> }, n: number) => {
  for (let i = 0; i < n; i++) act(() => r.current.aoFalhar())
}

describe('useSaudeDosTiles', () => {
  it('começa disponível', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    expect(result.current.indisponivel).toBe(false)
    expect(result.current.tentativa).toBe(0)
  })

  it('poucos erros isolados NÃO declaram falha', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    falhar(result, LIMITE_ERROS_DE_TILE - 1)
    expect(result.current.indisponivel).toBe(false)
  })

  it('o limite de erros SEGUIDOS declara o mapa base indisponível', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    falhar(result, LIMITE_ERROS_DE_TILE)
    expect(result.current.indisponivel).toBe(true)
  })

  it('um tile carregado zera a contagem: erros espaçados por sucessos nunca acumulam', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    for (let i = 0; i < LIMITE_ERROS_DE_TILE * 3; i++) {
      falhar(result, LIMITE_ERROS_DE_TILE - 1)
      act(() => result.current.aoCarregar())
    }
    expect(result.current.indisponivel).toBe(false)
  })

  it('o aviso SOME sozinho quando um tile volta a carregar', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    falhar(result, LIMITE_ERROS_DE_TILE)
    expect(result.current.indisponivel).toBe(true)
    act(() => result.current.aoCarregar())
    expect(result.current.indisponivel).toBe(false)
  })

  it('"Tentar novamente" zera tudo e troca a tentativa (recarrega o TileLayer do zero)', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    falhar(result, LIMITE_ERROS_DE_TILE)
    act(() => result.current.tentarNovamente())
    expect(result.current.indisponivel).toBe(false)
    expect(result.current.tentativa).toBe(1)
    // Recomeça do zero: não basta um erro para declarar de novo.
    falhar(result, 1)
    expect(result.current.indisponivel).toBe(false)
  })

  it('a volta da rede (online) tenta de novo SÓ se estava indisponível', () => {
    const { result } = renderHook(() => useSaudeDosTiles())
    act(() => void window.dispatchEvent(new Event('online')))
    expect(result.current.tentativa).toBe(0) // estava bem: nada a refazer

    falhar(result, LIMITE_ERROS_DE_TILE)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(result.current.indisponivel).toBe(false)
    expect(result.current.tentativa).toBe(1)
  })

  it('remove o ouvinte de "online" ao desmontar', () => {
    const remover = vi.spyOn(window, 'removeEventListener')
    const { unmount } = renderHook(() => useSaudeDosTiles())
    unmount()
    expect(remover).toHaveBeenCalledWith('online', expect.any(Function))
  })

  it('o limite é configurável', () => {
    const { result } = renderHook(() => useSaudeDosTiles(2))
    falhar(result, 2)
    expect(result.current.indisponivel).toBe(true)
  })
})

describe('AvisoMapaBase', () => {
  it('avisa em linguagem clara que o resto continua funcionando e oferece nova tentativa', () => {
    const tentar = vi.fn()
    render(<AvisoMapaBase aoTentarNovamente={tentar} />)
    const aviso = screen.getByRole('status')
    expect(aviso.textContent).toMatch(/Mapa base indisponível/)
    expect(aviso.textContent).toMatch(/lixeiras, os filtros e as prioridades continuam funcionando/)
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }))
    expect(tentar).toHaveBeenCalledTimes(1)
  })
})
