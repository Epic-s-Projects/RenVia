import { afterEach, beforeEach } from 'vitest'
import type { Alerta, LixeiraResumo } from '@/api/tipos'
import { paginaUnica, resposta } from '@/test/fabricas'
import { simularRede } from '@/test/ambiente'

/**
 * Ambiente dos testes do mapa (Etapa 25): o Leaflet no jsdom e a rede simulada. Sem rede real, sem
 * banco: nenhum teste toca o `renvia`.
 *
 * O jsdom não tem layout: todo elemento mede 0 × 0, e o Leaflet precisa de um tamanho para calcular
 * tiles e cliques. `comMapaComTamanho()` dá 800 × 600 só aos contêineres `.leaflet-container`.
 */

// jsdom não implementa createSVGRect: sem ele o Leaflet conclui que o navegador não tem SVG e não desenha
// polylines (a ligação indicativa, Etapa 31). Tem de rodar ANTES de o Leaflet ser carregado; os testes
// importam este arquivo antes do mapa. Só afeta camadas vetoriais, que nenhum teste anterior usava.
const svg = window.SVGSVGElement.prototype as unknown as { createSVGRect?: () => unknown }
svg.createSVGRect ??= () => ({})

export function comMapaComTamanho() {
  const largura = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
  const altura = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
  beforeEach(() => {
    const dimensao = (valor: number) => ({
      configurable: true,
      get(this: HTMLElement) {
        return this.classList?.contains('leaflet-container') ? valor : 0
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', dimensao(800))
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', dimensao(600))
  })
  afterEach(() => {
    if (largura) Object.defineProperty(HTMLElement.prototype, 'clientWidth', largura)
    if (altura) Object.defineProperty(HTMLElement.prototype, 'clientHeight', altura)
  })
}

export interface CenarioDoMapa {
  lixeiras: LixeiraResumo[]
  /**
   * Coordenadas por id, entregues NA LISTAGEM (contrato-consultas §3). (0, 0) = sem localização. Sem entrada,
   * o item da listagem vai SEM `latitude`/`longitude` (um servidor mais antigo ou uma resposta corrompida).
   */
  coordenadas: Record<number, { latitude: number; longitude: number }>
  /** Alertas abertos. Uma página só, a menos que `paginasDeAlertas` seja dado. */
  alertas?: Alerta[]
  /** Alertas abertos já divididos em páginas (para provar que a consulta lê TODAS). */
  paginasDeAlertas?: Alerta[][]
  /** Respostas extras antes das padrão (ex.: PATCH). */
  extras?: Parameters<typeof simularRede>[0]
}

/**
 * Registra as requisições e responde a lista (com as coordenadas dentro) e os alertas abertos.
 * O detalhe `GET /lixeiras/{id}` NÃO é simulado de propósito: se o mapa voltar a pedi-lo, a requisição
 * cai em `sem_simulacao` (500) e os testes que contam requisições de detalhe falham.
 */
export function redeDoMapa(c: CenarioDoMapa) {
  const comCoordenadas = () =>
    c.lixeiras.map((l) => {
      const coords = c.coordenadas[l.id]
      if (coords) return { ...l, ...coords }
      const { latitude: _latitude, longitude: _longitude, ...semPonto } = l
      return semPonto
    })

  return simularRede([
    ...(c.extras ?? []),
    (r) => (r.metodo === 'GET' && r.url.startsWith('/api/v1/lixeiras?') ? paginaUnica('lixeiras', comCoordenadas() as LixeiraResumo[]) : undefined),
    (r) => {
      if (r.metodo !== 'GET' || !r.url.startsWith('/api/v1/alertas?')) return undefined
      const consulta = new URLSearchParams(r.url.split('?')[1])
      if (consulta.get('situacao') !== 'aberto') return paginaUnica('alertas', [])
      const paginas = c.paginasDeAlertas
      if (!paginas) return paginaUnica('alertas', c.alertas ?? [])
      const pagina = Number(consulta.get('pagina') ?? 1)
      const total = paginas.reduce((n, p) => n + p.length, 0)
      return resposta(200, {
        alertas: paginas[pagina - 1] ?? [],
        paginacao: { pagina, por_pagina: 100, total, ultima_pagina: paginas.length },
      })
    },
  ])
}

/** Marcadores do Leaflet presentes no DOM. */
export const marcadores = () => Array.from(document.querySelectorAll<HTMLElement>('.leaflet-marker-icon.pino-renvia'))
