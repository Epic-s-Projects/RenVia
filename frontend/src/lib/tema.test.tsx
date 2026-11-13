import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { CHAVE_TEMA, COR_BARRA, definirTema, interpretarTema, lerTemaSalvo, sincronizarTema, temaAtual, useTema } from './tema'

/**
 * Regra de seleção do tema (Etapa 26). O RenVia NÃO acompanha o Windows: o que decide é só a escolha
 * salva do usuário; sem escolha, ou com escolha inválida, é claro.
 */

const raiz = () => document.documentElement

/** Simula "Windows em modo escuro": matchMedia diz que o sistema prefere escuro. */
function sistemaEmModoEscuro() {
  vi.stubGlobal(
    'matchMedia',
    (consulta: string) => ({
      matches: consulta.includes('prefers-color-scheme: dark'),
      media: consulta,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  )
  window.matchMedia = globalThis.matchMedia
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('interpretarTema', () => {
  it.each([
    ['claro', 'claro'],
    ['escuro', 'escuro'],
    ['dark', 'claro'],
    ['ESCURO', 'claro'],
    ['', 'claro'],
    ['  escuro', 'claro'],
    [null, 'claro'],
    [undefined, 'claro'],
    [1, 'claro'],
    [{ tema: 'escuro' }, 'claro'],
  ])('%j → %s (só o valor exato "escuro" liga o escuro)', (valor, esperado) => {
    expect(interpretarTema(valor)).toBe(esperado)
  })
})

describe('primeira visita e preferência salva', () => {
  it('sem preferência salva: claro', () => {
    expect(lerTemaSalvo()).toBe('claro')
    sincronizarTema()
    expect(temaAtual()).toBe('claro')
    expect(raiz().classList.contains('dark')).toBe(false)
  })

  it('Windows em Dark, sem escolha do usuário: continua Light', () => {
    sistemaEmModoEscuro()
    expect(window.matchMedia('(prefers-color-scheme: dark)').matches).toBe(true)
    sincronizarTema()
    expect(temaAtual()).toBe('claro')
    expect(raiz().classList.contains('dark')).toBe(false)
  })

  it('Windows em Dark, RenVia escolhido como Light: Light', () => {
    sistemaEmModoEscuro()
    definirTema('claro')
    sincronizarTema()
    expect(temaAtual()).toBe('claro')
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('claro')
  })

  it('Windows em Light, RenVia escolhido como Dark: Dark', () => {
    definirTema('escuro')
    expect(window.matchMedia('(prefers-color-scheme: dark)').matches).toBe(false)
    expect(temaAtual()).toBe('escuro')
    expect(raiz().classList.contains('dark')).toBe(true)
  })

  it('preferência salva como escuro é aplicada ao montar (sincronizarTema)', () => {
    localStorage.setItem(CHAVE_TEMA, 'escuro')
    sincronizarTema()
    expect(temaAtual()).toBe('escuro')
  })

  it.each(['dark', 'light', 'sistema', '{"tema":"escuro"}', '1', ''])('preferência corrompida (%j): claro', (lixo) => {
    localStorage.setItem(CHAVE_TEMA, lixo)
    raiz().classList.add('dark') // a classe de uma página anterior não pode "colar"
    sincronizarTema()
    expect(lerTemaSalvo()).toBe('claro')
    expect(temaAtual()).toBe('claro')
    expect(raiz().classList.contains('dark')).toBe(false)
  })
})

describe('escolha manual', () => {
  it('escolher Dark aplica a classe, grava e atualiza a cor da barra do navegador', () => {
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = COR_BARRA.claro
    document.head.append(meta)

    definirTema('escuro')
    expect(raiz().classList.contains('dark')).toBe(true)
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('escuro')
    expect(meta.content).toBe(COR_BARRA.escuro)

    definirTema('claro')
    expect(raiz().classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('claro')
    expect(meta.content).toBe(COR_BARRA.claro)
    meta.remove()
  })

  it('persiste após recarregar: uma nova leitura do armazenamento volta ao que foi escolhido', () => {
    definirTema('escuro')
    raiz().classList.remove('dark') // simula o documento novo, de um carregamento limpo
    sincronizarTema()
    expect(temaAtual()).toBe('escuro')
  })

  it('o hook acompanha a troca e re-renderiza', () => {
    const { result } = renderHook(() => useTema())
    expect(result.current.tema).toBe('claro')
    act(() => result.current.definir('escuro'))
    expect(result.current.tema).toBe('escuro')
    act(() => result.current.definir('claro'))
    expect(result.current.tema).toBe('claro')
  })

  it('a troca em outra aba (evento storage) chega a esta', () => {
    const { result } = renderHook(() => useTema())
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: CHAVE_TEMA, newValue: 'escuro' }))
    })
    expect(result.current.tema).toBe('escuro')
    expect(raiz().classList.contains('dark')).toBe(true)
    // Outra chave não mexe no tema; limpar o armazenamento (key null) volta ao padrão.
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'outra', newValue: 'claro' }))
    })
    expect(result.current.tema).toBe('escuro')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
    })
    expect(result.current.tema).toBe('claro')
  })
})

describe('armazenamento indisponível', () => {
  function bloquearArmazenamento() {
    const erro = () => {
      throw new DOMException('bloqueado', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(erro)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(erro)
  }

  it('ler falha: claro, sem lançar', () => {
    bloquearArmazenamento()
    expect(() => lerTemaSalvo()).not.toThrow()
    expect(lerTemaSalvo()).toBe('claro')
    expect(() => sincronizarTema()).not.toThrow()
    expect(temaAtual()).toBe('claro')
  })

  it('gravar falha: o tema vale em memória (na aba), sem travar', () => {
    bloquearArmazenamento()
    expect(() => definirTema('escuro')).not.toThrow()
    expect(temaAtual()).toBe('escuro')
    expect(raiz().classList.contains('dark')).toBe(true)
    const { result } = renderHook(() => useTema())
    expect(result.current.tema).toBe('escuro')
  })
})
