/**
 * Tema da interface (Etapa 26): claro ou escuro, escolhido SÓ pelo usuário.
 *
 * Regras (decisão da equipe):
 *  - Sem preferência salva, ou com preferência inválida: claro.
 *  - O RenVia NÃO acompanha o tema do sistema operacional, e não existe a opção "Sistema".
 *  - A preferência é local ao navegador (`localStorage`): sobrevive a recarregar, a fechar o navegador,
 *    ao logout e ao login de outro usuário. Não vai ao Laravel nem ao banco.
 *  - Armazenamento indisponível: o tema vale em memória, na sessão da aba, sem travar nada.
 *
 * FONTE DE VERDADE: a classe `dark` no <html>. O CSS (index.css) troca as variáveis de cor por ela, e o
 * `color-scheme` dos controles nativos também. O resto deste arquivo só lê e grava essa classe.
 *
 * O script de `index.html` aplica a classe ANTES de o React montar (para não piscar em claro). Ele é a
 * mesma regra escrita à mão, porque não pode importar módulos; `tema.inicial.test.ts` roda aquele script
 * de verdade e confere que ele concorda com `lerTemaSalvo`.
 */

import { useSyncExternalStore } from 'react'

export type Tema = 'claro' | 'escuro'

/** Chave do `localStorage`. Também escrita em `index.html`; o teste confere. */
export const CHAVE_TEMA = 'renvia:tema'
export const TEMA_PADRAO: Tema = 'claro'
export const TEMAS: readonly Tema[] = ['claro', 'escuro']

/** Cor da barra do navegador (`<meta name="theme-color">`): a do cromo de cada tema (index.css). */
export const COR_BARRA: Record<Tema, string> = { claro: '#0b3d2c', escuro: '#091f17' }

/** Qualquer valor que não seja exatamente um tema conhecido vira o padrão (claro). */
export function interpretarTema(valor: unknown): Tema {
  return valor === 'escuro' ? 'escuro' : TEMA_PADRAO
}

/** Lê a preferência salva. Falha de acesso (modo privado, bloqueio de dados do site) = padrão. */
export function lerTemaSalvo(): Tema {
  try {
    return interpretarTema(window.localStorage.getItem(CHAVE_TEMA))
  } catch {
    return TEMA_PADRAO
  }
}

function salvarTema(tema: Tema): void {
  try {
    window.localStorage.setItem(CHAVE_TEMA, tema)
  } catch {
    // Sem armazenamento: o tema continua valendo nesta aba (a classe do <html> é a fonte de verdade).
  }
}

/** Aplica o tema ao documento: classe, `color-scheme` (via CSS) e a cor da barra do navegador. */
function aplicarNoDocumento(tema: Tema): void {
  const raiz = document.documentElement
  raiz.classList.toggle('dark', tema === 'escuro')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_BARRA[tema])
}

/** O tema em vigor agora, lido do documento. */
export function temaAtual(): Tema {
  return document.documentElement.classList.contains('dark') ? 'escuro' : 'claro'
}

const ouvintes = new Set<() => void>()
let escutandoOutrasAbas = false

function avisar(): void {
  ouvintes.forEach((f) => f())
}

/** Escolhe o tema: aplica, grava e avisa quem está acompanhando. */
export function definirTema(tema: Tema): void {
  aplicarNoDocumento(tema)
  salvarTema(tema)
  avisar()
}

/** Garante que o documento reflete a preferência salva (idempotente). Chamado ao montar o app. */
export function sincronizarTema(): void {
  const tema = lerTemaSalvo()
  if (tema !== temaAtual()) {
    aplicarNoDocumento(tema)
    avisar()
  }
}

function aoMudarOutraAba(e: StorageEvent): void {
  // `key === null`: o armazenamento foi limpo em outra aba.
  if (e.key !== null && e.key !== CHAVE_TEMA) return
  const tema = interpretarTema(e.key === null ? null : e.newValue)
  if (tema !== temaAtual()) {
    aplicarNoDocumento(tema)
    avisar()
  }
}

export function assinarTema(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  if (!escutandoOutrasAbas) {
    escutandoOutrasAbas = true
    window.addEventListener('storage', aoMudarOutraAba)
  }
  return () => {
    ouvintes.delete(ouvinte)
  }
}

/** Hook: o tema atual e como mudá-lo. Sem Provider: o estado é o próprio documento. */
export function useTema(): { tema: Tema; definir: (tema: Tema) => void } {
  const tema = useSyncExternalStore(assinarTema, temaAtual, () => TEMA_PADRAO)
  return { tema, definir: definirTema }
}
