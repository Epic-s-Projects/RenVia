/**
 * Geometria do ESQUEMA 2D da lixeira (Etapa 25). Funções puras: decidem ONDE cada elemento do SVG fica,
 * a partir dos números que a API entrega. Não calculam ocupação.
 *
 * REGRA ESSENCIAL: o Laravel calcula a ocupação (CLAUDE.md §11.4); o desenho só a REPRESENTA. A altura
 * do preenchimento vem de `ocupacao_pct`, aplicada à faixa que vai da zona morta até o fundo:
 *   ocupação 0 %   → superfície no fundo
 *   ocupação 100 % → superfície no limite da zona morta (distância <= zona morta é 100 %, §11.4)
 * A distância bruta (`distancia_mm`) NÃO move o desenho: ela é mostrada como veio. Se estiver fora da
 * faixa útil, o esquema AVISA (e a superfície fica onde `ocupacao_pct` a põe, que a API já limitou a
 * 0 ou 100): o desenho nunca é ajustado para "fazer a distância caber".
 *
 * É um esquema, não um modelo dimensional: a CF10 é afunilada, e a silhueta é uma simplificação. A
 * altura é proporcional à altura útil (com limites de legibilidade), então lixeiras de alturas
 * diferentes têm esquemas de tamanhos diferentes.
 */

export const LARGURA_ESQUEMA = 360
/** Onde o corpo da lixeira começa (abaixo do sensor e da tampa). */
export const Y_CORPO = 46
/** Abaixo do fundo: espaço para o rótulo do fundo. */
export const MARGEM_INFERIOR = 38

export const LARGURA_TOPO = 184
export const LARGURA_FUNDO = 124

const ALTURA_PX_MIN = 170
const ALTURA_PX_MAX = 300
/** Pixels do esquema por milímetro de altura útil (antes dos limites de legibilidade). */
const PX_POR_MM = 0.75
/** A zona morta nunca fica mais fina que isto (senão some em lixeiras altas) nem passa de 40 % do corpo. */
const ZONA_PX_MIN = 14
const ZONA_FRACAO_MAX = 0.4

export type ForaDaFaixa = 'alem_do_fundo' | 'na_zona_morta' | null

export interface EntradaEsquema {
  alturaUtilMm: number
  zonaMortaMm: number
  /** O que a API calculou. `null` = sem leitura (nunca 0 %). */
  ocupacaoPct: number | null
  /** O que o sensor mediu, como veio. `null` = sem leitura. */
  distanciaMm: number | null
}

export interface Esquema {
  valido: boolean
  /** Por que a geometria não dá para desenhar (só quando `valido` é falso). */
  motivoInvalido: string | null
  viewLargura: number
  viewAltura: number
  yTopo: number
  yZonaMorta: number
  yFundo: number
  alturaPx: number
  zonaPx: number
  /** Posição da superfície do material. `null` sem leitura. */
  ySuperficie: number | null
  /** `ocupacao_pct / 100`, limitada a [0, 1] só para desenhar. `null` sem leitura. */
  fracao: number | null
  foraDaFaixa: ForaDaFaixa
}

const limitar = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** Largura do corpo a uma altura y (interpola o afunilamento). */
export function larguraEm(esquema: Pick<Esquema, 'yTopo' | 'yFundo'>, y: number): number {
  const t = limitar((y - esquema.yTopo) / (esquema.yFundo - esquema.yTopo), 0, 1)
  return LARGURA_TOPO + (LARGURA_FUNDO - LARGURA_TOPO) * t
}

/**
 * Onde fica a superfície para uma fração de preenchimento (0 a 1) da faixa útil: 0 → fundo, 1 → limite
 * da zona morta. É só geometria de DESENHO; a fração em si vem de `ocupacao_pct` (a API).
 */
export function ySuperficieDe(e: Pick<Esquema, 'yFundo' | 'yZonaMorta'>, fracao: number): number {
  return e.yFundo - limitar(fracao, 0, 1) * (e.yFundo - e.yZonaMorta)
}

export function calcularEsquema(e: EntradaEsquema): Esquema {
  const geometriaValida =
    Number.isFinite(e.alturaUtilMm) && Number.isFinite(e.zonaMortaMm) && e.alturaUtilMm > 0 && e.zonaMortaMm >= 0 && e.zonaMortaMm < e.alturaUtilMm

  // Geometria que não dá para desenhar: devolve um esquema seguro (medidas padrão) marcado como inválido.
  const alturaMm = geometriaValida ? e.alturaUtilMm : 260
  const zonaMm = geometriaValida ? e.zonaMortaMm : 20

  const alturaPx = limitar(alturaMm * PX_POR_MM, ALTURA_PX_MIN, ALTURA_PX_MAX)
  const zonaPx = limitar((zonaMm / alturaMm) * alturaPx, ZONA_PX_MIN, alturaPx * ZONA_FRACAO_MAX)
  const yTopo = Y_CORPO
  const yFundo = yTopo + alturaPx
  const yZonaMorta = yTopo + zonaPx

  const temLeitura = geometriaValida && e.ocupacaoPct !== null && Number.isFinite(e.ocupacaoPct)
  const fracao = temLeitura ? limitar((e.ocupacaoPct as number) / 100, 0, 1) : null
  const ySuperficie = fracao === null ? null : ySuperficieDe({ yFundo, yZonaMorta }, fracao)

  let foraDaFaixa: ForaDaFaixa = null
  if (geometriaValida && e.distanciaMm !== null && Number.isFinite(e.distanciaMm)) {
    if (e.distanciaMm > alturaMm) foraDaFaixa = 'alem_do_fundo'
    else if (e.distanciaMm < zonaMm) foraDaFaixa = 'na_zona_morta'
  }

  return {
    valido: geometriaValida,
    motivoInvalido: geometriaValida ? null : 'A altura útil e a zona morta cadastradas não permitem desenhar o esquema.',
    viewLargura: LARGURA_ESQUEMA,
    viewAltura: yFundo + MARGEM_INFERIOR,
    yTopo,
    yZonaMorta,
    yFundo,
    alturaPx,
    zonaPx,
    ySuperficie,
    fracao,
    foraDaFaixa,
  }
}
