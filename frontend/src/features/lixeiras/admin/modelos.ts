import type { ValoresLixeira } from './validacao'

/**
 * Modelos de recipiente do cadastro de lixeiras (Etapa 28).
 *
 * ATENÇÃO, em tela e no código: 260 / 380 / 520 mm NÃO são medidas padrão de mercado para recipientes
 * de 10, 30 e 50 litros. São as CONFIGURAÇÕES DE REFERÊNCIA adotadas neste projeto: as mesmas dos perfis
 * dos perfis hipotéticos usados para criar as lixeiras simuladas (Etapa 16: corredor 260 mm / 10 L, sala
 * de aula 380 mm / 30 L, refeitório 520 mm / 50 L, todos com 20 mm de zona morta). Quem cadastra uma lixeira real precisa
 * MEDIR o recipiente e a posição do sensor; por isso todo rótulo diz "referência", e "Personalizado" existe.
 *
 * Os três valores pertencem à entidade `lixeiras` (altura_util_mm, zona_morta_mm, volume_util_l), e o
 * modelo é só uma forma de PREENCHÊ-LOS: a API continua recebendo os três números, nunca um "modelo".
 */

export type IdModeloPredefinido = 'pequeno' | 'medio' | 'grande'
export type IdModelo = IdModeloPredefinido | 'personalizado'

export interface ModeloPredefinido {
  id: IdModeloPredefinido
  nome: string
  litros: number
  alturaUtilMm: number
  zonaMortaMm: number
}

export const MODELOS_PREDEFINIDOS: readonly ModeloPredefinido[] = [
  { id: 'pequeno', nome: 'Pequeno', litros: 10, alturaUtilMm: 260, zonaMortaMm: 20 },
  { id: 'medio', nome: 'Médio', litros: 30, alturaUtilMm: 380, zonaMortaMm: 20 },
  { id: 'grande', nome: 'Grande', litros: 50, alturaUtilMm: 520, zonaMortaMm: 20 },
]

export type GeometriaTexto = Pick<ValoresLixeira, 'altura_util_mm' | 'zona_morta_mm' | 'volume_util_l'>

/** "Pequeno — 10 L (referência: 260 mm)": o "referência" é proposital (ver o comentário do arquivo). */
export const rotuloDoModelo = (m: ModeloPredefinido): string => `${m.nome} — ${m.litros} L (referência: ${m.alturaUtilMm} mm)`

export const ROTULO_PERSONALIZADO = 'Personalizado — informar as medidas'

export function modeloPorId(id: string): ModeloPredefinido | undefined {
  return MODELOS_PREDEFINIDOS.find((m) => m.id === id)
}

/** Os três valores que a API espera, como texto (o formato do estado do formulário). */
export function geometriaDoModelo(m: ModeloPredefinido): GeometriaTexto {
  return { altura_util_mm: String(m.alturaUtilMm), zona_morta_mm: String(m.zonaMortaMm), volume_util_l: String(m.litros) }
}

const comoNumero = (t: string): number => (t.trim() === '' ? Number.NaN : Number(t.trim().replace(',', '.')))

/**
 * Reconhece o modelo de uma geometria existente: só quando os TRÊS valores batem EXATAMENTE
 * (10 e 10,00 são o mesmo número; 260 e 261 não). Qualquer outra coisa é "personalizado".
 */
export function modeloDe(g: GeometriaTexto): IdModelo {
  const altura = comoNumero(g.altura_util_mm)
  const zona = comoNumero(g.zona_morta_mm)
  const volume = comoNumero(g.volume_util_l)
  const achado = MODELOS_PREDEFINIDOS.find((m) => m.alturaUtilMm === altura && m.zonaMortaMm === zona && m.litros === volume)
  return achado?.id ?? 'personalizado'
}
