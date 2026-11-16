import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { comMapaComTamanho } from './ambienteMapa'
import { SeletorLocalizacao } from './SeletorLocalizacao'

/**
 * Modo `selecao` do seletor (Etapa 29): lixeira ainda inexistente. Não tem id, não faz PATCH nem POST e
 * não persiste nada: só devolve a coordenada confirmada. O modo `edicao` tem a suíte própria em
 * SeletorLocalizacao.test.tsx (intacta). Uma só implementação de clique, arraste, digitação e validação
 * atende os dois: aqui se prova que o painel a usa.
 */

comMapaComTamanho()

const lat = () => screen.getByLabelText(/^Latitude/) as HTMLInputElement
const lng = () => screen.getByLabelText(/^Longitude/) as HTMLInputElement
const usar = () => screen.getByRole('button', { name: 'Usar esta localização' }) as HTMLButtonElement
const digitar = (a: string, b: string) => {
  fireEvent.change(lat(), { target: { value: a } })
  fireEvent.change(lng(), { target: { value: b } })
}

function abrirPainel(inicial: { latitude: number; longitude: number } | null = null) {
  const aoConfirmar = vi.fn()
  const aoVoltar = vi.fn()
  const vistas = simularRede([])
  renderizar(<SeletorLocalizacao modo="selecao" inicial={inicial} aoConfirmar={aoConfirmar} aoVoltar={aoVoltar} />, '/', { usuario: USUARIOS.admin })
  return { aoConfirmar, aoVoltar, vistas }
}

describe('modo seleção', () => {
  it('é um painel, não um diálogo: sem role=dialog próprio, e o mapa é o mesmo componente do modo edição', () => {
    abrirPainel()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Localização da nova lixeira' })).toBeTruthy()
    expect(document.querySelector('.leaflet-container')).toBeTruthy()
    expect(screen.getByLabelText(/^Latitude/)).toBeTruthy()
    expect(screen.getByLabelText(/^Longitude/)).toBeTruthy()
  })

  it('sem ponto inicial: campos vazios, "Usar" desabilitado, dica de clique', () => {
    abrirPainel()
    expect(lat().value).toBe('')
    expect(lng().value).toBe('')
    expect(usar().disabled).toBe(true)
    expect(screen.getByText('Ainda não há ponto escolhido.')).toBeTruthy()
  })

  it('com ponto inicial (o já confirmado): parte dele, com marcador', () => {
    abrirPainel({ latitude: -22.376, longitude: -47.37 })
    expect(lat().value).toBe('-22.376')
    expect(lng().value).toBe('-47.37')
    expect(document.querySelectorAll('.seletor-pino-renvia')).toHaveLength(1)
    expect(usar().disabled).toBe(false)
  })

  it('o ponto inicial (0, 0) não conta como ponto: é a sentinela de "sem localização"', () => {
    abrirPainel({ latitude: 0, longitude: 0 })
    expect(lat().value).toBe('')
    expect(usar().disabled).toBe(true)
  })

  it('"Usar esta localização" devolve o par e NÃO faz requisição nenhuma', () => {
    const { aoConfirmar, vistas } = abrirPainel()
    digitar('-22,376053', '-47,370109')
    fireEvent.click(usar())
    expect(aoConfirmar).toHaveBeenCalledTimes(1)
    expect(aoConfirmar).toHaveBeenCalledWith({ latitude: -22.376053, longitude: -47.370109 })
    expect(vistas).toHaveLength(0)
  })

  it('"Voltar" não confirma nada e não faz requisição', () => {
    const { aoConfirmar, aoVoltar, vistas } = abrirPainel()
    digitar('-22,376053', '-47,370109')
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(aoVoltar).toHaveBeenCalledTimes(1)
    expect(aoConfirmar).not.toHaveBeenCalled()
    expect(vistas).toHaveLength(0)
  })

  it('o clique no mapa escolhe o ponto (a mesma implementação do modo edição)', async () => {
    const { aoConfirmar } = abrirPainel()
    fireEvent.click(document.querySelector('.leaflet-container')!, { clientX: 400, clientY: 300 })
    await vi.waitFor(() => expect(lat().value).not.toBe(''))
    fireEvent.click(usar())
    expect(aoConfirmar).toHaveBeenCalledTimes(1)
  })

  it('valida como a edição: (0, 0), faixa e mais de 6 casas nunca são devolvidos', () => {
    const { aoConfirmar } = abrirPainel()
    for (const [a, b] of [['0', '0'], ['91', '10'], ['10', '181'], ['10,1234567', '10'], ['x', 'y']]) {
      digitar(a!, b!)
      expect(usar().disabled).toBe(true)
      fireEvent.submit(document.querySelector('[data-painel="localizacao"]')!)
    }
    expect(aoConfirmar).not.toHaveBeenCalled()
  })

  it('o painel tem nome acessível (aria-labelledby) e o mapa também', () => {
    abrirPainel()
    const regiao = document.querySelector('[data-painel="localizacao"]')!
    expect(regiao.getAttribute('aria-labelledby')).toBe('seletor-titulo')
    expect(document.querySelector('.leaflet-container')?.getAttribute('aria-label')).toBe('Mapa para escolher a localização')
  })
})
