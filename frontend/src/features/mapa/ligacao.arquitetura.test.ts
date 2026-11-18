import { describe, expect, it } from 'vitest'
import { fontesDoApp, fs, SRC } from '@/test/contraste'

/**
 * Trava da Etapa 31: a ligação do mapa é uma LINHA RETA indicativa, calculada no navegador com o que já
 * foi carregado. Falha se alguém introduzir roteamento externo, geolocalização, persistência da origem ou
 * uma chamada de rede neste recorte, sem uma decisão nova (CLAUDE.md §16, Etapa 31: a cobertura dos caminhos
 * internos do campus no OpenStreetMap é insuficiente para um serviço de roteamento).
 */

const DIR = `${SRC}/features/mapa`
const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
const fontes = Object.entries(fontesDoApp())
  .filter(([a]) => a.startsWith('features/mapa/'))
  .map(([a, t]) => [a.replace('features/mapa/', ''), semComentarios(t)] as const)
const arquivosDaLigacao = ['ligacao.ts', 'distancia.ts', 'PainelLigacao.tsx']

describe('a ligação é local, simples e honesta', () => {
  it('nenhum provedor de rotas nem de mapas pagos no código do mapa', () => {
    for (const [arquivo, codigo] of fontes) {
      expect(codigo, arquivo).not.toMatch(/openrouteservice|heigit|router\.project-osrm|routing\.openstreetmap|osrm|graphhopper|valhalla|mapbox|maps\.googleapis|google\.com\/maps/i)
    }
  })

  it('nenhuma geolocalização do navegador: a origem é só o ponto que a pessoa escolhe', () => {
    for (const [arquivo, codigo] of fontes) expect(codigo, arquivo).not.toMatch(/geolocation|getCurrentPosition|watchPosition/)
  })

  it('a origem não é persistida: nem armazenamento do navegador, nem rede, nos arquivos da ligação', () => {
    for (const arquivo of arquivosDaLigacao) {
      const codigo = fontes.find(([a]) => a === arquivo)![1]
      expect(codigo, arquivo).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|\bfetch\(|XMLHttpRequest|useMutation|useQuery/)
    }
  })

  it('a MapaPage só usa as consultas que já existiam (lixeiras e alertas) e nenhuma mutação para a ligação', () => {
    const pagina = fontes.find(([a]) => a === 'MapaPage.tsx')![1]
    expect(pagina).not.toMatch(/useMutation/)
    expect(pagina).not.toMatch(/\/api\/v1\/(rotas|roteamento|ligacao)/)
  })

  it('a geometria da ligação tem exatamente dois pontos (origem e destino), sem curvas, desvios ou algoritmos de grafo', () => {
    const leaflet = fontes.find(([a]) => a === 'MapaLeaflet.tsx')![1]
    expect(leaflet).toMatch(/const posicoes: L\.LatLngTuple\[\] = \[\s*\[ligacao\.origem\.latitude, ligacao\.origem\.longitude\],\s*\[ligacao\.destino\.latitude, ligacao\.destino\.longitude\],\s*\]/)
    for (const [arquivo, codigo] of fontes) expect(codigo, arquivo).not.toMatch(/dijkstra|a-star|astar|grafo|bezier|curva/i)
  })

  it('a linha é tracejada (dashArray) e nunca captura o ponteiro', () => {
    const leaflet = fontes.find(([a]) => a === 'MapaLeaflet.tsx')![1]
    expect(leaflet).toMatch(/className="ligacao-linha"[^>]*dashArray="10 9"/)
    const camadas = [...leaflet.matchAll(/<(Polyline|CircleMarker)\b[^>]*>/g)].map((m) => m[0])
    expect(camadas.length).toBeGreaterThanOrEqual(3)
    for (const c of camadas) expect(c).toMatch(/interactive=\{false\}/)
  })

  it('o CSS da linha está definido (roxo com halo claro) e vale nos dois temas porque o mapa base é claro', () => {
    const css = fs.readFileSync(`${DIR}/mapa.css`, 'utf-8').split('\r\n').join('\n')
    expect(css).toMatch(/\.ligacao-linha\s*\{[^}]*stroke:\s*#8424c9/)
    expect(css).toMatch(/\.ligacao-halo\s*\{[^}]*stroke:\s*#ffffff/)
    expect(css).not.toMatch(/\.dark\s+\.ligacao/) // não há variação por tema: o mapa base é claro nos dois
  })

  it('os textos da interface nunca prometem rota real, melhor rota, tempo de chegada nem percurso recomendado', () => {
    const textos = arquivosDaLigacao.map((a) => fontes.find(([f]) => f === a)![1]).join('\n')
    expect(textos).not.toMatch(/rota real|melhor rota|rota otimizada|caminho mais curto|tempo de chegada|percurso recomendado|tempo estimado/i)
  })
})
