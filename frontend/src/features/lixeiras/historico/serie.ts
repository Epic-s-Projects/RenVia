import type { Leitura, TipoDispositivo } from '@/api/tipos'

/**
 * Prepara as leituras para o gráfico SEM inventar dado:
 *  - ordena por `medido_em` (depois `id`), nunca por `recebido_em` (contrato-consultas §1.2);
 *  - não completa períodos vazios com zero e não interpola: onde há uma lacuna maior que o limite
 *    de "offline" (3 × intervalo de envio), a linha é INTERROMPIDA por um ponto nulo;
 *  - separa leituras de dispositivo real e simulado em séries distintas, que nunca se ligam.
 */

/** Mesmo fator da conectividade (ConsultaLixeiras::FATOR_OFFLINE, contrato-consultas §1.4). */
export const FATOR_LACUNA = 3

export interface PontoSerie {
  /** Instante (ms) de `medido_em`: o eixo X. */
  t: number
  real: number | null
  simulado: number | null
  /** `null` nos pontos de interrupção, que não são medições. */
  leitura: Leitura | null
  /** Sem vizinho ligado à mesma série: precisa de marcador, senão a linha não o desenha. */
  isolado: boolean
}

export interface SerieOcupacao {
  pontos: PontoSerie[]
  /** Quantidade real de leituras (sem os pontos de interrupção). */
  quantidade: number
  tipos: TipoDispositivo[]
  lacunas: number
}

const instante = (l: Leitura) => Date.parse(l.medido_em)

/** `medido_em` crescente, `id` como desempate; remove ids repetidos (páginas que se sobrepuseram). */
export function ordenarCronologico(leituras: readonly Leitura[]): Leitura[] {
  const porId = new Map<number, Leitura>()
  for (const l of leituras) porId.set(l.id, l)
  return [...porId.values()].sort((a, b) => instante(a) - instante(b) || a.id - b.id)
}

export function prepararSerie(leituras: readonly Leitura[], intervaloEnvioS: number): SerieOcupacao {
  const ordenadas = ordenarCronologico(leituras)
  const limiteMs = FATOR_LACUNA * intervaloEnvioS * 1000
  const pontos: PontoSerie[] = []
  const tipos = new Set<TipoDispositivo>()
  let lacunas = 0

  ordenadas.forEach((l, i) => {
    const anterior = ordenadas[i - 1]
    if (anterior && instante(l) - instante(anterior) > limiteMs) {
      lacunas += 1
      pontos.push({
        t: Math.round((instante(anterior) + instante(l)) / 2),
        real: null,
        simulado: null,
        leitura: null,
        isolado: false,
      })
    }
    tipos.add(l.dispositivo.tipo)
    pontos.push({
      t: instante(l),
      real: l.dispositivo.tipo === 'real' ? l.derivado.ocupacao_pct : null,
      simulado: l.dispositivo.tipo === 'simulado' ? l.derivado.ocupacao_pct : null,
      leitura: l,
      isolado: false,
    })
  })

  // Isolado: nenhum vizinho imediato é ponto da mesma série (a linha não o desenharia).
  pontos.forEach((p, i) => {
    if (!p.leitura) return
    const tipo = p.leitura.dispositivo.tipo
    const liga = (v: PontoSerie | undefined) => v?.leitura?.dispositivo.tipo === tipo
    p.isolado = !liga(pontos[i - 1]) && !liga(pontos[i + 1])
  })

  return { pontos, quantidade: ordenadas.length, tipos: [...tipos], lacunas }
}
