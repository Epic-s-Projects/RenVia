import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CHAVE_TEMA } from '@/lib/tema'
import { SeletorDeTema } from './SeletorDeTema'

/** Seletor de tema (Etapa 26): grupo de duas opções, acessível por teclado, com nome para leitor de tela. */

const claro = () => screen.getByRole('radio', { name: 'Tema claro' })
const escuro = () => screen.getByRole('radio', { name: 'Tema escuro' })
const html = () => document.documentElement

describe('SeletorDeTema', () => {
  it('é um grupo nomeado com as duas opções (sem "Sistema"), e o claro marcado na primeira visita', () => {
    render(<SeletorDeTema />)
    expect(screen.getByRole('radiogroup', { name: 'Tema da interface' })).toBeTruthy()
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(screen.queryByRole('radio', { name: /sistema/i })).toBeNull()
    expect(claro().getAttribute('aria-checked')).toBe('true')
    expect(escuro().getAttribute('aria-checked')).toBe('false')
  })

  it('clicar em Escuro aplica o tema na hora (classe no <html>), marca a opção e grava a escolha', () => {
    render(<SeletorDeTema />)
    fireEvent.click(escuro())
    expect(html().classList.contains('dark')).toBe(true)
    expect(escuro().getAttribute('aria-checked')).toBe('true')
    expect(claro().getAttribute('aria-checked')).toBe('false')
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('escuro')

    fireEvent.click(claro())
    expect(html().classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('claro')
  })

  it('tem UMA parada de Tab (a opção marcada); as setas trocam a opção e levam o foco junto', () => {
    render(<SeletorDeTema />)
    expect(claro().tabIndex).toBe(0)
    expect(escuro().tabIndex).toBe(-1)

    claro().focus()
    fireEvent.keyDown(claro(), { key: 'ArrowRight' })
    expect(html().classList.contains('dark')).toBe(true)
    expect(document.activeElement).toBe(escuro())
    expect(escuro().tabIndex).toBe(0)
    expect(claro().tabIndex).toBe(-1)

    fireEvent.keyDown(escuro(), { key: 'ArrowLeft' })
    expect(html().classList.contains('dark')).toBe(false)
    expect(document.activeElement).toBe(claro())

    // Dá a volta (do último para o primeiro) e ignora outras teclas.
    fireEvent.keyDown(claro(), { key: 'ArrowUp' })
    expect(html().classList.contains('dark')).toBe(true)
    fireEvent.keyDown(escuro(), { key: 'a' })
    expect(html().classList.contains('dark')).toBe(true)
  })

  it('os botões são botões de verdade (Enter e Espaço ativam) e têm nome acessível', () => {
    render(<SeletorDeTema sobre="conteudo" />)
    expect(escuro().tagName).toBe('BUTTON')
    expect(escuro().getAttribute('type')).toBe('button')
    expect(escuro().getAttribute('title')).toBe('Tema escuro')
    expect(escuro().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('duas instâncias (cabeçalho e login) ficam em acordo, pois o estado é o documento', () => {
    render(
      <>
        <SeletorDeTema />
        <SeletorDeTema sobre="conteudo" />
      </>,
    )
    const escuros = screen.getAllByRole('radio', { name: 'Tema escuro' })
    fireEvent.click(escuros[0]!)
    expect(escuros[1]!.getAttribute('aria-checked')).toBe('true')
  })
})
