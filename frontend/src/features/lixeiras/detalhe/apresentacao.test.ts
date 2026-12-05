import { describe, expect, it } from 'vitest'
import { leitura, lixeiraDetalhe } from '@/test/fabricas'
import { exemploDeCalculo, formatarNumero, leituraDeOutroDispositivo, RSSI_SEM_WIFI, ressalvaDasMedicoes, rotuloFirmware, rotuloPeso, sinalWifi, temCoordenadasReais } from './apresentacao'

describe('peso: nulo nunca vira "0 kg"', () => {
  it('sem calibração na instalação ativa', () => {
    expect(rotuloPeso(null, { peso_calibrado: false })).toBe('Sem calibração')
  })

  it('calibrada, mas a leitura veio sem peso', () => {
    expect(rotuloPeso(null, { peso_calibrado: true })).toBe('Sem peso na leitura')
  })

  it('sem instalação ativa: "—"', () => {
    expect(rotuloPeso(null, null)).toBe('—')
  })

  it('peso real é mostrado em kg; 0 kg medido é um valor legítimo, diferente de ausente', () => {
    expect(rotuloPeso(4.25, { peso_calibrado: true })).toBe('4,25 kg')
    expect(rotuloPeso(0, { peso_calibrado: true })).toBe('0 kg')
  })
})

describe('firmware, coordenadas e dispositivo', () => {
  it('"nao-reportado" vira texto legível', () => {
    expect(rotuloFirmware('nao-reportado')).toBe('Não reportado')
    expect(rotuloFirmware('1.2.0')).toBe('1.2.0')
  })

  it('coordenadas (0, 0) são o valor provisório do cadastro, não uma localização', () => {
    expect(temCoordenadasReais({ latitude: 0, longitude: 0 })).toBe(false)
    expect(temCoordenadasReais({ latitude: -22.1, longitude: -47.6 })).toBe(true)
    expect(temCoordenadasReais({ latitude: 0, longitude: -47.6 })).toBe(true)
  })

  it('a última leitura pode ser de outro dispositivo que o instalado hoje (troca de ESP32)', () => {
    const lixeira = lixeiraDetalhe()
    expect(leituraDeOutroDispositivo(lixeira, leitura({ tipo: 'real' }))).toBe(false)
    expect(leituraDeOutroDispositivo(lixeira, leitura({ tipo: 'simulado' }))).toBe(true)
    expect(leituraDeOutroDispositivo(lixeiraDetalhe({ instalacao_ativa: null }), leitura())).toBe(true)
    expect(leituraDeOutroDispositivo(lixeira, null)).toBe(false)
  })
})

describe('exemploDeCalculo (como a ocupação nasce da distância)', () => {
  const geometria = { altura_util_mm: 260, zona_morta_mm: 20 }

  it('reproduz a fórmula do backend com os números da leitura: (260 − 140) ÷ (260 − 20) = 50 %', () => {
    const r = exemploDeCalculo(geometria, leitura({ ocupacao: 50 }))
    expect(r).toMatchObject({ distanciaMm: 140, alturaUtilMm: 260, zonaMortaMm: 20, resultado: 50 })
  })

  it('aplica o clamp 0–100 como o backend (distância na zona morta = 100 %)', () => {
    const l = leitura({ ocupacao: 100 })
    l.bruto.distancia_mm = 10
    expect(exemploDeCalculo(geometria, l)?.resultado).toBe(100)
  })

  it('se o cálculo NÃO bate com a ocupação gravada, não mostra exemplo (melhor nada que um cálculo falso)', () => {
    expect(exemploDeCalculo(geometria, leitura({ ocupacao: 77 }))).toBeNull()
  })

  it('sem leitura, sem exemplo', () => {
    expect(exemploDeCalculo(geometria, null)).toBeNull()
  })
})

describe('medições do cartão principal: RSSI, formatação e ressalvas', () => {
  it('formatarNumero: pt-BR com casas fixas; null vira "—", nunca 0; 0 é valor', () => {
    expect(formatarNumero(24.6, 1)).toBe('24,6')
    expect(formatarNumero(24, 1)).toBe('24,0')
    expect(formatarNumero(101)).toBe('101')
    expect(formatarNumero(0)).toBe('0')
    expect(formatarNumero(null, 1)).toBe('—')
  })

  it('sinalWifi: ausente, −127 (medida sem Wi-Fi) e dBm real são três casos distintos', () => {
    expect(sinalWifi(null)).toEqual({ tipo: 'ausente' })
    expect(sinalWifi(RSSI_SEM_WIFI)).toEqual({ tipo: 'sem_wifi' })
    expect(sinalWifi(-49)).toEqual({ tipo: 'dbm', valor: -49 })
    expect(sinalWifi(-126)).toEqual({ tipo: 'dbm', valor: -126 })
  })

  it('ressalvaDasMedicoes: coleta > outro dispositivo > sem comunicação > nenhuma', () => {
    const base = lixeiraDetalhe()
    const online = lixeiraDetalhe({ instalacao_ativa: { ...base.instalacao_ativa!, dispositivo: { ...base.instalacao_ativa!.dispositivo, conectividade: 'online' } } })
    const l = leitura()
    expect(ressalvaDasMedicoes(online, l, false)).toBeNull()
    expect(ressalvaDasMedicoes(online, l, true)).toBe('antes_da_coleta')
    expect(ressalvaDasMedicoes(base, l, false)).toBe('sem_comunicacao') // nunca comunicou
    expect(ressalvaDasMedicoes(online, leitura({ tipo: 'simulado' }), false)).toBe('outro_dispositivo')
    // coleta vence qualquer outra ressalva
    expect(ressalvaDasMedicoes(base, leitura({ tipo: 'simulado' }), true)).toBe('antes_da_coleta')
  })
})
