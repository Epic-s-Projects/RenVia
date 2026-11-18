import { type Coordenadas, coordenadasValidas } from './localizacao'
import { distanciaEmLinhaRetaM } from './distancia'

/**
 * LIGAÇÃO INDICATIVA (Etapa 31): uma linha reta entre um ponto de partida escolhido no mapa e uma lixeira.
 * Mostra a DIREÇÃO até a lixeira. NÃO é percurso: o RenVia não calcula caminhos nem tempos, porque a
 * cobertura dos caminhos internos do campus da FHO no OpenStreetMap é insuficiente (as rotas que um
 * serviço de roteamento devolvia seguiam vias de serviço e estacionamentos, com 25 a 38 m de salto entre
 * a via e a lixeira). Se um dia houver caminhos verificados, a geometria (hoje exatamente 2 pontos)
 * poderá virar uma lista maior; isso NÃO é feito agora.
 *
 * Tudo aqui vive só no estado do React: nada é enviado ao Laravel nem gravado.
 */

/** Texto obrigatório junto às informações da ligação. */
export const AVISO_LIGACAO =
  'Ligação indicativa: esta linha mostra a direção até a lixeira, mas não representa um percurso pelas ruas ou caminhos do campus.'

export const MENSAGEM_DESTINO_SEM_LOCALIZACAO = 'Esta lixeira não possui localização cadastrada. Não é possível traçar a ligação.'
export const MENSAGEM_DESTINO_LOCALIZACAO_DESCONHECIDA = 'A localização desta lixeira ainda não foi verificada. Tente novamente em instantes.'

/** O destino escolhido: o id da lixeira (único; o código só é único dentro da organização) e se foi escolha MANUAL. */
export interface DestinoEscolhido {
  id: number
  /** `true`: o usuário escolheu esta lixeira na fila. `false`: veio de "Traçar ligação até a mais prioritária". */
  manual: boolean
}

export interface Ligacao {
  origem: Coordenadas
  destino: Coordenadas
  /** Haversine, em metros; `null` só com coordenada inválida (não acontece com pontos já validados). */
  distanciaM: number | null
}

/** A ligação só existe com DUAS coordenadas válidas. Sem origem não há linha, nem uma origem fictícia. */
export function montarLigacao(origem: Coordenadas | null, destino: Coordenadas | null): Ligacao | null {
  if (!origem || !destino || !coordenadasValidas(origem) || !coordenadasValidas(destino)) return null
  return { origem, destino, distanciaM: distanciaEmLinhaRetaM(origem, destino) }
}

/** Identifica a GEOMETRIA: o enquadramento só se repete quando ela muda de fato, não a cada atualização de dados. */
export function assinaturaDaLigacao(l: Ligacao | null): string {
  return l ? `${l.origem.latitude},${l.origem.longitude}>${l.destino.latitude},${l.destino.longitude}` : ''
}
