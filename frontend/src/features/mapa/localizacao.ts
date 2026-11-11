import { normalizar } from '@/lib/texto'

/**
 * Regras de LOCALIZAÇÃO das lixeiras (Etapa 25). Funções puras: nada aqui toca o Leaflet nem a rede.
 *
 * O par exato (0, 0) é a SENTINELA de "localização não cadastrada" (as colunas são NOT NULL, então o
 * cadastro grava 0, 0 até alguém definir o ponto). Não é um ponto no Golfo da Guiné: nunca vira
 * marcador. A verificação é sobre o PAR: (0, -47.6) ou (-22.1, 0) são pontos válidos (a linha do
 * Equador e o meridiano de Greenwich existem).
 */

export interface Coordenadas {
  latitude: number
  longitude: number
}

/** Faixas aceitas pelo backend (chk_lixeiras_latitude / chk_lixeiras_longitude, contrato-administracao §4). */
export const LIMITE_LATITUDE = 90
export const LIMITE_LONGITUDE = 180

/** Casas decimais aceitas pela API (NUMERIC(9,6): mais que isso seria arredondado em silêncio pelo banco). */
export const CASAS_DECIMAIS = 6

/** O par exato (0, 0): "localização não cadastrada". */
export function ehSentinelaSemLocalizacao(c: Coordenadas): boolean {
  return c.latitude === 0 && c.longitude === 0
}

/** Números finitos dentro das faixas do backend. */
export function coordenadasValidas(c: Coordenadas): boolean {
  return (
    Number.isFinite(c.latitude) &&
    Number.isFinite(c.longitude) &&
    Math.abs(c.latitude) <= LIMITE_LATITUDE &&
    Math.abs(c.longitude) <= LIMITE_LONGITUDE
  )
}

/** Tem localização cadastrada E plotável: válida e diferente da sentinela. É isto que vira marcador. */
export function temLocalizacao(c: Coordenadas | null | undefined): c is Coordenadas {
  return c != null && coordenadasValidas(c) && !ehSentinelaSemLocalizacao(c)
}

/** "−22,376053, −47,370109" no formato do usuário (6 casas, vírgula). */
export function formatarCoordenadas(c: Coordenadas): string {
  const f = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 6, maximumFractionDigits: 6 })
  return `${f(c.latitude)}, ${f(c.longitude)}`
}

/**
 * Limita a 6 casas (o que a API aceita). Não é "arredondar à toa": 6 casas são ~0,1 m, e a API recusa
 * mais que isso com 422. Devolve NÚMERO (zeros à direita somem), e normaliza -0 para 0.
 */
export function limitarCasas(n: number): number {
  const r = Number(n.toFixed(CASAS_DECIMAIS))
  return Object.is(r, -0) ? 0 : r
}

// ── Enquadramento ───────────────────────────────────────────────────────────

/** Zoom ao enquadrar UM ponto só (nível de rua/prédio). */
export const ZOOM_UM_PONTO = 17
/** Zoom máximo ao enquadrar vários pontos muito próximos (evita encostar o mapa no chão). */
export const ZOOM_MAXIMO_ENQUADRAMENTO = 18

export type Enquadramento =
  | { tipo: 'nenhum' }
  | { tipo: 'ponto'; centro: Coordenadas; zoom: number }
  | { tipo: 'limites'; sudoeste: Coordenadas; nordeste: Coordenadas }

/**
 * Como enquadrar os pontos: nenhum (usa a referência inicial), um (centraliza com zoom fixo) ou vários
 * (limites que os contêm). Só entram pontos com localização: o (0, 0) nunca estica o mapa até a África.
 * Pontos idênticos contam como UM.
 */
export function enquadramentoDe(pontos: readonly Coordenadas[]): Enquadramento {
  const validos = pontos.filter(temLocalizacao)
  if (validos.length === 0) return { tipo: 'nenhum' }

  const latitudes = validos.map((p) => p.latitude)
  const longitudes = validos.map((p) => p.longitude)
  const sudoeste = { latitude: Math.min(...latitudes), longitude: Math.min(...longitudes) }
  const nordeste = { latitude: Math.max(...latitudes), longitude: Math.max(...longitudes) }

  if (sudoeste.latitude === nordeste.latitude && sudoeste.longitude === nordeste.longitude) {
    return { tipo: 'ponto', centro: sudoeste, zoom: ZOOM_UM_PONTO }
  }
  return { tipo: 'limites', sudoeste, nordeste }
}

/** Assinatura estável do CONJUNTO de pontos: o mapa só se reenquadra quando ela muda, não a cada atualização. */
export function assinaturaDosPontos(pontos: readonly (Coordenadas & { id: number })[]): string {
  return pontos
    .filter(temLocalizacao)
    .map((p) => `${p.id}:${p.latitude},${p.longitude}`)
    .sort()
    .join('|')
}

// ── Referência inicial (sem nenhum ponto localizado) ────────────────────────

export interface ReferenciaInicial {
  centro: Coordenadas
  zoom: number
  /** De onde veio a referência (para a legenda e para o relatório). */
  origem: string
}

/** Vista neutra do país, sem assumir nenhuma organização. */
export const REFERENCIA_BRASIL: ReferenciaInicial = {
  centro: { latitude: -14.235, longitude: -51.9253 },
  zoom: 4,
  origem: 'Vista geral do Brasil (nenhuma localização cadastrada)',
}

/**
 * Campus da FHO em Araras-SP. VERIFICADO (Etapa 25): o endereço oficial (documentos do MEC: Av. Dr.
 * Maximiliano Baruto, 500, Jardim Universitário, Araras) coincide com o ponto "Uniararas Campus…, 500,
 * Avenida Maximiliano Baruto" do OpenStreetMap, em −22,3760527, −47,3701092. É só uma REFERÊNCIA DE VISTA
 * (onde o mapa abre), nunca um marcador e nunca gravada como localização de lixeira.
 */
const CAMPUS_FHO: ReferenciaInicial = {
  centro: { latitude: -22.3760527, longitude: -47.3701092 },
  zoom: 16,
  origem: 'Campus da FHO em Araras-SP (referência de vista)',
}

/**
 * Referência por organização. Casa pelo NOME porque o frontend de admin/operador não recebe a cidade
 * da organização (só `id` e `nome`, em /auth/me). Organizações diferentes NÃO herdam o campus da FHO:
 * sem correspondência, vale a vista do Brasil. A solução definitiva é um campo de localização na
 * organização (mudança de schema; ver relatório da Etapa 25).
 */
const REFERENCIAS: readonly { reconhece: (nomeNormalizado: string) => boolean; referencia: ReferenciaInicial }[] = [
  { reconhece: (n) => n.includes('herminio ometto') || /\bfho\b/.test(n) || n.includes('uniararas'), referencia: CAMPUS_FHO },
]

export function referenciaInicial(nomeDaOrganizacao: string | null | undefined): ReferenciaInicial {
  const nome = normalizar(nomeDaOrganizacao ?? '')
  return REFERENCIAS.find((r) => r.reconhece(nome))?.referencia ?? REFERENCIA_BRASIL
}
