import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import type { LeituraBruta, LixeiraDetalhe } from '@/api/tipos'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { leitura, lixeiraDetalhe, paginaUnica, resposta } from '@/test/fabricas'
import { DetalheLixeiraPage } from '../DetalheLixeiraPage'
import { MedicoesRecentes } from './MedicoesRecentes'

// Os painéis de histórico (Recharts) e de coletas têm testes próprios; aqui não são o assunto.
vi.mock('../../historico/PainelHistorico', () => ({ PainelHistorico: () => null }))
vi.mock('@/features/coletas/PainelColetas', () => ({ PainelColetas: () => null }))

/** Valores DE TESTE, escolhidos para não coincidirem com os da fábrica: o componente não pode ter número fixo. */
const BRUTO: LeituraBruta = { distancia_mm: 101, distancia_desvio_mm: 2, leituras_rejeitadas: 0, peso_raw: null, temperatura_c: 24.6, rssi: -49 }

function lixeira({
  bruto = {},
  tipo = 'real',
  conectividade = 'online',
  instalado = tipo,
}: {
  bruto?: Partial<LeituraBruta>
  tipo?: 'real' | 'simulado'
  conectividade?: 'online' | 'offline' | 'nunca_comunicou'
  /** Tipo do dispositivo INSTALADO hoje (pode diferir do que mediu). */
  instalado?: 'real' | 'simulado'
} = {}): LixeiraDetalhe {
  const base = lixeiraDetalhe()
  const l = leitura({ tipo, ocupacao: 17 })
  l.bruto = { ...BRUTO, ...bruto }
  return lixeiraDetalhe({
    origem: instalado,
    ultima_leitura: l,
    instalacao_ativa: {
      ...base.instalacao_ativa!,
      dispositivo: {
        ...base.instalacao_ativa!.dispositivo,
        id: instalado === 'real' ? 1 : 2,
        codigo: instalado === 'real' ? 'ESP32-001' : 'SIM-002',
        tipo: instalado,
        conectividade,
      },
    },
  })
}

const medida = (nome: 'temperatura' | 'wifi' | 'distancia') => within(screen.getByTestId(`medida-${nome}`))
const painel = () => screen.getByTestId('medicoes-recentes')
const painelDaPagina = painel

describe('medições recentes: valores vêm da última leitura da API', () => {
  it('mostra temperatura, Wi-Fi e distância da leitura, com unidades', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira()} depoisDaColeta={false} />)
    expect(medida('temperatura').getByText('24,6')).toBeTruthy()
    expect(medida('temperatura').getByText('°C')).toBeTruthy()
    expect(screen.getByTestId('medida-wifi').textContent).toMatch(/[-−]49\s*dBm/)
    expect(medida('distancia').getByText('101')).toBeTruthy()
    expect(medida('distancia').getByText('mm')).toBeTruthy()
  })

  it('acompanha outra leitura: nenhum número é fixo no componente', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ bruto: { temperatura_c: 31.2, rssi: -72, distancia_mm: 305 } })} depoisDaColeta={false} />)
    expect(medida('temperatura').getByText('31,2')).toBeTruthy()
    expect(screen.getByTestId('medida-wifi').textContent).toMatch(/[-−]72/)
    expect(medida('distancia').getByText('305')).toBeTruthy()
    expect(painel().textContent).not.toMatch(/24,6|[-−]49|\b101\b/)
  })

  it('temperatura negativa e distância 0 mm são valores legítimos, diferentes de ausente', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ bruto: { temperatura_c: -3.5, distancia_mm: 0 } })} depoisDaColeta={false} />)
    expect(screen.getByTestId('medida-temperatura').getAttribute('data-ausente')).toBe('false')
    expect(screen.getByTestId('medida-temperatura').textContent).toMatch(/[-−]3,5/)
    expect(screen.getByTestId('medida-distancia').getAttribute('data-ausente')).toBe('false')
    expect(medida('distancia').getByText('0')).toBeTruthy()
  })

  it('leitura de dispositivo real e online: sem ressalva, sem selo repetido, sem texto de simulação', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira()} depoisDaColeta={false} />)
    expect(painel().getAttribute('data-ressalva')).toBe('nenhuma')
    expect(screen.queryByTestId('ressalva-medicoes')).toBeNull()
    expect(painel().textContent).not.toMatch(/simulad/i)
    expect(painel().textContent).not.toMatch(/real/i)
  })
})

