import { describe, expect, it } from 'vitest'
import { proximoCodigo } from './codigoSugerido'
import { descreverIntervalo, descreverSegundos, minutosParaSegundos, segundosParaMinutos } from './intervalo'
import { MODELOS_PREDEFINIDOS, geometriaDoModelo, modeloDe, modeloPorId, rotuloDoModelo } from './modelos'

describe('modelos de recipiente', () => {
  it('são exatamente as três configurações de referência do projeto (Etapa 16)', () => {
    expect(MODELOS_PREDEFINIDOS.map((m) => [m.id, m.alturaUtilMm, m.zonaMortaMm, m.litros])).toEqual([
      ['pequeno', 260, 20, 10],
      ['medio', 380, 20, 30],
      ['grande', 520, 20, 50],
    ])
  })

  it('o rótulo diz "referência" (não é medida padrão de mercado)', () => {
    expect(MODELOS_PREDEFINIDOS.map(rotuloDoModelo)).toEqual([
      'Pequeno — 10 L (referência: 260 mm)',
      'Médio — 30 L (referência: 380 mm)',
      'Grande — 50 L (referência: 520 mm)',
    ])
  })

  it('devolve os três valores como texto, no formato do estado do formulário', () => {
    expect(geometriaDoModelo(modeloPorId('medio')!)).toEqual({ altura_util_mm: '380', zona_morta_mm: '20', volume_util_l: '30' })
  })

  it('reconhece o modelo só com os três valores exatos; 10 e 10,00 são o mesmo número', () => {
    expect(modeloDe({ altura_util_mm: '260', zona_morta_mm: '20', volume_util_l: '10' })).toBe('pequeno')
    expect(modeloDe({ altura_util_mm: '260', zona_morta_mm: '20', volume_util_l: '10.00' })).toBe('pequeno')
    expect(modeloDe({ altura_util_mm: '260', zona_morta_mm: '20', volume_util_l: '10,0' })).toBe('pequeno')
    expect(modeloDe({ altura_util_mm: '380', zona_morta_mm: '20', volume_util_l: '30' })).toBe('medio')
    expect(modeloDe({ altura_util_mm: '520', zona_morta_mm: '20', volume_util_l: '50' })).toBe('grande')
    // Um valor fora basta para ser personalizado.
    expect(modeloDe({ altura_util_mm: '260', zona_morta_mm: '20', volume_util_l: '10.5' })).toBe('personalizado')
    expect(modeloDe({ altura_util_mm: '261', zona_morta_mm: '20', volume_util_l: '10' })).toBe('personalizado')
    expect(modeloDe({ altura_util_mm: '260', zona_morta_mm: '21', volume_util_l: '10' })).toBe('personalizado')
    // Misturar valores de modelos diferentes também.
    expect(modeloDe({ altura_util_mm: '260', zona_morta_mm: '20', volume_util_l: '30' })).toBe('personalizado')
    expect(modeloDe({ altura_util_mm: '', zona_morta_mm: '20', volume_util_l: '' })).toBe('personalizado')
  })
})

describe('intervalo: minutos na tela, segundos na API', () => {
  it('converte para segundos sem arredondar em silêncio', () => {
    expect(minutosParaSegundos('15')).toBe('900')
    expect(minutosParaSegundos('1')).toBe('60')
    expect(minutosParaSegundos('0,5')).toBe('30')
    expect(minutosParaSegundos('0.5')).toBe('30')
    expect(minutosParaSegundos('1,5')).toBe('90')
    expect(minutosParaSegundos('0,0167')).toBeNull() // 1,002 s: não vira 1 s em silêncio
    expect(minutosParaSegundos('0,0166')).toBeNull()
  })

  it('recusa o que não resulta em segundos inteiros de 1 em diante', () => {
    expect(minutosParaSegundos('0')).toBeNull()
    expect(minutosParaSegundos('0,01')).toBeNull() // 0,6 s
    expect(minutosParaSegundos('')).toBeNull()
    expect(minutosParaSegundos('abc')).toBeNull()
    expect(minutosParaSegundos('-5')).toBeNull()
    expect(minutosParaSegundos('1,2,3')).toBeNull()
    expect(minutosParaSegundos('99999999999')).toBeNull() // acima do INTEGER do banco
  })

  it('mostra os segundos gravados em minutos', () => {
    expect(segundosParaMinutos('900')).toBe('15')
    expect(segundosParaMinutos('60')).toBe('1')
    expect(segundosParaMinutos('90')).toBe('1,5')
    expect(segundosParaMinutos('100')).toBe('1,67')
    expect(segundosParaMinutos('')).toBe('')
    expect(segundosParaMinutos('0')).toBe('')
  })

  it('descreve em português', () => {
    expect(descreverIntervalo('900')).toBe('15 minutos')
    expect(descreverIntervalo('60')).toBe('1 minuto')
    expect(descreverIntervalo('90')).toBe('90 segundos')
    expect(descreverIntervalo('')).toBe('—')
    expect(descreverSegundos('1')).toBe('1 segundo')
    expect(descreverSegundos('900')).toBe('900 segundos')
  })
})

describe('código sugerido', () => {
  it('é o maior número do prefixo + 1, não o tamanho da lista', () => {
    expect(proximoCodigo(['REN-001', 'REN-020'])).toBe('REN-021') // 2 itens, mas o maior é 20
    expect(proximoCodigo(['REN-003', 'REN-001'])).toBe('REN-004')
  })

  it('mantém a largura dos zeros e passa de 999', () => {
    expect(proximoCodigo(['LXB-09'])).toBe('LXB-10')
    expect(proximoCodigo(['REN-999'])).toBe('REN-1000')
    expect(proximoCodigo(['A-7'])).toBe('A-8')
  })

  it('com mais de um prefixo, vale o mais usado', () => {
    expect(proximoCodigo(['REN-001', 'REN-002', 'REN-003', 'TESTE-50'])).toBe('REN-004')
  })

  it('sem padrão reconhecível ou sem códigos, não sugere', () => {
    expect(proximoCodigo([])).toBeNull()
    expect(proximoCodigo(['PATIO', 'BLOCO-A'])).toBeNull()
  })

  it('respeita o limite de 32 caracteres', () => {
    expect(proximoCodigo(['X'.repeat(30) + '99'])).toBeNull()
  })
})
