import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { lixeiraResumo, paginaUnica } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { LixeirasPage } from './LixeirasPage'

/**
 * Etapa 37: a listagem NÃO mostra mais avisos vermelhos de falta de comunicação (banner geral, banner do
 * cartão, "nível pode ter subido" da tabela). Online/Offline, a idade da leitura, os contadores, o estado e a
 * ocupação operacional continuam. Só apresentação: a regra de conectividade não mudou.
 */
const ocupacoes = [
  lixeiraResumo({ id: 1, codigo: 'REN-001', ocupacao: 95, estado: 'critico', conectividade: 'offline', alertas_abertos: 2 }),
  lixeiraResumo({ id: 2, codigo: 'REN-002', ocupacao: 75, estado: 'atencao', conectividade: 'offline', alertas_abertos: 1 }),
  lixeiraResumo({ id: 3, codigo: 'REN-003', ocupacao: 20, estado: 'normal', conectividade: 'online' }),
]
const rede = () => simularRede([(r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/lixeiras') ? paginaUnica('lixeiras', ocupacoes) : undefined)])

const SEM_AVISO = [/em alerta (está|estão) sem comunicação/, /Sem comunicação:/, /nível real pode ser maior/, /nível pode ter subido/, /Verifique no local/]
const semAvisosVermelhos = () => {
  for (const aviso of SEM_AVISO) expect(document.body.textContent).not.toMatch(aviso)
}

describe('listagem de lixeiras sem avisos vermelhos de comunicação', () => {
  it('cartões: nenhum banner (geral nem individual) e nenhum cartão com destaque vermelho extra', async () => {
    rede()
    renderizar(<LixeirasPage />, '/lixeiras', { usuario: USUARIOS.admin })
    await screen.findByText('REN-001')
    semAvisosVermelhos()
    expect(document.querySelector('[class*="ring-status-critico"]')).toBeNull()
    expect(document.querySelectorAll('article')).toHaveLength(3)
  })

  it('cartão REN-001: 95 %, Crítico, Offline e a idade da leitura continuam visíveis', async () => {
    rede()
    renderizar(<LixeirasPage />, '/lixeiras', { usuario: USUARIOS.admin })
    const cartao = within((await screen.findByText('REN-001')).closest('article') as HTMLElement)
    expect(cartao.getByText('95')).toBeTruthy()
    expect(cartao.getByText('Crítico')).toBeTruthy()
    expect(cartao.getByText('Offline')).toBeTruthy()
    expect(cartao.getByText(/Leitura/)).toBeTruthy()
    expect(cartao.getByText('alertas abertos').parentElement?.textContent).toContain('2')
  })

  it('online continua Online; atenção continua visível', async () => {
    rede()
    renderizar(<LixeirasPage />, '/lixeiras', { usuario: USUARIOS.admin })
    const online = within((await screen.findByText('REN-003')).closest('article') as HTMLElement)
    expect(online.getByText('Online')).toBeTruthy()
    const atencao = within(screen.getByText('REN-002').closest('article') as HTMLElement)
    expect(atencao.getByText('Atenção')).toBeTruthy()
  })

  it('os contadores de comunicação do resumo seguem corretos (1 online, 2 offline) e o painel geral continua falando de atenção', async () => {
    rede()
    renderizar(<LixeirasPage />, '/lixeiras', { usuario: USUARIOS.admin })
    await screen.findByText('REN-001')
    const resumo = within(screen.getByRole('region', { name: 'Resumo e filtros' }))
    expect(resumo.getByRole('button', { name: /Online/ }).textContent).toContain('1')
    expect(resumo.getByRole('button', { name: /Offline/ }).textContent).toContain('2')
    expect(screen.getByRole('status').textContent).toContain('2 lixeiras pedem atenção')
  })

  it('tabela: sem "nível pode ter subido", e Offline, estado, ocupação e leitura continuam', async () => {
    rede()
    renderizar(<LixeirasPage />, '/lixeiras?visao=lista', { usuario: USUARIOS.admin })
    const linha = within((await screen.findAllByText('REN-001')).map((e) => e.closest('tr')).find(Boolean) as HTMLElement)
    semAvisosVermelhos()
    expect(linha.getByText('Offline')).toBeTruthy()
    expect(linha.getByText('Crítico')).toBeTruthy()
    expect(linha.getByText('95%')).toBeTruthy()
    expect(document.querySelector('tr[class*="bg-status-critico"]')).toBeNull()
  })
})
