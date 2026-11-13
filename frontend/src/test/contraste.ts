/*
 * O Vitest roda com `css: false`, que esvazia até `import 'x.css?raw'`; e o tsconfig do app não traz os
 * tipos do Node. Por isso o arquivo é lido pelo módulo embutido do Node, acessado sem importá-lo.
 */
interface SistemaDeArquivos {
  readFileSync(caminho: string, codificacao: 'utf-8'): string
  readdirSync(caminho: string, opcoes: { withFileTypes: true }): { name: string; isDirectory(): boolean }[]
}
export const fs = (globalThis as unknown as { process: { getBuiltinModule(nome: string): SistemaDeArquivos } }).process.getBuiltinModule('node:fs')
/** Diretório `src/` (este arquivo está em `src/test/`). */
export const SRC = `${(import.meta as unknown as { dirname: string }).dirname}/..`
const lf = (texto: string) => texto.split('\r\n').join('\n')
export const css = lf(fs.readFileSync(`${SRC}/index.css`, 'utf-8'))

/** Todos os .ts/.tsx de src, exceto testes, o diretório de apoio a testes (test/) e os ativos: caminho relativo → texto. */
export function fontesDoApp(): Record<string, string> {
  const saida: Record<string, string> = {}
  const andar = (dir: string, prefixo: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== 'assets' && e.name !== 'test') andar(`${dir}/${e.name}`, `${prefixo}${e.name}/`)
      } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) {
        saida[`${prefixo}${e.name}`] = lf(fs.readFileSync(`${dir}/${e.name}`, 'utf-8'))
      }
    }
  }
  andar(SRC, '')
  return saida
}

/**
 * Leitura dos tokens de tema direto do index.css (a fonte de verdade) e cálculo de contraste WCAG 2.x.
 * Usado por contraste.test.ts e por tema.arquitetura.test.ts. Só roda em teste.
 */

export type NomeDoTema = 'claro' | 'escuro'

/** Variáveis CSS de um bloco de topo (`:root { ... }` ou `.dark { ... }`), sem comentários. */
export function tokensDoTema(tema: NomeDoTema): Record<string, string> {
  const seletor = tema === 'claro' ? ':root' : '.dark'
  const inicio = css.indexOf(`\n${seletor} {`)
  if (inicio < 0) throw new Error(`bloco ${seletor} não encontrado em index.css`)
  const fim = css.indexOf('\n}', inicio)
  const corpo = css.slice(inicio, fim).replace(/\/\*[\s\S]*?\*\//g, '')
  const saida: Record<string, string> = {}
  for (const m of corpo.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) saida[m[1]!] = m[2]!.trim()
  return saida
}

export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

/** `#rgb`, `#rrggbb`, `rgb(r g b)` e `rgb(r g b / a)`. Qualquer outra coisa é erro de teste. */
export function analisarCor(valor: string): Rgba {
  const v = valor.trim().toLowerCase()
  let m = v.match(/^#([0-9a-f]{3})$/)
  if (m) {
    const [r, g, b] = m[1]!.split('').map((c) => parseInt(c + c, 16))
    return { r: r!, g: g!, b: b!, a: 1 }
  }
  m = v.match(/^#([0-9a-f]{6})$/)
  if (m) {
    const n = parseInt(m[1]!, 16)
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 }
  }
  m = v.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)\s*)?\)$/)
  if (m) return { r: +m[1]!, g: +m[2]!, b: +m[3]!, a: m[4] === undefined ? 1 : +m[4] }
  throw new Error(`cor não reconhecida: ${valor}`)
}

/** Cor `frente` com opacidade `alfa` (ou o alfa da própria cor) sobre o fundo opaco `fundo`. */
export function compor(frente: string, fundo: string, alfa?: number): Rgba {
  const f = analisarCor(frente)
  const b = analisarCor(fundo)
  const a = alfa ?? f.a
  return { r: f.r * a + b.r * (1 - a), g: f.g * a + b.g * (1 - a), b: f.b * a + b.b * (1 - a), a: 1 }
}

