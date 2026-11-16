import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { InputTelefone } from './InputTelefone'

function Teste({ inicial = '' }: { inicial?: string }) {
  const [v, setV] = useState(inicial)
  return <InputTelefone aria-label="Telefone" value={v} onValueChange={setV} />
}

const campo = () => screen.getByLabelText('Telefone') as HTMLInputElement

/**
 * Simula uma edição do navegador: grava o texto novo e a posição do cursor e dispara `input` com o
 * `inputType` real. Passa pelo setter do protótipo para o React perceber a mudança (como o
 * testing-library faz).
 */
function editar(texto: string, cursor: number, inputType: string) {
  const el = campo()
  el.focus()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, texto)
  el.setSelectionRange(cursor, cursor)
  fireEvent.input(el, { inputType })
}

describe('InputTelefone', () => {
  it('é texto com teclado numérico e mostra o placeholder', () => {
    render(<Teste />)
    expect(campo().type).toBe('text')
    expect(campo().inputMode).toBe('numeric')
    expect(campo().placeholder).toBe('(00) 00000-0000')
    expect(campo().maxLength).toBe(-1) // sem maxLength: a colagem é cortada pela máscara, não pelo navegador
  })

  it('digitação progressiva, uma tecla por vez, com o cursor sempre no fim', () => {
    render(<Teste />)
    let texto = ''
    for (const d of '19982501287') {
      editar(texto + d, texto.length + 1, 'insertText')
      texto = campo().value
      expect(campo().selectionStart).toBe(texto.length)
    }
    expect(campo().value).toBe('(19) 98250-1287')
  })

  it('o 12º dígito e as letras não entram', () => {
    render(<Teste inicial="(19) 98250-1287" />)
    editar('(19) 98250-12879', 16, 'insertText')
    expect(campo().value).toBe('(19) 98250-1287')
    editar('(19) 98250-1287x', 16, 'insertText')
    expect(campo().value).toBe('(19) 98250-1287')
  })

  it('colar com e sem formatação, com lixo no meio', () => {
    for (const colado of ['19982501287', '(19) 98250-1287', 'tel 19-98250.1287']) {
      const { unmount } = render(<Teste />)
      editar(colado, colado.length, 'insertFromPaste')
      expect(campo().value).toBe('(19) 98250-1287')
      unmount()
    }
  })

  it('Backspace apaga o último dígito; depois de um caractere da máscara apaga o dígito vizinho', () => {
    render(<Teste inicial="(19) 98250-1287" />)
    editar('(19) 98250-128', 14, 'deleteContentBackward')
    expect(campo().value).toBe('(19) 98250-128')

    // "(19) |98250-128": Backspace removeria só o espaço; o campo não pode travar.
    editar('(19)98250-128', 4, 'deleteContentBackward')
    expect(campo().value).toBe('(19) 82501-28')
    expect(campo().selectionStart).toBe(2)
  })

  it('Delete antes de um caractere da máscara apaga o dígito seguinte', () => {
    render(<Teste inicial="(19) 98250-1287" />)
    editar('(19 98250-1287', 3, 'deleteContentForward')
    expect(campo().value).toBe('(19) 82501-287')
    expect(campo().selectionStart).toBe(3)
  })

  it('editar no MEIO mantém o cursor no lugar (não pula para o fim)', () => {
    render(<Teste inicial="(19) 98250-1287" />)
    // apaga o "8" de "(19) 98|250-1287"
    editar('(19) 9250-1287', 6, 'deleteContentBackward')
    expect(campo().value).toBe('(19) 92501-287')
    expect(campo().selectionStart).toBe(6)
    expect(campo().selectionEnd).toBe(6)
  })

  it('apagar tudo deixa o campo vazio', () => {
    render(<Teste inicial="(19" />)
    editar('(1', 2, 'deleteContentBackward')
    editar('(', 1, 'deleteContentBackward')
    expect(campo().value).toBe('')
  })
})
