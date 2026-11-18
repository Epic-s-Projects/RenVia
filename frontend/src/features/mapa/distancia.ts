import { type Coordenadas, coordenadasValidas } from './localizacao'

/**
 * Distância em LINHA RETA entre dois pontos (Etapa 31), pela fórmula de Haversine sobre uma esfera de
 * raio médio da Terra. Não é distância de percurso: o RenVia não calcula caminhos (a cobertura dos
 * caminhos internos do campus no OpenStreetMap é insuficiente, ver CLAUDE.md §16, Etapa 31). Funções puras.
 *
 * Precisão: a esfera erra até ~0,5 % contra o elipsoide WGS84, ou ~0,5 m em 93 m. Basta para uma
 * indicação de direção e ordem de grandeza.
 */

const RAIO_TERRA_M = 6_371_008.8
const rad = (graus: number) => (graus * Math.PI) / 180

/** Metros em linha reta, ou `null` se algum ponto não for uma coordenada válida (nunca NaN, nunca 0 inventado). */
export function distanciaEmLinhaRetaM(a: Coordenadas, b: Coordenadas): number | null {
  if (!coordenadasValidas(a) || !coordenadasValidas(b)) return null
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * "93 m" abaixo de 1 km (metro inteiro); de 1 km em diante "1,2 km" (uma casa, vírgula). Nada de tempo:
 * dividir esta distância por uma velocidade de caminhada produziria um tempo fictício.
 */
export function formatarDistancia(metros: number): string {
  const m = Math.round(metros)
  if (m < 1000) return `${m} m`
  const km = metros / 1000
  return `${km.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
}