describe('medições recentes: valores ausentes nunca viram zero', () => {
  it('sem temperatura (sensor não instalado ou leitura sem o campo): "—" e "Não enviada", nunca 0 °C', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ bruto: { temperatura_c: null } })} depoisDaColeta={false} />)
    const t = screen.getByTestId('medida-temperatura')
    expect(t.getAttribute('data-ausente')).toBe('true')
    expect(t.textContent).toMatch(/Não enviada/)
    expect(t.textContent).not.toMatch(/\d/)
    // As outras duas medidas continuam normais: a falta de uma não derruba o resto.
    expect(medida('distancia').getByText('101')).toBeTruthy()
  })

  it('sem RSSI: "Não enviado"', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ bruto: { rssi: null } })} depoisDaColeta={false} />)
    expect(screen.getByTestId('medida-wifi').getAttribute('data-ausente')).toBe('true')
    expect(screen.getByTestId('medida-wifi').textContent).toMatch(/Não enviado/)
  })

  it('RSSI −127 (convenção do firmware: medida sem Wi-Fi) não aparece como sinal real', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ bruto: { rssi: -127 } })} depoisDaColeta={false} />)
    const w = screen.getByTestId('medida-wifi')
    expect(w.textContent).toMatch(/Sem Wi-Fi na medição/)
    expect(w.textContent).not.toMatch(/127|dBm/)
  })

  it('lixeira sem nenhuma leitura: "Nenhuma leitura", sem medidas e sem zeros', () => {
    renderizar(<MedicoesRecentes lixeira={lixeiraDetalhe({ ultima_leitura: null })} depoisDaColeta={false} />)
    expect(painel().getAttribute('data-situacao')).toBe('sem_leitura')
    expect(screen.getByText('Nenhuma leitura')).toBeTruthy()
    expect(screen.queryByTestId('medida-temperatura')).toBeNull()
    expect(painel().textContent).not.toMatch(/\d/)
  })
})

describe('medições recentes: simulado não se apresenta como real', () => {
  it('leitura simulada: selo SIMULADO, borda tracejada e aviso de que não é medição do ESP32', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ tipo: 'simulado' })} depoisDaColeta={false} />)
    expect(painel().getAttribute('data-origem')).toBe('simulado')
    expect(painel().className).toMatch(/border-dashed/)
    expect(within(painel()).getByText('Simulado')).toBeTruthy()
    expect(painel().textContent).toMatch(/Dados simulados: não são medições do ESP32/)
  })

  it('dispositivo simulado sem temperatura (o simulador não envia): "Não enviada", sem inventar valor', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ tipo: 'simulado', bruto: { temperatura_c: null, rssi: null } })} depoisDaColeta={false} />)
    expect(screen.getByTestId('medida-temperatura').textContent).toMatch(/Não enviada/)
    expect(screen.getByTestId('medida-wifi').textContent).toMatch(/Não enviado/)
  })

  it('leitura real numa lixeira cujo dispositivo instalado é simulado: o selo REAL aparece (a origem diverge) e há ressalva', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ tipo: 'real', instalado: 'simulado' })} depoisDaColeta={false} />)
    expect(within(painel()).getByText('Real')).toBeTruthy()
    expect(painel().getAttribute('data-ressalva')).toBe('outro_dispositivo')
    expect(screen.getByTestId('ressalva-medicoes').textContent).toMatch(/de ESP32-001, não do dispositivo instalado hoje \(SIM-002\)/)
  })
})

describe('medições recentes: leitura antiga não parece de agora', () => {
  it('dispositivo offline: ressalva "o dispositivo não está online"; os valores continuam visíveis', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ conectividade: 'offline' })} depoisDaColeta={false} />)
    expect(painel().getAttribute('data-ressalva')).toBe('sem_comunicacao')
    expect(screen.getByTestId('ressalva-medicoes').textContent).toMatch(/o dispositivo não está online/)
    expect(medida('distancia').getByText('101')).toBeTruthy()
  })

  it('nunca comunicou e sem dispositivo instalado também são "sem comunicação"', () => {
    const { unmount } = renderizar(<MedicoesRecentes lixeira={lixeira({ conectividade: 'nunca_comunicou' })} depoisDaColeta={false} />)
    expect(painel().getAttribute('data-ressalva')).toBe('sem_comunicacao')
    unmount()
    renderizar(<MedicoesRecentes lixeira={lixeiraDetalhe({ instalacao_ativa: null, ultima_leitura: leitura() })} depoisDaColeta={false} />)
    expect(painel().getAttribute('data-ressalva')).toBe('outro_dispositivo')
    expect(screen.getByTestId('ressalva-medicoes').textContent).toMatch(/instalação já encerrada/)
  })

  it('com a faixa "Sem comunicação" já na tela, o painel não repete a frase, mas mantém a hora da medição e os valores esmaecidos', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira({ conectividade: 'offline' })} depoisDaColeta={false} faixaDeComunicacaoVisivel />)
    expect(screen.queryByTestId('ressalva-medicoes')).toBeNull()
    expect(painel().textContent).not.toMatch(/não está online/)
    expect(painel().textContent).toMatch(/Última medição\s*há/)
    expect(painel().getAttribute('data-ressalva')).toBe('sem_comunicacao')
    expect(medida('distancia').getByText('101')).toBeTruthy()
  })

  it('a faixa só dispensa a frase de comunicação: as outras ressalvas continuam', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira()} depoisDaColeta faixaDeComunicacaoVisivel />)
    expect(screen.getByTestId('ressalva-medicoes').textContent).toMatch(/anteriores à coleta/)
  })

  it('depois de uma coleta: "Medições anteriores à coleta", mesmo com o dispositivo online', () => {
    renderizar(<MedicoesRecentes lixeira={lixeira()} depoisDaColeta />)
    expect(painel().getAttribute('data-ressalva')).toBe('antes_da_coleta')
    expect(screen.getByTestId('ressalva-medicoes').textContent).toMatch(/anteriores à coleta/)
  })
})

