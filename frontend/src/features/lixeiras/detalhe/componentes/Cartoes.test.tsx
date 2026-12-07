import { CartaoLocalizacao } from '@/features/mapa/CartaoLocalizacao'
import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { leitura, lixeiraDetalhe } from '@/test/fabricas'
import { renderizar } from '@/test/ambiente'
import { CartaoGeometria, CartaoInstalacao, CartaoUltimaLeitura } from './Cartoes'

describe('última leitura: bruto separado de derivado, e nulos tratados', () => {
  it('mostra duas categorias distintas: medido pelo sensor × calculado pelo RenVia', () => {
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe()} />)
    expect(screen.getByText('Medido pelo sensor')).toBeTruthy()
    expect(screen.getByText('Calculado pelo RenVia')).toBeTruthy()
  })

  it('campos brutos nulos viram "—"; peso nulo vira "Sem calibração", NUNCA "0 kg"', () => {
    const l = leitura({ ocupacao: 50 })
    l.bruto = { distancia_mm: 140, distancia_desvio_mm: null, leituras_rejeitadas: null, peso_raw: null, temperatura_c: null, rssi: null }
    const { container } = renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ ultima_leitura: l })} />)
    expect(screen.getByText('Sem calibração')).toBeTruthy()
    expect(container.textContent).not.toMatch(/0\s*kg/)
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5)
  })

  it('separa medido_em (dispositivo) de recebido_em (servidor)', () => {
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe()} />)
    expect(screen.getByText(/Medido em \(relógio do dispositivo\)/)).toBeTruthy()
    expect(screen.getByText(/Recebido em \(relógio do servidor\)/)).toBeTruthy()
  })

  it('leitura de dispositivo diferente do instalado hoje é explicada', () => {
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ ultima_leitura: leitura({ tipo: 'simulado' }) })} />)
    expect(screen.getByText(/e não do dispositivo instalado hoje/)).toBeTruthy()
  })

  it('lixeira sem instalação ativa, com leitura de instalação encerrada', () => {
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ instalacao_ativa: null })} />)
    expect(screen.getByText(/não tem dispositivo instalado agora/)).toBeTruthy()
  })

  it('lixeira sem nenhuma leitura: explica, não mostra zeros', () => {
    const { container } = renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ ultima_leitura: null })} />)
    expect(screen.getByText(/ainda não tem nenhuma leitura/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/\b0\s*%/)
  })
})

describe('RSSI −127 = medido sem Wi-Fi, nunca "−127 dBm"', () => {
  it('última leitura: −127 vira "Sem Wi-Fi na medição"; um RSSI válido continua em dBm', () => {
    const semWifi = leitura({ ocupacao: 50 })
    semWifi.bruto = { ...semWifi.bruto, rssi: -127 }
    const { container, unmount } = renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ ultima_leitura: semWifi })} />)
    expect(screen.getByText('Sem Wi-Fi na medição')).toBeTruthy()
    expect(container.textContent).not.toMatch(/127/)
    unmount()

    const valida = leitura({ ocupacao: 50 })
    valida.bruto = { ...valida.bruto, rssi: -51 }
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ ultima_leitura: valida })} />)
    expect(screen.getByText('-51')).toBeTruthy()
    expect(screen.queryByText('Sem Wi-Fi na medição')).toBeNull()
  })

  it('instalação: RSSI −127 do dispositivo vira "Sem Wi-Fi na medição"; válido continua em dBm', () => {
    const base = lixeiraDetalhe()
    const comRssi = (rssi: number) =>
      lixeiraDetalhe({ instalacao_ativa: { ...base.instalacao_ativa!, dispositivo: { ...base.instalacao_ativa!.dispositivo, rssi } } })
    const { container, unmount } = renderizar(<CartaoInstalacao lixeira={comRssi(-127)} />)
    expect(screen.getByText('Sem Wi-Fi na medição')).toBeTruthy()
    expect(container.textContent).not.toMatch(/127/)
    unmount()

    renderizar(<CartaoInstalacao lixeira={comRssi(-60)} />)
    expect(screen.getByText('-60')).toBeTruthy()
  })
})

