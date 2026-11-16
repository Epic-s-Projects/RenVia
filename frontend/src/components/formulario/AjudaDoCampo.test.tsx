import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Campo } from './Campo'

/**
 * AjudaDoCampo / Campo.ajuda: ícone "i" que abre um popover por clique, toque ou teclado (nunca só hover).
 * Hoje nenhuma tela o usa (o formulário de instalação deixou de pedir calibração de peso), mas o componente é
 * genérico e fica coberto aqui para uma futura tela técnica (ex.: calibração separada do HX711).
 */

const AJUDA = 'Texto de ajuda do campo de teste.'

/** Um campo com ajuda DENTRO de um Dialog, como nos formulários do RenVia. */
function Cenario({ aoFecharDialogo }: { aoFecharDialogo?: () => void }) {
  return (
    <Dialog open onOpenChange={(v) => !v && aoFecharDialogo?.()}>
      <DialogContent>
        <DialogTitle>Formulário</DialogTitle>
        <DialogDescription>Descrição</DialogDescription>
        <Campo rotulo="Campo técnico" obrigatorio ajuda={AJUDA}>
          {(p) => <Input {...p} />}
        </Campo>
        <Campo rotulo="Campo comum">{(p) => <Input {...p} />}</Campo>
      </DialogContent>
    </Dialog>
  )
}

const icone = () => screen.getByRole('button', { name: 'Ajuda: Campo técnico' })

afterEach(() => document.documentElement.classList.remove('dark'))

describe('AjudaDoCampo', () => {
  it('só o campo que pede ajuda tem o ícone; ele tem nome acessível e a ajuda começa FECHADA', () => {
    render(<Cenario />)
    expect(icone().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Ajuda: Campo comum' })).toBeNull()
    expect(screen.queryByText(AJUDA)).toBeNull()
  })

  it('o ícone fica FORA do rótulo: o campo continua achado pelo nome', () => {
    render(<Cenario />)
    expect(screen.getByLabelText(/^Campo técnico/).tagName).toBe('INPUT')
  })

  it('mouse: um clique abre; outro clique fecha', async () => {
    render(<Cenario />)
    fireEvent.click(icone())
    expect(await screen.findByText(AJUDA)).toBeTruthy()
    expect(icone().getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(icone())
    await waitFor(() => expect(screen.queryByText(AJUDA)).toBeNull())
  })

  it('teclado: abre com o clique que Enter/Espaço geram; Esc fecha SÓ a ajuda (o diálogo continua) e o foco volta ao ícone', async () => {
    let dialogoFechou = false
    render(<Cenario aoFecharDialogo={() => (dialogoFechou = true)} />)
    icone().focus()
    fireEvent.keyDown(icone(), { key: 'Enter' })
    fireEvent.click(icone())
    expect(await screen.findByText(AJUDA)).toBeTruthy()

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText(AJUDA)).toBeNull())
    expect(dialogoFechou).toBe(false)
    await waitFor(() => expect(document.activeElement).toBe(icone()))
  })

  it('toque (pointerdown + pointerup + click, sem hover): abre; tocar fora fecha', async () => {
    render(<Cenario />)
    fireEvent.pointerDown(icone(), { pointerType: 'touch', button: 0, isPrimary: true })
    fireEvent.pointerUp(icone(), { pointerType: 'touch', button: 0, isPrimary: true })
    fireEvent.click(icone())
    expect(await screen.findByText(AJUDA)).toBeTruthy()

    // No toque, o Radix confirma o "fora" no click que segue o pointerdown.
    const fora = screen.getByLabelText(/^Campo comum/)
    fireEvent.pointerDown(fora, { pointerType: 'touch', button: 0, isPrimary: true })
    fireEvent.pointerUp(fora, { pointerType: 'touch', button: 0, isPrimary: true })
    fireEvent.click(fora)
    await waitFor(() => expect(screen.queryByText(AJUDA)).toBeNull())
  })

  it('não depende de hover: passar o mouse por cima NÃO abre', () => {
    render(<Cenario />)
    fireEvent.mouseEnter(icone())
    fireEvent.mouseOver(icone())
    fireEvent.pointerEnter(icone(), { pointerType: 'mouse' })
    expect(screen.queryByText(AJUDA)).toBeNull()
  })

  it.each([['claro', false], ['escuro', true]])('tema %s: o popover é nomeado e não usa cor fixa', async (_, escuro) => {
    if (escuro) document.documentElement.classList.add('dark')
    render(<Cenario />)
    fireEvent.click(icone())
    const caixa = await screen.findByRole('dialog', { name: 'Ajuda sobre Campo técnico' })
    expect(caixa.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|bg-white|text-black/)
    expect(caixa.className).toMatch(/bg-popover/)
  })
})
