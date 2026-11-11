import { type Coordenadas, LIMITE_LATITUDE, LIMITE_LONGITUDE, coordenadasValidas, ehSentinelaSemLocalizacao, limitarCasas } from './localizacao'

/**
 * Coordenadas como TEXTO de formulário (o que o input guarda) ↔ NÚMERO do par (o que a API recebe).
 * As regras espelham as do backend só como cortesia (contrato-administracao §4); o Laravel decide.
 *
 * - latitude e longitude são tratadas como um PAR e nunca invertidas (latitude primeiro, como a API);
 * - até 6 casas decimais: a API recusa mais com 422. O que vem do clique no mapa é limitado a 6 casas
 *   (ver `textoDe`); o que o usuário DIGITA com mais casas é recusado, nunca arredondado em silêncio;
 * - o par exato (0, 0) é a sentinela de "sem localização" e não é uma localização que se possa salvar.
 */

const DECIMAL = /^-?\d+([.,]\d{1,6})?$/

const paraNumero = (t: string) => Number(t.trim().replace(',', '.'))

/** Número do par → texto do input. Sem notação científica, até 6 casas, ponto decimal. */
export function textoDe(n: number): string {
  return String(limitarCasas(n))
}

export interface ErrosPar {
  latitude?: string
  longitude?: string
  /** Erro do par como um todo (ex.: o (0, 0) reservado). */
  par?: string
}

export interface ResultadoPar {
  /** O par válido, pronto para enviar; `null` enquanto houver erro ou campo vazio. */
  par: Coordenadas | null
  erros: ErrosPar
  /** Os dois campos estão vazios (nada digitado ainda): não é um erro, é um estado inicial. */
  vazio: boolean
}

export function lerPar(latitude: string, longitude: string): ResultadoPar {
  const vazio = latitude.trim() === '' && longitude.trim() === ''
  if (vazio) return { par: null, erros: {}, vazio: true }

  const erros: ErrosPar = {}
  if (!DECIMAL.test(latitude.trim()) || Math.abs(paraNumero(latitude)) > LIMITE_LATITUDE) {
    erros.latitude = `Latitude de −${LIMITE_LATITUDE} a ${LIMITE_LATITUDE}, com até 6 casas.`
  }
  if (!DECIMAL.test(longitude.trim()) || Math.abs(paraNumero(longitude)) > LIMITE_LONGITUDE) {
    erros.longitude = `Longitude de −${LIMITE_LONGITUDE} a ${LIMITE_LONGITUDE}, com até 6 casas.`
  }
  if (erros.latitude || erros.longitude) return { par: null, erros, vazio: false }

  const par: Coordenadas = { latitude: paraNumero(latitude) + 0, longitude: paraNumero(longitude) + 0 }
  if (!coordenadasValidas(par)) return { par: null, erros: { par: 'As coordenadas estão fora das faixas aceitas.' }, vazio: false }
  if (ehSentinelaSemLocalizacao(par)) {
    return { par: null, erros: { par: '0, 0 é o valor reservado para "localização não cadastrada". Escolha um ponto real.' }, vazio: false }
  }
  return { par, erros: {}, vazio: false }
}

export function mesmoPar(a: Coordenadas, b: Coordenadas): boolean {
  return a.latitude === b.latitude && a.longitude === b.longitude
}