const linear = (c: number) => {
  const x = c / 255
  return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}
const luminancia = (c: Rgba) => 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b)

/** Razão de contraste WCAG entre duas cores OPACAS. */
export function razao(a: Rgba, b: Rgba): number {
  const x = luminancia(a)
  const y = luminancia(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

export interface Par {
  nome: string
  frente: string
  fundo: string
  /** Opacidade da cor de FUNDO sobre `sobre` (fundos tingidos, como `bg-status-atencao/15`). */
  tinta?: { alfa?: number; sobre: string }
  min: number
  /** Opacidade do TEXTO sobre o fundo (`text-white/60`). */
  frenteAlfa?: number
}

const TEXTO = 4.5
const GRAFICO = 3

/*
 * ISENÇÕES (documentadas, NÃO são pisos reduzidos): o que NÃO tem par aqui, e por quê, segundo a WCAG 2.2 AA.
 *  - Texto e controles DESABILITADOS (itens "em breve" do menu, botões e campos desabilitados): a
 *    1.4.3 e a 1.4.11 isentam componentes inativos.
 *  - Logotipos e a marca d'água do símbolo: isentos (1.4.3).
 *  - Preenchimento dos selos de estado contra o cartão: o selo se identifica pelo texto e pelo ícone
 *    dentro dele (contrastes internos medidos abaixo), então o preenchimento não é "informação visual
 *    necessária". Mesmo assim ganhou contorno de 3:1 (pares "selo ...: contorno").
 *  - Pontinhos de estado ao lado do rótulo de texto (resumo da frota), caixas de ícone do painel de
 *    situação (o título ao lado diz o estado) e o anel de origem do marcador (o rótulo textual do
 *    marcador diz "Real"/"Simulado"): redundância visual de uma informação já dada em texto.
 *  - Botões outline e ghost: o rótulo identifica o botão; a borda hairline `--border` é decorativa.
 *  - Linhas de grade e hachuras de fundo (gráfico, zona morta): decorativas.
 * Esta suíte mede só CONTRASTE. Não é uma auditoria WCAG completa (foco, teclado, leitor de tela e
 * alvos de toque são verificados à parte).
 */
export const PARES: Par[] = [
  // Texto geral
  { nome: 'texto principal / fundo', frente: '--foreground', fundo: '--background', min: TEXTO },
  { nome: 'texto principal / cartão', frente: '--foreground', fundo: '--card', min: TEXTO },
  { nome: 'texto secundário / fundo', frente: '--muted-foreground', fundo: '--background', min: TEXTO },
  { nome: 'texto secundário / cartão', frente: '--muted-foreground', fundo: '--card', min: TEXTO },
  { nome: 'texto secundário / superfície elevada', frente: '--muted-foreground', fundo: '--popover', min: TEXTO },
  { nome: 'texto de marca (forte) / cartão', frente: '--forte', fundo: '--card', min: TEXTO },
  { nome: 'texto de marca (média) / cartão', frente: '--marca-media', fundo: '--card', min: TEXTO },
  { nome: 'texto de marca (suave) / cartão', frente: '--marca-suave', fundo: '--card', min: TEXTO },
  { nome: 'texto de marca (forte) / tinta', frente: '--forte', fundo: '--tinta', min: TEXTO },
  { nome: 'texto de marca (suave) / tinta', frente: '--marca-suave', fundo: '--tinta', min: TEXTO },
  { nome: 'texto do campo / campo', frente: '--foreground', fundo: '--campo', min: TEXTO },
  { nome: 'placeholder (secundário) / campo', frente: '--muted-foreground', fundo: '--campo', min: TEXTO },
  { nome: 'erro (destrutivo) / cartão', frente: '--destructive', fundo: '--card', min: TEXTO },
  { nome: 'erro (destrutivo) / fundo', frente: '--destructive', fundo: '--background', min: TEXTO },
  { nome: 'botão primário: texto / fundo', frente: '--primary-foreground', fundo: '--primary', min: TEXTO },

  // Estado: selos (preenchimento + texto escuro)
  { nome: 'selo NORMAL: texto / preenchimento', frente: '--status-normal-texto', fundo: '--status-normal', min: TEXTO },
  { nome: 'selo ATENÇÃO: texto / preenchimento', frente: '--status-atencao-texto', fundo: '--status-atencao', min: TEXTO },
  { nome: 'selo CRÍTICO: texto / preenchimento', frente: '--status-critico-texto', fundo: '--status-critico', min: TEXTO },
  // Estado: avisos em fundo tingido
  { nome: 'aviso de ATENÇÃO: texto / fundo tingido (15 %)', frente: '--atencao-fg', fundo: '--status-atencao', tinta: { alfa: 0.15, sobre: '--card' }, min: TEXTO },
  { nome: 'aviso CRÍTICO: texto / fundo tingido (15 %)', frente: '--critico-fg', fundo: '--status-critico', tinta: { alfa: 0.15, sobre: '--card' }, min: TEXTO },
  { nome: 'linha em alerta crítico: texto / fundo tingido (7 %)', frente: '--critico-fg', fundo: '--status-critico', tinta: { alfa: 0.07, sobre: '--card' }, min: TEXTO },
  // Estado e conectividade: formas gráficas
  // Limite do selo contra o que está em volta (o contorno interno de 1 px, `ring-selo-borda-*`).
  { nome: 'selo NORMAL: contorno / cartão', frente: '--selo-borda-normal', fundo: '--card', min: GRAFICO },
  { nome: 'selo ATENÇÃO: contorno / cartão', frente: '--selo-borda-atencao', fundo: '--card', min: GRAFICO },
  { nome: 'selo CRÍTICO: contorno / cartão', frente: '--selo-borda-critico', fundo: '--card', min: GRAFICO },
  { nome: 'selo NORMAL: contorno / fundo da página', frente: '--selo-borda-normal', fundo: '--background', min: GRAFICO },
  { nome: 'selo ATENÇÃO: contorno / fundo da página', frente: '--selo-borda-atencao', fundo: '--background', min: GRAFICO },
  { nome: 'selo CRÍTICO: contorno / fundo da página', frente: '--selo-borda-critico', fundo: '--background', min: GRAFICO },
  { nome: 'selo CRÍTICO: contorno / linha de alerta (7 %)', frente: '--selo-borda-critico', fundo: '--status-critico', tinta: { alfa: 0.07, sobre: '--card' }, min: GRAFICO },
  { nome: 'barra NORMAL / trilho', frente: '--barra-normal', fundo: '--trilho', min: GRAFICO },
  { nome: 'barra ATENÇÃO / trilho', frente: '--barra-atencao', fundo: '--trilho', min: GRAFICO },
  { nome: 'barra CRÍTICO / trilho', frente: '--barra-critico', fundo: '--trilho', min: GRAFICO },
  { nome: 'barra NORMAL / cartão', frente: '--barra-normal', fundo: '--card', min: GRAFICO },
  { nome: 'barra ATENÇÃO / cartão', frente: '--barra-atencao', fundo: '--card', min: GRAFICO },
  { nome: 'barra CRÍTICO / cartão', frente: '--barra-critico', fundo: '--card', min: GRAFICO },
  { nome: 'ícone de atenção (texto da barra) / cartão', frente: '--barra-atencao', fundo: '--card', min: GRAFICO },
  { nome: 'conectividade ONLINE / cartão', frente: '--online', fundo: '--card', min: GRAFICO },

  // Marca / ação
  { nome: 'CTA: texto branco / roxo', frente: '--cta-texto', fundo: '--cta-fundo', min: TEXTO },
  { nome: 'seleção: texto branco / sólido', frente: '--branco', fundo: '--solido', min: TEXTO },
  { nome: 'roxo como texto/ícone / cartão', frente: '--roxo-texto', fundo: '--card', min: TEXTO },
  { nome: 'roxo como borda de seleção / cartão', frente: '--roxo-borda', fundo: '--card', min: GRAFICO },
  { nome: 'anel de foco / cartão', frente: '--ring', fundo: '--card', min: GRAFICO },
  { nome: 'borda de campo / cartão', frente: '--input', fundo: '--card', min: GRAFICO },
  { nome: 'borda de campo / fundo da página', frente: '--input', fundo: '--background', min: GRAFICO },
  { nome: 'borda de campo / superfície elevada (diálogo)', frente: '--input', fundo: '--popover', min: GRAFICO },
  { nome: 'anel de foco / fundo da página', frente: '--ring', fundo: '--background', min: GRAFICO },
  { nome: 'anel de foco / superfície elevada', frente: '--ring', fundo: '--popover', min: GRAFICO },
  { nome: 'anel de foco / tinta (chips, linhas)', frente: '--ring', fundo: '--tinta', min: GRAFICO },
  { nome: 'foco sobre o cromo (roxo-claro) / cromo', frente: '--roxo-claro', fundo: '--cromo', min: GRAFICO },
  { nome: 'erro de campo: texto / fundo tingido (6 %)', frente: '--destructive', fundo: '--destructive', tinta: { alfa: 0.06, sobre: '--card' }, min: TEXTO },
  { nome: 'texto secundário / tinta', frente: '--muted-foreground', fundo: '--tinta', min: TEXTO },
  { nome: 'texto secundário / muted (hover, painéis)', frente: '--muted-foreground', fundo: '--muted', min: TEXTO },
  { nome: 'texto secundário / tinta fraca (cabeçalho de tabela)', frente: '--muted-foreground', fundo: '--tinta-fraca', min: TEXTO },
  { nome: 'texto a 75 % / caixa NORMAL (12 %)', frente: '--foreground', frenteAlfa: 0.75, fundo: '--status-normal', tinta: { alfa: 0.12, sobre: '--card' }, min: TEXTO },
  { nome: 'texto a 75 % / caixa ATENÇÃO (14 %)', frente: '--foreground', frenteAlfa: 0.75, fundo: '--status-atencao', tinta: { alfa: 0.14, sobre: '--card' }, min: TEXTO },
  { nome: 'texto a 75 % / caixa CRÍTICO (12 %)', frente: '--foreground', frenteAlfa: 0.75, fundo: '--status-critico', tinta: { alfa: 0.12, sobre: '--card' }, min: TEXTO },
  { nome: 'texto a 80 % / cartão ("Offline")', frente: '--foreground', frenteAlfa: 0.8, fundo: '--card', min: TEXTO },
  { nome: 'selo SIMULADO: texto / fundo hachurado', frente: '--marca-suave', fundo: '--hachura', tinta: { sobre: '--card' }, min: TEXTO },

  // Cromo (sidebar, cabeçalho): sempre verde escuro, com texto claro
  { nome: 'menu: texto / cromo', frente: '--sidebar-foreground', fundo: '--cromo', min: TEXTO },
  { nome: 'menu: roxo-claro (ativo, ícones) / cromo', frente: '--roxo-claro', fundo: '--cromo', min: TEXTO },
  { nome: 'cromo: texto branco a 60 % / cromo (nome e papel no cabeçalho)', frente: '--branco', fundo: '--cromo', frenteAlfa: 0.6, min: TEXTO },
  { nome: 'cromo: texto branco a 72 % / cromo (menu, apresentação)', frente: '--branco', fundo: '--cromo', frenteAlfa: 0.72, min: TEXTO },
  { nome: 'cromo: texto branco a 55 % / cromo (rodapé e títulos de seção do menu)', frente: '--branco', fundo: '--cromo', frenteAlfa: 0.55, min: TEXTO },
  { nome: 'cromo: ícone branco a 50 % / cromo (seta do menu do usuário)', frente: '--branco', fundo: '--cromo', frenteAlfa: 0.5, min: GRAFICO },

  // Gráfico (Recharts)
  { nome: 'gráfico: linha real / cartão', frente: '--grafico-real', fundo: '--card', min: GRAFICO },
  { nome: 'gráfico: linha simulada / cartão', frente: '--grafico-simulado', fundo: '--card', min: GRAFICO },
  { nome: 'gráfico: limite de atenção / cartão', frente: '--grafico-atencao', fundo: '--card', min: GRAFICO },
  { nome: 'gráfico: rótulo "Atenção" (texto âmbar) / cartão', frente: '--grafico-atencao-texto', fundo: '--card', min: TEXTO },
  { nome: 'gráfico: rótulo "Atenção" (texto âmbar) / faixa de histerese (10 %)', frente: '--grafico-atencao-texto', fundo: '--grafico-atencao', tinta: { alfa: 0.1, sobre: '--card' }, min: TEXTO },
  { nome: 'gráfico: rótulo "Crítico" / faixa de histerese (9 %)', frente: '--grafico-critico', fundo: '--grafico-critico', tinta: { alfa: 0.09, sobre: '--card' }, min: TEXTO },
  { nome: 'gráfico: limite crítico / cartão', frente: '--grafico-critico', fundo: '--card', min: GRAFICO },
  { nome: 'gráfico: números dos eixos / cartão', frente: '--grafico-texto', fundo: '--card', min: TEXTO },

  // Esquema 2D (SVG)
  { nome: 'esquema: valores / interior', frente: '--forte', fundo: '--esquema-vazio', min: TEXTO },
  { nome: 'esquema: rótulos / interior', frente: '--marca-suave', fundo: '--esquema-vazio', min: TEXTO },
  { nome: 'esquema: rótulos / cartão', frente: '--marca-suave', fundo: '--card', min: TEXTO },
  { nome: 'esquema: contorno / cartão', frente: '--esquema-contorno', fundo: '--card', min: GRAFICO },
  { nome: 'esquema: feixe / interior', frente: '--esquema-feixe', fundo: '--esquema-vazio', min: GRAFICO },
  { nome: 'esquema: "distância medida" (rótulo) / caixa', frente: '--marca-suave', fundo: '--esquema-caixa', min: TEXTO },
  { nome: 'esquema: valor da distância / caixa', frente: '--forte', fundo: '--esquema-caixa', min: TEXTO },
  { nome: 'esquema: "fora da faixa útil" (texto) / caixa', frente: '--esquema-fora-texto', fundo: '--esquema-caixa-fora', min: TEXTO },
  { nome: 'esquema: borda e seta de "fora da faixa" / cartão', frente: '--barra-atencao', fundo: '--card', min: GRAFICO },
  { nome: 'esquema: texto da zona morta / halo', frente: '--marca-suave', fundo: '--esquema-halo', min: TEXTO },
]

// Valores que não são variáveis de index.css.
const FIXOS: Record<string, string> = { '--branco': '#ffffff', '--roxo-claro': '#d9b8fa' }

function cor(tokens: Record<string, string>, nome: string): string {
  const v = FIXOS[nome] ?? tokens[nome]
  if (v === undefined) throw new Error(`token ${nome} ausente`)
  return v
}

export function medir(tema: NomeDoTema, p: Par): number {
  const t = tokensDoTema(tema)
  // O CTA é o roxo constante da marca com texto branco.
  const extra: Record<string, string> = { '--cta-texto': '#ffffff', '--cta-fundo': '#9b2fe8' }
  const pega = (n: string) => extra[n] ?? cor(t, n)
  // Fundo opaco: a própria cor, ou a cor com opacidade sobre outra superfície (aviso tingido).
  const fundo = p.tinta ? compor(pega(p.fundo), pega(p.tinta.sobre), p.tinta.alfa) : compor(pega(p.fundo), pega(p.fundo))
  // Texto opaco, ou semitransparente sobre o fundo (como o `text-white/60` do cromo).
  const frente = p.frenteAlfa === undefined ? compor(pega(p.frente), pega(p.frente)) : compor(pega(p.frente), `rgb(${Math.round(fundo.r)} ${Math.round(fundo.g)} ${Math.round(fundo.b)})`, p.frenteAlfa)
  return razao(frente, fundo)
}

