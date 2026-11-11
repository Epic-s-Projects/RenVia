import type { InstalacaoAtiva, Leitura, LixeiraDetalhe } from '@/api/tipos'
import { ehSentinelaSemLocalizacao } from '@/features/mapa/localizacao'

/**
 * Regras de apresentação do detalhe. Nada inventa dado: o que a API não traz aparece como ausente,
 * com o motivo quando o contrato o permite deduzir.
 */

/**
 * `peso_kg` nulo significa "sem valor calibrado", nunca 0 kg (CLAUDE.md §11.4).
 * Sem calibração na instalação ativa → "Sem calibração"; calibrada mas sem peso na leitura → "Sem peso na leitura".
 */
export function rotuloPeso(pesoKg: number | null, instalacao: Pick<InstalacaoAtiva, 'peso_calibrado'> | null): string {
  if (pesoKg !== null) return `${pesoKg.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} kg`
  if (instalacao && !instalacao.peso_calibrado) return 'Sem calibração'
  if (instalacao?.peso_calibrado) return 'Sem peso na leitura'
  return '—'
}

/** `firmware` chega como "nao-reportado" enquanto o dispositivo não informou a versão. */
export function rotuloFirmware(firmware: string): string {
  return firmware === 'nao-reportado' ? 'Não reportado' : firmware
}

/**
 * Coordenadas (0, 0) são o valor provisório do cadastro (contrato-consultas §4 não tem campo de
 * "sem localização"): não é um ponto real no Golfo da Guiné. A regra é única e vive em
 * features/mapa/localizacao.ts (o mapa da Etapa 25 depende dela); aqui só se delega.
 */
export function temCoordenadasReais(l: Pick<LixeiraDetalhe, 'latitude' | 'longitude'>): boolean {
  return !ehSentinelaSemLocalizacao(l)
}

export interface ExemploOcupacao {
  distanciaMm: number
  alturaUtilMm: number
  zonaMortaMm: number
  /** Resultado da fórmula já arredondado e limitado a 0–100, como o backend grava. */
  resultado: number
}

/**
 * Reconstitui o cálculo do backend (CLAUDE.md §11.4) com os números da última leitura, para a tela
 * mostrar COMO a ocupação nasce da distância. Só devolve o exemplo se bater com o valor gravado;
 * se não bater (geometria de outra época), é melhor não mostrar do que mostrar um cálculo falso.
 */
export function exemploDeCalculo(l: Pick<LixeiraDetalhe, 'altura_util_mm' | 'zona_morta_mm'>, leitura: Leitura | null): ExemploOcupacao | null {
  if (!leitura) return null
  const util = l.altura_util_mm - l.zona_morta_mm
  if (util <= 0) return null
  const bruto = ((l.altura_util_mm - leitura.bruto.distancia_mm) / util) * 100
  const resultado = Math.min(100, Math.max(0, Math.round(bruto)))
  if (resultado !== leitura.derivado.ocupacao_pct) return null
  return { distanciaMm: leitura.bruto.distancia_mm, alturaUtilMm: l.altura_util_mm, zonaMortaMm: l.zona_morta_mm, resultado }
}

/** A última leitura veio de um dispositivo diferente do instalado hoje (troca de ESP32). */
export function leituraDeOutroDispositivo(l: Pick<LixeiraDetalhe, 'instalacao_ativa'>, leitura: Leitura | null): boolean {
  if (!leitura) return false
  return l.instalacao_ativa?.dispositivo.id !== leitura.dispositivo.id
}
