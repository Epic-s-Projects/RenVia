import { describe, expect, it } from 'vitest'
import { editarTelefone, mascararTelefone, telefoneCompleto } from './telefone'

describe('mascararTelefone', () => {
  it('digitação progressiva, dígito a dígito', () => {
    const passos = '19982501287'.split('').map((_, i) => mascararTelefone('19982501287'.slice(0, i + 1)))
    expect(passos).toEqual([
      '(1',
      '(19',
      '(19) 9',
      '(19) 98',
      '(19) 982',
      '(19) 9825',
      '(19) 98250',
      '(19) 98250-1',
      '(19) 98250-12',
      '(19) 98250-128',
      '(19) 98250-1287',
    ])
  })

  it('exemplo do enunciado', () => {
    expect(mascararTelefone('19982501287')).toBe('(19) 98250-1287')
  })

  it('limita a 11 dígitos: o excedente é descartado', () => {
    expect(mascararTelefone('199825012879')).toBe('(19) 98250-1287')
    expect(mascararTelefone('19982501287123456')).toBe('(19) 98250-1287')
  })

  it('remove tudo que não é dígito (colagem com e sem formatação)', () => {
    expect(mascararTelefone('(19) 98250-1287')).toBe('(19) 98250-1287')
    expect(mascararTelefone('19 98250 1287')).toBe('(19) 98250-1287')
    expect(mascararTelefone('19.98250.1287')).toBe('(19) 98250-1287')
    expect(mascararTelefone('abc19-xyz98250/1287!')).toBe('(19) 98250-1287')
    expect(mascararTelefone('  (19)98250-1287  ')).toBe('(19) 98250-1287')
  })

  it('vazio, só letras e só símbolos viram vazio', () => {
    expect(mascararTelefone('')).toBe('')
    expect(mascararTelefone('abc')).toBe('')
    expect(mascararTelefone('()- ')).toBe('')
  })

  it('é idempotente', () => {
    for (const t of ['1', '19', '199', '1998250', '19982501', '19982501287']) {
      const uma = mascararTelefone(t)
      expect(mascararTelefone(uma)).toBe(uma)
    }
  })
})

describe('telefoneCompleto', () => {
  it('só o celular inteiro, na máscara', () => {
    expect(telefoneCompleto('(19) 98250-1287')).toBe(true)
    expect(telefoneCompleto('(19) 98250-128')).toBe(false) // incompleto
    expect(telefoneCompleto('(19) 3000-0000')).toBe(false) // fixo de 10 dígitos
    expect(telefoneCompleto('19982501287')).toBe(false) // sem máscara
    expect(telefoneCompleto('(19) 98250-12877')).toBe(false)
    expect(telefoneCompleto('')).toBe(false)
  })
})

