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
 * O par (0, 0) é a sentinela de "localização não cadastrada" (as colunas são NOT NULL e o contrato não
 * tem campo próprio para isso), não um ponto no Golfo da Guiné. A regra é única e vive em
 * features/mapa/localizacao.ts (o mapa depende dela); aqui só se delega.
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

/** Número em pt-BR com casas fixas; `null` (dado que não existe) vira "—", nunca 0. */
export function formatarNumero(v: number | null, casas = 0): string {
  return v === null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
}

/**
 * Valor que o firmware grava em `rssi` quando mede SEM conexão Wi-Fi (`RSSI_SEM_CONEXAO` em firmware/src/config.h):
 * o contrato exige `rssi` em toda leitura (−127 a 0) e o piso da faixa nunca ocorre com a placa conectada.
 * Mostrar "−127 dBm" como se fosse um sinal real enganaria quem lê.
 */
export const RSSI_SEM_WIFI = -127

export type SinalWifi =
  | { tipo: 'dbm'; valor: number }
  /** Medida sem Wi-Fi no instante (fila do store-and-forward): não é um sinal. */
  | { tipo: 'sem_wifi' }
  | { tipo: 'ausente' }

export function sinalWifi(rssi: number | null): SinalWifi {
  if (rssi === null) return { tipo: 'ausente' }
  if (rssi === RSSI_SEM_WIFI) return { tipo: 'sem_wifi' }
  return { tipo: 'dbm', valor: rssi }
}

/**
 * Por que as medições do cartão principal NÃO devem ser lidas como "agora". Só quem já está nos dados decide
 * (nenhum limite de tempo inventado: "online" é a conectividade que o Laravel já calcula).
 *  - `antes_da_coleta`: a coleta é posterior à medição (Etapa 35);
 *  - `outro_dispositivo`: a leitura veio de um dispositivo diferente do instalado hoje;
 *  - `sem_comunicacao`: o dispositivo instalado não está online (ou não há dispositivo).
 * `null` = nada a ressalvar (a idade da medição aparece de qualquer forma).
 */
export type RessalvaMedicoes = 'antes_da_coleta' | 'outro_dispositivo' | 'sem_comunicacao' | null

export function ressalvaDasMedicoes(l: Pick<LixeiraDetalhe, 'instalacao_ativa'>, leitura: Leitura, depoisDaColeta: boolean): RessalvaMedicoes {
  if (depoisDaColeta) return 'antes_da_coleta'
  if (leituraDeOutroDispositivo(l, leitura)) return 'outro_dispositivo'
  if (l.instalacao_ativa?.dispositivo.conectividade !== 'online') return 'sem_comunicacao'
  return null
}
