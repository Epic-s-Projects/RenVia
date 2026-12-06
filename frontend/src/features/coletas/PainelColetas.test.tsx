import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { Alerta, Coleta } from '@/api/tipos'
import { alerta, erroApi, lixeiraDetalhe, resposta } from '@/test/fabricas'
import { renderizar, simularRede } from '@/test/ambiente'
import { alertasResolvidosPelaColeta, dataLocalParaIso } from './apresentacao'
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

function preparar(postar: () => Response, alertas: Alerta[] = []) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede([(r) => (r.metodo === 'POST' ? postar() : undefined), historico])
  renderizar(<PainelColetas lixeira={lixeiraDetalhe()} alertasAbertos={alertas} />)
  return vistas
}

const postsFeitos = (vistas: { metodo: string }[]) => vistas.filter((v) => v.metodo === 'POST').length

describe('registro de coleta manual', () => {
  it('antes de enviar, avisa que o servidor resolve os alertas abertos, com motivo "coleta"', async () => {
    preparar(() => resposta(201, { coleta: coleta() }), [alerta()])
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

  it('422 sem_medicao_apos_coleta (lixeira real, 2ª coleta sem medição no meio): mostra a mensagem do servidor, não grava nada', async () => {
    const vistas = preparar(() => erroApi(422, 'sem_medicao_apos_coleta', 'Esta lixeira real já tem uma coleta registrada depois da última medição. Para registrar outra coleta, é necessária uma nova medição do dispositivo após a coleta anterior.'))
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    const aviso = await screen.findByRole('alert')
    expect(aviso.textContent).toMatch(/Falta uma nova medição para registrar outra coleta/)
    expect(aviso.textContent).toMatch(/necessária uma nova medição do dispositivo após a coleta anterior/)
    expect(aviso.textContent).not.toMatch(/sem_medicao_apos_coleta/)
    expect(postsFeitos(vistas)).toBe(1)
    expect(screen.queryByText(/Coleta registrada em/)).toBeNull()
  })

  it.each([
    ['simulado', /simulada.*0 %.*valor derivado da coleta, não uma\s+leitura do sensor/s],
    ['real', /real.*não cria leitura nem zera a ocupação.*aguardando confirmação/s],
  ] as const)('explica o efeito da coleta numa lixeira %s', async (origem, esperado) => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([historico])
    renderizar(<PainelColetas lixeira={lixeiraDetalhe({ origem })} alertasAbertos={[]} />)
    expect((await screen.findByTestId('efeito-da-coleta')).textContent).toMatch(esperado)
  })

  it('sem dispositivo instalado, não promete nenhum efeito sobre a ocupação', async () => {
    simularRede([historico])
    renderizar(<PainelColetas lixeira={lixeiraDetalhe({ origem: 'sem_dispositivo' })} alertasAbertos={[]} />)
    await screen.findByRole('button', { name: /Registrar coleta/ })
    expect(screen.queryByTestId('efeito-da-coleta')).toBeNull()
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
    const { container } = renderizar(<PainelColetas lixeira={lixeiraDetalhe()} alertasAbertos={[]} />)
    expect(await screen.findByText('92%')).toBeTruthy()
    expect(container.textContent).not.toMatch(/0\s*kg/)
    expect(screen.getByText(/Não há alertas abertos agora/)).toBeTruthy()
  })

  it('"Histórico de coletas": coleta por RFID mostra data/hora, operador, origem RFID e ocupação antes, cada um em sua coluna', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    simularRede([
      (r) =>
        r.metodo === 'GET' && r.url.includes('/coletas')
          ? resposta(200, {
              coletas: [coleta({ id: 30, origem: 'rfid', ocupacao_antes: 59, usuario: { id: 3, name: 'Operador FHO' }, evento_id: 7 })],
              paginacao: { pagina: 1, por_pagina: 8, total: 1, ultima_pagina: 1 },
            })
          : undefined,
    ])
    renderizar(<PainelColetas lixeira={lixeiraDetalhe()} alertasAbertos={[]} />)
    expect(await screen.findByText('Histórico de coletas')).toBeTruthy()
    const linha = (await screen.findByText('Operador FHO')).closest('tr') as HTMLElement
    const celulas = within(linha).getAllByRole('cell').map((c) => c.textContent)
    expect(celulas[1]).toBe('Operador FHO')
    expect(celulas[2]).toBe('RFID')
    expect(celulas[3]).toBe('59%')
    for (const rotulo of ['Data e hora', 'Operador', 'Origem', 'Ocupação antes']) {
      expect(screen.getByRole('columnheader', { name: rotulo })).toBeTruthy()
    }
    // O UID do cartão nunca chega à tela (a API não o devolve).
    expect(document.body.textContent).not.toMatch(/769F8C06/)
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

describe('confirmação específica quando há alertas abertos a encerrar (Etapa 22, ajuste da decisão 7)', () => {
  const critico = alerta({ id: 1, severidade: 'critico', tipo: 'nivel_critico', aberto_em: '2026-11-02T17:00:00.000Z', valor_disparo: 95 })
  const atencao = alerta({ id: 2, severidade: 'atencao', aberto_em: '2026-11-02T16:00:00.000Z', valor_disparo: 72 })

  it('com alertas abertos, pede confirmação nomeando quantos e quais, e NÃO envia antes de confirmar', async () => {
    const vistas = preparar(() => resposta(201, { coleta: coleta() }), [critico, atencao])
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))

    const dialogo = await screen.findByRole('dialog')
    expect(dialogo.textContent).toMatch(/encerrar 2 alertas de REN-001/)
    const lista = within(dialogo).getByRole('list', { name: /Alertas que serão encerrados/ })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2)
    expect(lista.textContent).toMatch(/Crítico/)
    expect(lista.textContent).toMatch(/Atenção/)
    expect(lista.textContent).toMatch(/95%/)
    expect(postsFeitos(vistas)).toBe(0)
  })

  it('cancelar a confirmação não registra nada; confirmar registra UMA vez', async () => {
    const vistas = preparar(() => resposta(201, { coleta: coleta() }), [critico])
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(postsFeitos(vistas)).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: /Registrar coleta/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Registrar coleta e encerrar 1/ }))
    await screen.findByText(/Coleta registrada em/)
    expect(postsFeitos(vistas)).toBe(1)
  })

  it('sem alertas abertos, o fluxo segue direto, sem confirmação extra', async () => {
    const vistas = preparar(() => resposta(201, { coleta: coleta() }), [])
    fireEvent.click(await screen.findByRole('button', { name: /Registrar coleta/ }))
    await screen.findByText(/Coleta registrada em/)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(postsFeitos(vistas)).toBe(1)
  })

  it('horário informado ANTES de o alerta abrir: ele não será resolvido, então não há o que confirmar', async () => {
    const vistas = preparar(() => resposta(201, { coleta: coleta() }), [critico])
    fireEvent.change(await screen.findByLabelText(/Quando ocorreu/), { target: { value: '2026-11-02T10:00' } }) // 13:00 UTC, antes das 17:00 do alerta
    fireEvent.click(screen.getByRole('button', { name: /Registrar coleta/ }))
    await screen.findByText(/Coleta registrada em/)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(postsFeitos(vistas)).toBe(1)
  })
})

describe('alertasResolvidosPelaColeta (mesmo critério do ColetaService: abertos ATÉ ocorrida_em)', () => {
  const antes = alerta({ id: 1, aberto_em: '2026-11-02T10:00:00.000Z' })
  const depois = alerta({ id: 2, aberto_em: '2026-11-02T20:00:00.000Z' })
  const resolvido = alerta({ id: 3, estado: 'resolvido', aberto_em: '2026-11-02T09:00:00.000Z' })

  it('separa o que será resolvido do que continua aberto, e ignora o que já está resolvido', () => {
    const r = alertasResolvidosPelaColeta([antes, depois, resolvido], Date.parse('2026-11-02T15:00:00.000Z'))
    expect(r.resolvidos.map((a) => a.id)).toEqual([1])
    expect(r.continuamAbertos.map((a) => a.id)).toEqual([2])
  })

  it('o limite é inclusivo: aberto exatamente em ocorrida_em é resolvido', () => {
    expect(alertasResolvidosPelaColeta([antes], Date.parse('2026-11-02T10:00:00.000Z')).resolvidos).toHaveLength(1)
  })
})