describe('editarTelefone (cursor, apagar e colar)', () => {
  it('digitar no fim: acrescenta o dígito e deixa o cursor no fim', () => {
    expect(editarTelefone('(19) 9', '(19) 98', 7)).toEqual({ valor: '(19) 98', cursor: 7 })
    expect(editarTelefone('', '1', 1)).toEqual({ valor: '(1', cursor: 2 })
  })

  it('o 3º dígito abre ") " e o cursor fica depois do dígito, não antes da máscara', () => {
    expect(editarTelefone('(19', '(193', 4)).toEqual({ valor: '(19) 3', cursor: 6 })
  })

  it('letra digitada é rejeitada e o cursor não anda', () => {
    expect(editarTelefone('(19) 98', '(19) 98x', 8)).toEqual({ valor: '(19) 98', cursor: 7 })
    expect(editarTelefone('(19) 98', '(19) x98', 6)).toEqual({ valor: '(19) 98', cursor: 3 })
  })

  it('11º dígito entra; o 12º é impedido', () => {
    expect(editarTelefone('(19) 98250-128', '(19) 98250-1287', 15)).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
    expect(editarTelefone('(19) 98250-1287', '(19) 98250-12879', 16)).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
  })

  it('Backspace comum apaga o último dígito', () => {
    expect(editarTelefone('(19) 98250-1287', '(19) 98250-128', 14, 'deleteContentBackward')).toEqual({ valor: '(19) 98250-128', cursor: 14 })
    expect(editarTelefone('(19) 9', '(19) ', 5, 'deleteContentBackward')).toEqual({ valor: '(19', cursor: 3 })
    expect(editarTelefone('(1', '(', 1, 'deleteContentBackward')).toEqual({ valor: '', cursor: 0 })
  })

  it('Backspace logo depois de um caractere da máscara apaga o dígito vizinho (não trava)', () => {
    // "(19) |98250-1287": Backspace tira o espaço; sem tratamento a máscara o devolveria e nada mudaria.
    expect(editarTelefone('(19) 98250-1287', '(19)98250-1287', 4, 'deleteContentBackward')).toEqual({ valor: '(19) 82501-287', cursor: 2 })
  })

  it('sem inputType (navegador antigo) a máscara só se refaz, sem apagar dígito', () => {
    expect(editarTelefone('(19) 98250-1287', '(19)98250-1287', 4)).toEqual({ valor: '(19) 98250-1287', cursor: 3 })
  })

  it('Backspace no hífen apaga o dígito antes dele', () => {
    // "(19) 98250-|1287" -> Backspace remove o "-"; o dígito 0 (5º) é que sai.
    const r = editarTelefone('(19) 98250-1287', '(19) 982501287', 10, 'deleteContentBackward')
    expect(r.valor).toBe('(19) 98251-287')
    expect(r.cursor).toBe(9)
  })

  it('Delete logo antes de um caractere da máscara apaga o dígito seguinte', () => {
    // "(19|) 98250-1287": Delete tira o ")"; o próximo dígito (9) é que sai.
    const r = editarTelefone('(19) 98250-1287', '(19 98250-1287', 3, 'deleteContentForward')
    expect(r.valor).toBe('(19) 82501-287')
    expect(r.cursor).toBe(3)
  })

  it('apagar um dígito no MEIO reflui os demais e mantém o cursor no lugar', () => {
    // "(19) 98|250-1287": Backspace apaga o "8".
    const r = editarTelefone('(19) 98250-1287', '(19) 9250-1287', 6, 'deleteContentBackward')
    expect(r.valor).toBe('(19) 92501-287')
    expect(r.cursor).toBe(6)
  })

  it('digitar no MEIO insere o dígito e o cursor continua logo depois dele', () => {
    // "(19) 98|250-1287" + "7" na posição 7
    const r = editarTelefone('(19) 98250-1287', '(19) 987250-1287', 8, 'insertText')
    expect(r.valor).toBe('(19) 98725-0128') // o último dígito (7) cai fora: limite de 11
    expect(r.cursor).toBe(8)
  })

  it('colar no campo vazio, com e sem formatação', () => {
    expect(editarTelefone('', '19982501287', 11, 'insertFromPaste')).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
    expect(editarTelefone('', '(19) 98250-1287', 15, 'insertFromPaste')).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
    expect(editarTelefone('', 'tel: 19 98250 1287', 18, 'insertFromPaste')).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
  })

  it('colar os mesmos dígitos, sem máscara, sobre o valor selecionado não é tratado como Backspace', () => {
    expect(editarTelefone('(19) 98250-1287', '19982501287', 11, 'insertFromPaste')).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
  })

  it('colar mais de 11 dígitos corta o excedente', () => {
    expect(editarTelefone('', '1998250128799999', 16, 'insertFromPaste')).toEqual({ valor: '(19) 98250-1287', cursor: 15 })
  })

  it('selecionar tudo e colar substitui o valor', () => {
    expect(editarTelefone('(19) 98250-1287', '11911112222', 11, 'insertFromPaste')).toEqual({ valor: '(11) 91111-2222', cursor: 15 })
  })
})