describe('instalação', () => {
  it('sem instalação ativa: mensagem clara e histórico preservado', () => {
    renderizar(<CartaoInstalacao lixeira={lixeiraDetalhe({ instalacao_ativa: null })} />)
    expect(screen.getByText(/Nenhum dispositivo instalado nesta lixeira/)).toBeTruthy()
  })

  it('firmware não reportado e RSSI ausente não são inventados; calibração de peso é declarada', () => {
    renderizar(<CartaoInstalacao lixeira={lixeiraDetalhe()} />)
    expect(screen.getByText('Não reportado')).toBeTruthy()
    expect(screen.getByText('Sem calibração')).toBeTruthy()
  })

  it('lista as instalações anteriores com datas e dispositivos', () => {
    renderizar(
      <CartaoInstalacao
        lixeira={lixeiraDetalhe({
          instalacoes_anteriores: [{ id: 9, iniciada_em: '2026-09-01T12:00:00.000Z', encerrada_em: '2026-10-01T12:00:00.000Z', dispositivo: { id: 7, codigo: 'ESP32-000', tipo: 'real' } }],
        })}
      />,
    )
    const secao = screen.getByRole('heading', { name: 'Instalações anteriores' }).parentElement!
    expect(within(secao).getByText('ESP32-000')).toBeTruthy()
    expect(within(secao).getByText(/01\/09\/2026/)).toBeTruthy()
  })
})

describe('geometria e limiares', () => {
  it('mostra os limiares da própria lixeira (não os padrões fixos no componente)', () => {
    renderizar(
      <CartaoGeometria
        lixeira={lixeiraDetalhe({ limiares: { atencao: { abre: 60, fecha: 50 }, critico: { abre: 80, fecha: 70 }, histerese_pct: 10 } })}
      />,
    )
    expect(screen.getByText('60%')).toBeTruthy()
    expect(screen.getByText('50%')).toBeTruthy()
    expect(screen.getByText('80%')).toBeTruthy()
    expect(screen.getByText('70%')).toBeTruthy()
    expect(screen.getByText(/Histerese de 10 pontos/)).toBeTruthy()
  })

  // A localização não é do cartão de Geometria: vive no CartaoLocalizacao, com a regra única da sentinela (0, 0).
  it('coordenadas (0, 0) aparecem como "Sem coordenadas cadastradas"', () => {
    renderizar(<CartaoLocalizacao lixeira={lixeiraDetalhe()} />)
    expect(screen.getByText('Sem coordenadas cadastradas')).toBeTruthy()
  })
})

describe('última leitura depois de uma coleta (Etapa 35)', () => {
  const COLETA = '2026-11-03T13:00:00.000Z'

  it.each([
    ['simulado', { valor_pct: 0, base: 'coleta_simulada' as const, referencia_em: COLETA }],
    ['real', { valor_pct: null, base: 'anterior_a_coleta' as const, referencia_em: COLETA }],
  ] as const)('lixeira %s: o cartão avisa que é a medição de ANTES da coleta, preservada, e continua mostrando os valores medidos', (_tipo, operacional) => {
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe({ ocupacao_operacional: operacional })} />)
    expect(screen.getByTestId('ultima-leitura-anterior-a-coleta').textContent).toMatch(/última medição do sensor, feita antes da coleta.*não é a ocupação operacional atual/s)
    expect(screen.getByText('Medido pelo sensor')).toBeTruthy()
  })

  it('sem coleta posterior, o cartão não muda', () => {
    renderizar(<CartaoUltimaLeitura lixeira={lixeiraDetalhe()} />)
    expect(screen.queryByTestId('ultima-leitura-anterior-a-coleta')).toBeNull()
  })
})