describe('cartão principal da página de detalhe', () => {
  function abrir(l: LixeiraDetalhe) {
    simularRede([
      (r) => (r.metodo === 'GET' && r.url === '/api/v1/lixeiras/1' ? resposta(200, { lixeira: l }) : undefined),
      (r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/alertas') ? paginaUnica('alertas', []) : undefined),
    ])
    renderizar(
      <Routes>
        <Route path="/lixeiras/:id" element={<DetalheLixeiraPage />} />
      </Routes>,
      '/lixeiras/1',
      { usuario: USUARIOS.operador },
    )
  }

  it('reúne ocupação, estado, conectividade e as três medições, sem repetir a hora da medição', async () => {
    abrir(lixeira())
    const situacao = within(await screen.findByRole('region', { name: 'Situação atual' }))
    expect(situacao.getByTestId('medidor-ocupacao')).toBeTruthy()
    expect(situacao.getByText('Estado')).toBeTruthy()
    expect(situacao.getByText('Conectividade')).toBeTruthy()
    expect(situacao.getByText('Online')).toBeTruthy()
    expect(situacao.getByTestId('medida-temperatura').textContent).toMatch(/24,6/)
    expect(situacao.getByTestId('medida-distancia').textContent).toMatch(/101/)
    // "Última medição" aparece UMA vez no cartão (antes era um bloco à parte; agora é o título do painel).
    expect(situacao.getAllByText(/Última medição/)).toHaveLength(1)
  })

  it('estado e conectividade continuam independentes: offline com estado Normal', async () => {
    abrir(lixeira({ conectividade: 'offline' }))
    const situacao = within(await screen.findByRole('region', { name: 'Situação atual' }))
    expect(situacao.getByText('Normal')).toBeTruthy()
    expect(situacao.getByText('Offline')).toBeTruthy()
  })

  it('"Última leitura" continua com o detalhamento completo (desvio, descartadas, peso, datas)', async () => {
    abrir(lixeira())
    await screen.findByRole('region', { name: 'Situação atual' })
    expect(screen.getByText('Medido pelo sensor')).toBeTruthy()
    expect(screen.getByText('Desvio da distância')).toBeTruthy()
    expect(screen.getByText('Medições descartadas')).toBeTruthy()
    expect(screen.getByText('Peso bruto')).toBeTruthy()
    expect(screen.getByText('Sinal Wi-Fi (RSSI)')).toBeTruthy()
    expect(screen.getByText(/Medido em \(relógio do dispositivo\)/)).toBeTruthy()
  })

  describe('faixa "Sem comunicação" depende da origem da lixeira', () => {
    const critica = { estado: 'critico' as const }
    const faixa = () => screen.queryByText(/^Sem comunicação com o dispositivo/)

    it('REAL offline com alerta: mantém o aviso sobre o nível físico, e o painel não repete a comunicação', async () => {
      abrir({ ...lixeira({ conectividade: 'offline' }), ...critica })
      await screen.findByRole('region', { name: 'Situação atual' })
      expect(faixa()?.textContent).toBe('Sem comunicação com o dispositivo: o nível real pode ser maior que o último medido.')
      expect(screen.queryByTestId('ressalva-medicoes')).toBeNull()
      expect(painelDaPagina().textContent).toMatch(/Última medição\s*há/)
    })

    it('SIMULADA offline com alerta: fala em dados simulados desatualizados, sem nível real nem lixeira física', async () => {
      abrir({ ...lixeira({ tipo: 'simulado', conectividade: 'offline' }), ...critica })
      await screen.findByRole('region', { name: 'Situação atual' })
      expect(faixa()?.textContent).toBe('Sem comunicação com o dispositivo simulado: os dados simulados podem estar desatualizados.')
      expect(screen.queryByText(/nível real/)).toBeNull()
      expect(screen.queryByTestId('ressalva-medicoes')).toBeNull()
    })

    it('SIMULADA offline sem alerta: sem faixa, e o painel volta a dizer que o dispositivo não está online', async () => {
      abrir(lixeira({ tipo: 'simulado', conectividade: 'offline' }))
      await screen.findByRole('region', { name: 'Situação atual' })
      expect(faixa()).toBeNull()
      expect(screen.getByTestId('ressalva-medicoes').textContent).toMatch(/o dispositivo não está online/)
    })
  })

  it('lixeira sem leitura: o cartão mostra "Nenhuma leitura" e nenhuma medida', async () => {
    abrir(lixeiraDetalhe({ ultima_leitura: null }))
    const situacao = within(await screen.findByRole('region', { name: 'Situação atual' }))
    expect(situacao.getByText('Nenhuma leitura')).toBeTruthy()
    expect(situacao.queryByTestId('medida-temperatura')).toBeNull()
  })
})
