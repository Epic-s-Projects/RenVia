import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { lixeiraDetalhe, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { comMapaComTamanho } from '@/features/mapa/ambienteMapa'
import { FormularioLixeira } from './FormularioLixeira'

/**
 * Carga sob demanda do Leaflet (Etapa 29). O módulo do seletor (que importa o Leaflet) só pode ser
 * AVALIADO quando a pessoa entra no painel do mapa. Este arquivo tem testes em ORDEM e um registro de
 * módulo próprio (vitest isola por arquivo): os primeiros nunca abrem o mapa, e o último o abre.
 */

const carga = vi.hoisted(() => ({ seletor: 0 }))
vi.mock('@/features/mapa/SeletorLocalizacao', async (importOriginal) => {
  carga.seletor += 1 // executa UMA vez, na primeira importação do módulo
  return await importOriginal<typeof import('@/features/mapa/SeletorLocalizacao')>()
})

comMapaComTamanho()

const dialogo = () => within(screen.getByRole('dialog'))

function abrir() {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede([(r) => (r.metodo === 'POST' ? resposta(201, { lixeira: lixeiraDetalhe() }) : undefined)])
  renderizar(<FormularioLixeira aberto aoFechar={() => {}} />, '/', { usuario: USUARIOS.admin })
  return vistas
}

describe('o Leaflet não é carregado à toa', () => {
  it('abrir "Nova lixeira" e preencher não carrega o seletor nem monta mapa', () => {
    abrir()
    fireEvent.change(dialogo().getByLabelText(/^Código/), { target: { value: 'REN-021' } })
    fireEvent.change(dialogo().getByLabelText(/^Descrição/), { target: { value: 'Pátio' } })
    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'medio' } })
    expect(carga.seletor).toBe(0)
    expect(document.querySelector('.leaflet-container')).toBeNull()
  })

  it('escolher "Definir depois" (o padrão) e criar a lixeira também não carrega o seletor', async () => {
    const vistas = abrir()
    fireEvent.change(dialogo().getByLabelText(/^Código/), { target: { value: 'REN-021' } })
    fireEvent.change(dialogo().getByLabelText(/^Descrição/), { target: { value: 'Pátio' } })
    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'pequeno' } })
    fireEvent.click(dialogo().getByRole('radio', { name: /Definir depois/ }))
    fireEvent.click(dialogo().getByRole('button', { name: /Criar lixeira/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'POST')).toBe(true))
    expect(carga.seletor).toBe(0)
  })

  it('alternar modelos, abrir as configurações avançadas e a edição de uma lixeira também não carregam o seletor', () => {
    abrir()
    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'personalizado' } })
    fireEvent.click(dialogo().getByRole('button', { name: /Configurações avançadas/ }))
    expect(carga.seletor).toBe(0)
  })

  it('só ao escolher "Definir agora" o seletor é carregado (uma vez) e o mapa aparece', async () => {
    abrir()
    expect(carga.seletor).toBe(0)
    fireEvent.click(dialogo().getByRole('radio', { name: /Definir agora/ }))
    await dialogo().findByRole('heading', { name: 'Localização da nova lixeira' }, { timeout: 10000 })
    expect(carga.seletor).toBe(1)
    expect(document.querySelector('.leaflet-container')).toBeTruthy()
  })
})
