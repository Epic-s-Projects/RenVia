import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { lixeiraResumo, paginaUnica, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { LixeirasPage } from './LixeirasPage'

/**
 * "Nova lixeira" aberta pela página: o código sugerido vem da lista JÁ carregada (sem endpoint novo) e o
 * cadastro sai pelo contrato atual. A sugestão não é reserva (FormularioLixeira.test.tsx).
 */
const lista = (...codigos: string[]) => (r: { metodo: string; url: string }) =>
  r.metodo === 'GET' && r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', codigos.map((codigo, i) => lixeiraResumo({ id: i + 1, codigo }))) : undefined

describe('Nova lixeira a partir da lista', () => {
  it('sugere o código seguinte ao maior da lista, e o cadastro leva Código → Descrição → Modelo', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = simularRede([lista('REN-001', 'REN-020'), (r) => (r.metodo === 'POST' ? resposta(201, { lixeira: {} }) : undefined)])
    renderizar(<LixeirasPage />, '/lixeiras', { usuario: USUARIOS.admin })
    await screen.findByText('REN-020')

    fireEvent.click(screen.getByRole('button', { name: /Nova lixeira/ }))
    const dialogo = within(await screen.findByRole('dialog'))
    expect((dialogo.getByLabelText(/^Código/) as HTMLInputElement).value).toBe('REN-021')

    fireEvent.change(dialogo.getByLabelText(/^Descrição/), { target: { value: 'Lixeira do corredor — Bloco A' } })
    fireEvent.change(dialogo.getByLabelText(/Modelo do recipiente/), { target: { value: 'pequeno' } })
    fireEvent.click(dialogo.getByRole('button', { name: /Criar lixeira/ }))

    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toEqual({
      codigo: 'REN-021', descricao: 'Lixeira do corredor — Bloco A', latitude: 0, longitude: 0,
      altura_util_mm: 260, zona_morta_mm: 20, volume_util_l: 10,
      limiar_atencao: 70, limiar_critico: 90, histerese_pct: 5, intervalo_envio_s: 900,
    })
  })

  it('sem lixeiras cadastradas, não há sugestão', async () => {
    simularRede([lista()])
    renderizar(<LixeirasPage />, '/lixeiras', { usuario: USUARIOS.admin })
    fireEvent.click(await screen.findByRole('button', { name: /Nova lixeira/ }))
    const dialogo = within(await screen.findByRole('dialog'))
    expect((dialogo.getByLabelText(/^Código/) as HTMLInputElement).value).toBe('')
  })
})
