import { describe, expect, it } from 'vitest'
import { type NomeDoTema, PARES, medir, tokensDoTema, compor } from './contraste'

/**
 * Contrastes WCAG dos pares de cor que o RenVia realmente usa, lidos de index.css nos DOIS temas.
 * Referência (WCAG AA): 4,5:1 para texto comum; 3:1 para texto grande e para elementos gráficos
 * essenciais (barras, linhas, ícones de estado, bordas de campo).
 *
 * Etapa 26.1: os pares do claro que estavam abaixo do mínimo foram CORRIGIDOS e os pisos reduzidos
 * (`minClaro`) removidos: todo par exige o mesmo mínimo nos dois temas. O que ficou de fora de propósito
 * está listado, com a justificativa, no bloco "ISENÇÕES" de contraste.ts.
 */

describe.each<NomeDoTema>(['claro', 'escuro'])('contraste WCAG, tema %s', (tema) => {
  it.each(PARES.map((p) => [p.nome, p] as const))('%s', (_nome, p) => {
    const medido = medir(tema, p)
    // Mesmo mínimo nos dois temas: não há piso reduzido para o claro.
    expect(medido, `${p.nome}: ${medido.toFixed(2)}:1 (mínimo ${p.min}:1)`).toBeGreaterThanOrEqual(p.min)
  })
})

describe('os dois temas definem as mesmas variáveis', () => {
  it('toda variável do claro existe no escuro e vice-versa (nenhum token fica sem valor em um tema)', () => {
    const claro = Object.keys(tokensDoTema('claro')).sort()
    const escuro = Object.keys(tokensDoTema('escuro')).sort()
    // `--radius` é geometria, não cor: só existe no claro e vale para os dois.
    const semRadius = (l: string[]) => l.filter((n) => n !== '--radius')
    expect(semRadius(escuro)).toEqual(semRadius(claro))
  })

  it('o escuro não repete o claro: as superfícies principais são escuras e o texto é claro', () => {
    const e = tokensDoTema('escuro')
    const luz = (n: string) => {
      const c = compor(e[n]!, '#000000')
      return (c.r + c.g + c.b) / 3
    }
    for (const n of ['--background', '--card', '--popover', '--sidebar', '--cromo']) expect(luz(n), n).toBeLessThan(70)
    for (const n of ['--foreground', '--forte', '--primary']) expect(luz(n), n).toBeGreaterThan(120)
  })
})

describe('todos os pares são calculáveis', () => {
  it('nenhuma razão sai NaN (token ausente ou formato de cor desconhecido apareceria aqui)', () => {
    for (const tema of ['claro', 'escuro'] as const) for (const p of PARES) expect(Number.isFinite(medir(tema, p)), `${tema}: ${p.nome}`).toBe(true)
  })
})
