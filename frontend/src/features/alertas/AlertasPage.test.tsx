import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { Alerta } from '@/api/tipos'
import { alerta, erroApi, resposta } from '@/test/fabricas'
import { renderizar, simularRede } from '@/test/ambiente'
import { AlertasPage } from './AlertasPage'

const paginacao = (total: number) => ({ pagina: 1, por_pagina: 15, total, ultima_pagina: 1 })
const lista = (...alertas: Alerta[]) => resposta(200, { alertas, paginacao: paginacao(alertas.length) })

describe('central de alertas: estados vazios explicam o que acontece', () => {
  it('nenhum alerta aberto é um estado normal, com explicação (não um painel vazio)', async () => {
    simularRede([(r) => (r.url.startsWith('/api/v1/alertas') ? lista() : r.url.startsWith('/api/v1/lixeiras') ? resposta(200, { lixeiras: [], paginacao: paginacao(0) }) : undefined)])
    renderizar(<AlertasPage />, '/alertas')
    expect((await screen.findAllByText('Nenhum alerta aberto')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Um alerta abre quando uma leitura atinge o limiar/).length).toBeGreaterThan(0)
  })

  it('só histórico: episódios resolvidos aparecem com duração, motivo e SEM botão de reconhecer', async () => {
    const resolvido = alerta({
      id: 244,
      estado: 'resolvido',
      severidade: 'critico',
      tipo: 'nivel_critico',
      resolvido_em: '2026-11-02T18:15:00.000Z',
      motivo_resolucao: 'histerese',
      duracao_s: 4497,
      valor_disparo: 91,
    })
    simularRede([
      (r) => (r.url.includes('situacao=aberto') ? lista() : undefined),
      (r) => (r.url.startsWith('/api/v1/alertas') ? lista(resolvido) : undefined),
      (r) => (r.url.startsWith('/api/v1/lixeiras') ? resposta(200, { lixeiras: [], paginacao: paginacao(0) }) : undefined),
    ])
    renderizar(<AlertasPage />, '/alertas')
    expect(await screen.findByText('1 h 14 min')).toBeTruthy()
    expect(screen.getByText(/Ocupação caiu abaixo do limiar de fechamento/)).toBeTruthy()
    expect(screen.getByText('Resolvido')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Reconhecer/ })).toBeNull()
  })

  it('filtro sem resultado oferece limpar', async () => {
    simularRede([(r) => (r.url.startsWith('/api/v1/alertas') ? lista() : r.url.startsWith('/api/v1/lixeiras') ? resposta(200, { lixeiras: [], paginacao: paginacao(0) }) : undefined)])
    renderizar(<AlertasPage />, '/alertas?severidade=critico&situacao=resolvido')
    expect(await screen.findByText('Nenhum alerta encontrado')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Limpar filtros/ }).length).toBeGreaterThan(0)
  })

  it('erro de rede mostra estado de erro com nova tentativa', async () => {
    simularRede([() => erroApi(500, 'erro_interno')])
    renderizar(<AlertasPage />, '/alertas')
    expect(await screen.findByText('Não foi possível carregar os alertas', {}, { timeout: 3000 })).toBeTruthy()
  })
})

describe('reconhecer NÃO resolve', () => {
  it('depois de reconhecer, o alerta continua ABERTO, agora com o selo de reconhecimento', async () => {
    let reconhecido = false
    const atual = (): Alerta => alerta({ id: 5, reconhecido_em: reconhecido ? '2026-11-09T12:00:00.000Z' : null })
    const vistas = simularRede([
      (r) => {
        if (r.metodo === 'POST' && r.url === '/api/v1/alertas/5/reconhecer') {
          reconhecido = true
          return resposta(200, { alerta: atual() })
        }
      },
      (r) => (r.url.startsWith('/api/v1/alertas') ? lista(atual()) : undefined),
      (r) => (r.url.startsWith('/api/v1/lixeiras') ? resposta(200, { lixeiras: [], paginacao: paginacao(0) }) : undefined),
    ])
    document.cookie = 'XSRF-TOKEN=t; path=/'
    renderizar(<AlertasPage />, '/alertas')

    const botao = await screen.findByRole('button', { name: /Reconhecer/ })
    expect(screen.queryByText(/Reconhecido/)).toBeNull()
    fireEvent.click(botao)

    // O servidor foi chamado, e a lista foi BUSCADA de novo (invalidada), não editada à mão.
    expect(await screen.findByText(/Reconhecido/)).toBeTruthy()
    expect(vistas.some((v) => v.metodo === 'POST' && v.url === '/api/v1/alertas/5/reconhecer')).toBe(true)
    // Continua aberto: selo "Aberto" presente, nenhum "Resolvido", e o texto que diz como ele fecha.
    expect(screen.getAllByText('Aberto').length).toBeGreaterThan(0)
    expect(screen.queryByText('Resolvido')).toBeNull()
    expect(screen.getByText(/Continua aberto até a ocupação cair abaixo do limiar de fechamento/)).toBeTruthy()
  })

  it('409 alerta_resolvido: não quebra, e a lista é atualizada com o estado real do servidor', async () => {
    let resolvidoNoServidor = false
    const atual = (): Alerta =>
      resolvidoNoServidor
        ? alerta({ id: 6, estado: 'resolvido', resolvido_em: '2026-11-09T11:59:00.000Z', motivo_resolucao: 'histerese', duracao_s: 600 })
        : alerta({ id: 6 })
    simularRede([
      (r) => {
        if (r.metodo === 'POST') {
          resolvidoNoServidor = true
          return erroApi(409, 'alerta_resolvido')
        }
      },
      (r) => (r.url.startsWith('/api/v1/alertas') ? lista(atual()) : undefined),
      (r) => (r.url.startsWith('/api/v1/lixeiras') ? resposta(200, { lixeiras: [], paginacao: paginacao(0) }) : undefined),
    ])
    document.cookie = 'XSRF-TOKEN=t; path=/'
    renderizar(<AlertasPage />, '/alertas')
    fireEvent.click(await screen.findByRole('button', { name: /Reconhecer/ }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Reconhecer/ })).toBeNull())
    expect(await screen.findByText('Resolvido')).toBeTruthy()
  })

  it('alerta regularizado por manutenção (motivo manual) aparece no histórico com texto claro, sem botão de reconhecer', async () => {
    const regularizado = alerta({ id: 8, estado: 'resolvido', resolvido_em: '2026-11-23T18:46:33.534Z', motivo_resolucao: 'manual', duracao_s: 604_000 })
    simularRede([
      (r) => (r.url.startsWith('/api/v1/alertas') ? lista(regularizado) : undefined),
      (r) => (r.url.startsWith('/api/v1/lixeiras') ? resposta(200, { lixeiras: [], paginacao: paginacao(0) }) : undefined),
    ])
    renderizar(<AlertasPage />, '/alertas?situacao=resolvido')
    expect(await screen.findByText(/Regularizado por manutenção, sem nova medição nem coleta/)).toBeTruthy()
    expect(screen.queryByText(/manualmente/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /Reconhecer/ })).toBeNull()
  })
})
