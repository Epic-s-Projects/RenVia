import L from 'leaflet'
import type { EstadoLixeira, Origem } from '@/api/tipos'
import { type ConectividadeOuSem, ROTULO_CONECTIVIDADE, ROTULO_ESTADO, ROTULO_ORIGEM } from '@/features/lixeiras/apresentacao'

/**
 * Marcador do mapa. TRÊS dimensões independentes, cada uma numa linguagem visual própria (nunca só cor):
 *  - ESTADO (alertas abertos): forma + cor de preenchimento. normal = círculo verde, atenção = quadrado
 *    arredondado âmbar, crítico = octógono vermelho (as mesmas formas dos ícones CircleCheck /
 *    TriangleAlert / OctagonAlert usados nos selos). O número dentro é a ocupação da última medição.
 *  - CONECTIVIDADE: o selinho no canto. online = ponto verde; offline = anel cinza cortado; nunca
 *    comunicou = anel tracejado; sem dispositivo = quadrado cinza.
 *  - ORIGEM: o anel em volta. real = anel sólido escuro; simulado = anel segmentado (tracejado).
 * Sem leitura, o centro mostra "–" (nunca 0 %).
 *
 * O texto acessível completo vai DENTRO do marcador (visualmente oculto): o leitor de tela anuncia
 * "REN-001 · Crítico · 82 % · Offline · Real".
 *
 * Este arquivo é só o HTML e o ícone; os estilos estão em mapa.css.
 */

export interface DadosPino {
  codigo: string
  estado: EstadoLixeira
  conectividade: ConectividadeOuSem
  origem: Origem
  /** Ocupação da última medição. `null` = sem leitura. */
  ocupacao: number | null
  selecionado: boolean
}

/** Tamanho do ícone (px): o corpo mede 38; o resto é folga para a aura da seleção e o selinho. */
export const TAMANHO_PINO = 52

// O `html` do divIcon entra no DOM como HTML, e o código da lixeira é texto cadastrado: precisa ser escapado.
function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

/** O texto que descreve o pino inteiro, para leitor de tela e tooltip nativo. */
export function rotuloDoPino(d: Omit<DadosPino, 'selecionado'>): string {
  const ocupacao = d.ocupacao === null ? 'sem leitura' : `${d.ocupacao} %`
  return [d.codigo, ROTULO_ESTADO[d.estado], ocupacao, ROTULO_CONECTIVIDADE[d.conectividade], ROTULO_ORIGEM[d.origem]].join(' · ')
}

export function htmlDoPino(d: DadosPino): string {
  const classes = ['pino', `pino--${d.estado}`, `pino--${d.origem}`, `pino--${d.conectividade}`, d.selecionado ? 'pino--selecionado' : '']
    .filter(Boolean)
    .join(' ')
  const valor = d.ocupacao === null ? '–' : String(d.ocupacao)
  return (
    `<span class="${classes}" data-estado="${d.estado}" data-origem="${d.origem}" data-conectividade="${d.conectividade}">` +
    `<span class="pino__aura" aria-hidden="true"></span>` +
    `<span class="pino__corpo" aria-hidden="true"><span class="pino__valor">${valor}</span></span>` +
    `<span class="pino__conn" aria-hidden="true"></span>` +
    `<span class="pino__texto">${escaparHtml(rotuloDoPino(d))}</span>` +
    `</span>`
  )
}

export function iconeDoPino(d: DadosPino): L.DivIcon {
  return L.divIcon({
    html: htmlDoPino(d),
    className: 'pino-renvia',
    iconSize: [TAMANHO_PINO, TAMANHO_PINO],
    iconAnchor: [TAMANHO_PINO / 2, TAMANHO_PINO / 2],
  })
}
