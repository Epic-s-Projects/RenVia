import { describe, expect, it } from 'vitest'
import { css, fontesDoApp, fs, SRC, tokensDoTema } from './contraste'

/**
 * Trava da arquitetura de temas (Etapa 26): UMA fonte de verdade (a classe `.dark` no <html>), nenhum
 * mecanismo concorrente, e nenhuma cor literal escapando dos tokens (que ficaria igual nos dois temas).
 * Falha quando alguém reabre o problema da Etapa 21 (componentes seguindo o sistema operacional) ou
 * reintroduz uma cor fixa de tela clara.
 */

const fontes = fontesDoApp()
const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
const mapaCss = fs.readFileSync(`${SRC}/features/mapa/mapa.css`, 'utf-8')

describe('uma única fonte de verdade para o tema', () => {
  it('o CSS não segue o sistema operacional (nenhum prefers-color-scheme, nem no mapa)', () => {
    expect(semComentarios(css)).not.toMatch(/prefers-color-scheme/)
    expect(semComentarios(mapaCss)).not.toMatch(/prefers-color-scheme/)
  })

  it('o variant `dark:` do Tailwind vale só sob a classe .dark', () => {
    expect(css).toMatch(/@custom-variant dark \(&:is\(\.dark, \.dark \*\)\);/)
  })

  it('color-scheme dos controles nativos acompanha o tema: claro em :root, escuro em .dark, e só aí', () => {
    expect(tokensDoTema('claro')['color-scheme']).toBeUndefined() // não é variável (--x), é propriedade
    const ocorrencias = [...semComentarios(css).matchAll(/color-scheme:\s*(\w+)/g)].map((m) => m[1])
    expect(ocorrencias).toEqual(['light', 'dark'])
    expect(css).toMatch(/:root \{\s*color-scheme: light;/)
    expect(css).toMatch(/\.dark \{\s*color-scheme: dark;/)
  })

  it('nenhum código do app lê o tema do sistema nem escolhe tema por conta própria', () => {
    for (const [arquivo, texto] of Object.entries(fontes)) {
      const codigo = semComentarios(texto)
      expect(codigo, arquivo).not.toMatch(/prefers-color-scheme/)
      // Só lib/tema.ts mexe na classe `dark` do documento.
      if (arquivo !== 'lib/tema.ts') expect(codigo, arquivo).not.toMatch(/classList\.(add|remove|toggle)\(\s*['"]dark['"]/)
    }
  })

  it('só lib/tema.ts usa o localStorage da preferência (nada de segunda cópia da regra)', () => {
    const usam = Object.entries(fontes)
      .filter(([, t]) => semComentarios(t).includes('renvia:tema'))
      .map(([a]) => a)
    expect(usam).toEqual(['lib/tema.ts'])
  })
})

describe('nenhuma cor fixa de tema claro fora dos tokens', () => {
  const PROIBIDAS: [RegExp, string][] = [
    [/\bbg-white(?![/\w-])/, 'bg-white (use bg-card ou bg-campo)'],
    [/\btext-black\b/, 'text-black'],
    [/\b(bg|text|border|ring|fill|stroke)-verde-(50|100|800|900)\b/, 'verde-50/100/800/900 como cor de tela (use cromo, solido, forte, marca-*, tinta*)'],
    [/\b(bg|text|border)-(slate|gray|zinc|neutral|stone)-\d+/, 'paleta cinza do Tailwind'],
  ]

  it.each(Object.entries(fontes))('%s', (arquivo, texto) => {
    const codigo = semComentarios(texto)
    for (const [padrao, nome] of PROIBIDAS) {
      // O véu do Sheet é `bg-black/10` no claro, com a variante escura ao lado.
      if (arquivo === 'components/ui/sheet.tsx') continue
      expect(codigo, `${arquivo}: ${nome}`).not.toMatch(padrao)
    }
  })

  it('nenhum literal hexadecimal de cor em TS/TSX (as cores vêm de var(--token))', () => {
    // lib/tema.ts: a cor da barra do navegador (<meta theme-color>) não pode ser variável CSS.
    const ADMITIDOS = new Set(['lib/tema.ts'])
    const achados = Object.entries(fontes)
      .filter(([a]) => !ADMITIDOS.has(a))
      .flatMap(([a, t]) => [...semComentarios(t).matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/g)].map((m) => `${a}: ${m[0]}`))
    expect(achados).toEqual([])
  })

  it('o CSS do mapa não depende de variáveis de tema que o Tailwind poderia não emitir', () => {
    expect(mapaCss).not.toMatch(/var\(--color-/)
  })
})

describe('os tokens usados existem nos dois temas', () => {
  it('toda var(--x) citada em TS/TSX e no CSS do mapa está definida em :root e em .dark (ou é do tema embutido)', () => {
    const claro = tokensDoTema('claro')
    const escuro = tokensDoTema('escuro')
    const externas = new Set(['--radius', '--tw-', '--font-sans', '--radix', '--animate', '--pino', '--color-', '--spacing'])
    const usadas = new Set<string>()
    for (const t of [...Object.values(fontes), mapaCss]) {
      for (const m of semComentarios(t).matchAll(/var\((--[\w-]+)/g)) usadas.add(m[1]!)
    }
    for (const nome of usadas) {
      if ([...externas].some((p) => nome.startsWith(p))) continue
      expect(claro, `${nome} no claro`).toHaveProperty(nome)
      expect(escuro, `${nome} no escuro`).toHaveProperty(nome)
    }
    expect(usadas.size).toBeGreaterThan(10)
  })
})

describe('acessibilidade visual (Etapa 26.1): o que o teste de contraste não enxerga no JSX', () => {
  const literais = (texto: string) => [...semComentarios(texto).matchAll(/(['"`])((?:\.|(?!\1).)*)\1/g)].map((m) => m[2]!)

  it('anel de foco sem borda cheia usa a cor CHEIA (ring-ring/50 dava 2,2:1 no claro e 2,9:1 no escuro)', () => {
    const achados: string[] = []
    for (const [arquivo, texto] of Object.entries(fontes)) {
      for (const lit of literais(texto)) {
        if (!/focus-visible:(after:)?ring-ring\/\d+/.test(lit)) continue
        // Com `focus-visible:border-ring` (campos e botões do shadcn) a borda cheia já é o indicador.
        if (!lit.includes('focus-visible:border-ring')) achados.push(`${arquivo}: ${lit.slice(0, 90)}`)
      }
    }
    expect(achados).toEqual([])
  })

  it('o outline padrão de foco dos elementos sem estilo próprio é a cor cheia do anel', () => {
    expect(semComentarios(css)).toMatch(/@apply border-border outline-ring;/)
    expect(semComentarios(css)).not.toMatch(/outline-ring\/\d+/)
  })

  it('texto secundário não usa transparência (text-muted-foreground/NN derrubava o contraste: 80 % dava 3,6:1)', () => {
    const achados = Object.entries(fontes).filter(([, t]) => /text-muted-foreground\/\d+/.test(semComentarios(t))).map(([a]) => a)
    expect(achados).toEqual([])
  })

  it('texto pequeno do cromo (rodapé, títulos de seção do menu) tem pelo menos 55 % de branco', () => {
    const shell = semComentarios(fontes['components/layout/AppShell.tsx']!)
    const alfas = [...shell.matchAll(/(?:text-xs|text-\[11px\])[^"]*?text-white\/(\d+)/g)].map((m) => Number(m[1]))
    expect(alfas.length).toBeGreaterThanOrEqual(3)
    for (const a of alfas) expect(a).toBeGreaterThanOrEqual(55)
  })

  it('os três selos de estado têm o contorno interno semântico (limite do selo, sem mudar o tamanho)', () => {
    const selos = semComentarios(fontes['components/dominio/indicadores.tsx']!)
    for (const estado of ['normal', 'atencao', 'critico']) {
      expect(selos).toMatch(new RegExp(`bg-status-${estado} text-status-${estado}-texto ring-1 ring-inset ring-selo-borda-${estado}`))
    }
  })

  it('o fundo do campo desabilitado não usa a cor da borda (a borda ficou mais escura)', () => {
    expect(semComentarios(fontes['components/ui/input.tsx']!)).not.toMatch(/bg-input/)
  })

  it('campos de formulário e filtros usam a borda de campo (border-input), não a hairline decorativa', () => {
    const alertas = fontes['features/alertas/AlertasPage.tsx']!
    expect(alertas).toMatch(/<select[\s\S]{0,400}border-input/)
    expect(fontes['components/formulario/Campo.tsx']).toMatch(/border border-input bg-campo/)
    expect(fontes['components/ui/input.tsx']).toMatch(/border border-input/)
  })
})
