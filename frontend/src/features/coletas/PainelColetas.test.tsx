import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { Coleta } from '@/api/tipos'
import { erroApi, lixeiraDetalhe, resposta } from '@/test/fabricas'
import { renderizar, simularRede } from '@/test/ambiente'
import { dataLocalParaIso } from './apresentacao'
import { PainelColetas } from './PainelColetas'

const coleta = (sobrescrever: Partial<Coleta> = {}): Coleta => ({
  id: 12,
  lixeira_id: 1,
  origem: 'manual',
  ocorrida_em: '2026-11-09T14:00:00.000Z',
  ocupacao_antes: 92,
  peso_antes_kg: null,
  usuario: { id: 3, name: 'Operadora' },
  evento_id: null,
  registrada_em: '2026-11-09T14:00:00.000Z',
  ...sobrescrever,
})

const vazio = resposta(200, { coletas: [], paginacao: { pagina: 1, por_pagina: 8, total: 0, ultima_pagina: 1 } })
const historico = (r: { metodo: string; url: string }) => (r.metodo === 'GET' && r.url.includes('/coletas') ? vazio.clone() : undefined)

function preparar(postar: () => Response) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede([(r) => (r.metodo === 'POST' ? postar() : undefined), historico])
  renderizar(<PainelColetas lixeira={lixeiraDetalhe()} alertasAbertos={1} />)
  return vistas
}

const postsFeitos = (vistas: { metodo: string }[]) => vistas.filter((v) => v.metodo === 'POST').length

describe('registro de coleta manual', () => {
  it('antes de enviar, avisa que o servidor resolve os alertas abertos, com motivo "coleta"', async () => {
    preparar(() => resposta(201, { coleta: coleta() }))
    expect(await screen.findByText(/O alerta aberto desta lixeira será resolvido/)).toBeTruthy()
  })

  it('duplo clique envia UMA requisição só', async () => {
    const vistas = preparar(() => resposta(201, { coleta: coleta() }))
    const botao = await screen.findByRole('button', { name: /Registrar coleta/ })
    fireEvent.click(botao)
    fireEvent.click(botao)
    fireEvent.click(botao)
    await screen.findByText(/Coleta registrada em/)
    expect(postsFeitos(vistas)).toBe(1)
  })

  it('201: coleta nova, mostra a ocupação de antes', async () => {
    preparar(() => resposta(201, { coleta: coleta({ ocupacao_antes: 92 }) }))
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    expect(await screen.findByText(/Coleta registrada em/)).toBeTruthy()
    expect(screen.getByText('92%')).toBeTruthy()
  })

  it('200 (deduplicação em 60 s) NÃO é erro: informa que já estava registrada', async () => {
    preparar(() => resposta(200, { coleta: coleta() }))
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    expect(await screen.findByText(/Coleta já existente/)).toBeTruthy()
    expect(screen.getByText(/nada foi gravado de novo/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('422 sem_leitura: explica em linguagem de gente, sem expor o código técnico', async () => {
    preparar(() => erroApi(422, 'sem_leitura', 'Não há leitura anterior'))
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    const aviso = await screen.findByRole('alert')
    expect(aviso.textContent).toMatch(/Ainda não existe uma medição anterior/)
    expect(aviso.textContent).toMatch(/não inventa esse valor/)
    expect(aviso.textContent).not.toMatch(/sem_leitura/)
  })

  it('422 de validação do horário aparece junto ao campo', async () => {
    preparar(() => erroApi(422, 'validacao_falhou', 'inválido', { ocorrida_em: ['ocorrida_em deve estar entre 30 dias atrás e 5 minutos à frente.'] }))
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    expect(await screen.findByText(/entre 30 dias atrás e 5 minutos à frente/)).toBeTruthy()
  })

  it('manda ocorrida_em em UTC com Z quando o horário é informado; sem horário, sem corpo', async () => {
    const vistas = preparar(() => resposta(201, { coleta: coleta() }))
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    await screen.findByText(/Coleta registrada em/)
    expect(vistas.find((v) => v.metodo === 'POST')?.corpo).toBeUndefined()

    fireEvent.change(screen.getByLabelText(/Quando ocorreu/), { target: { value: '2026-11-09T11:00' } })
    fireEvent.click(screen.getByRole('button', { name: /Registrar coleta/ }))
    await waitFor(() => expect(postsFeitos(vistas)).toBe(2))
    expect(vistas.filter((v) => v.metodo === 'POST')[1]?.corpo).toEqual({ ocorrida_em: '2026-11-09T14:00:00.000Z' }) // 11:00 em São Paulo (UTC−3)
  })
})

describe('histórico de coletas', () => {
  it('sem coletas: estado vazio que explica', async () => {
    preparar(() => resposta(201, { coleta: coleta() }))
    expect(await screen.findByText('Nenhuma coleta registrada')).toBeTruthy()
  })

  it('lista a coleta com ocupação de antes; peso nulo vira "—", não 0 kg', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([
      (r) =>
        r.metodo === 'GET' && r.url.includes('/coletas')
          ? resposta(200, { coletas: [coleta()], paginacao: { pagina: 1, por_pagina: 8, total: 1, ultima_pagina: 1 } })
          : undefined,
    ])
    const { container } = renderizar(<PainelColetas lixeira={lixeiraDetalhe()} alertasAbertos={0} />)
    expect(await screen.findByText('92%')).toBeTruthy()
    expect(container.textContent).not.toMatch(/0\s*kg/)
    expect(screen.getByText(/Não há alertas abertos agora/)).toBeTruthy()
  })
})

describe('dataLocalParaIso', () => {
  it('converte o horário local do campo para UTC com Z e milissegundos', () => {
    expect(dataLocalParaIso('2026-11-09T11:00')).toBe('2026-11-09T14:00:00.000Z')
  })

  it('texto inválido vira null', () => {
    expect(dataLocalParaIso('')).toBeNull()
    expect(dataLocalParaIso('ontem')).toBeNull()
  })
})
