import { useSyncExternalStore } from 'react'

/**
 * Datas: a API devolve instantes ISO em UTC com `Z` (contrato-consultas §1). A conversão para o
 * fuso de quem olha acontece só aqui, na apresentação (CLAUDE.md §11.3).
 */

const formatoDataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const formatoDiaHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

/** "02/11/2026, 16:07" no fuso do navegador. */
export function formatarDataHora(iso: string): string {
  return formatoDataHora.format(new Date(iso))
}

/** "02/11, 16:07": versão curta, para textos corridos. */
export function formatarDiaHora(iso: string): string {
  return formatoDiaHora.format(new Date(iso))
}

/** "agora", "há 12 s", "há 5 min", "há 3 h", "há 6 dias". */
export function formatarRelativo(iso: string | number, agora: number): string {
  const instante = typeof iso === 'number' ? iso : new Date(iso).getTime()
  const segundos = Math.round((agora - instante) / 1000)

  if (segundos < 0) return 'agora' // relógio do dispositivo adiantado (até 5 min é aceito)
  if (segundos < 5) return 'agora'
  if (segundos < 60) return `há ${segundos} s`
  const minutos = Math.floor(segundos / 60)
  if (minutos < 60) return `há ${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `há ${horas} h`
  const dias = Math.floor(horas / 24)
  return dias === 1 ? 'há 1 dia' : `há ${dias} dias`
}

// ── Relógio compartilhado ───────────────────────────────────────────────────
// Um único setInterval por cadência, compartilhado por todos os componentes que mostram tempo
// relativo. Só esses componentes (folhas) re-renderizam quando o relógio anda.

interface Relogio {
  inscrever: (ouvinte: () => void) => () => void
  ler: () => number
}

const relogios = new Map<number, Relogio>()

function criarRelogio(intervaloMs: number): Relogio {
  let agora = Date.now()
  let timer: number | null = null
  const ouvintes = new Set<() => void>()
  return {
    inscrever(ouvinte) {
      ouvintes.add(ouvinte)
      if (timer === null) {
        agora = Date.now()
        timer = window.setInterval(() => {
          agora = Date.now()
          ouvintes.forEach((o) => o())
        }, intervaloMs)
      }
      return () => {
        ouvintes.delete(ouvinte)
        if (ouvintes.size === 0 && timer !== null) {
          window.clearInterval(timer)
          timer = null
        }
      }
    },
    ler: () => agora,
  }
}

function relogio(intervaloMs: number): Relogio {
  let r = relogios.get(intervaloMs)
  if (!r) {
    r = criarRelogio(intervaloMs)
    relogios.set(intervaloMs, r)
  }
  return r
}

export function useAgora(intervaloMs = 1000): number {
  const r = relogio(intervaloMs)
  return useSyncExternalStore(r.inscrever, r.ler)
}

/** "45 s", "12 min", "1 h 15 min", "2 d 3 h": duração de um episódio (`duracao_s`). */
export function formatarDuracao(segundos: number): string {
  const s = Math.max(0, Math.round(segundos))
  if (s < 60) return `${s} s`
  const minutos = Math.floor(s / 60)
  if (minutos < 60) return `${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) {
    const resto = minutos % 60
    return resto ? `${horas} h ${resto} min` : `${horas} h`
  }
  const dias = Math.floor(horas / 24)
  const restoHoras = horas % 24
  return restoHoras ? `${dias} d ${restoHoras} h` : `${dias} d`
}

const formatoDiaMes = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const formatoHora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const formatoHoraSeg = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** Rótulo curto dos eixos de tempo: "14:00" para 24 h, "02/11" para períodos longos. */
export function formatarMarcaEixo(t: number, comHora: boolean): string {
  return (comHora ? formatoHora : formatoDiaMes).format(new Date(t))
}

/** "02/11 16:07:12": tooltips do gráfico. */
export function formatarDiaHoraSegundos(t: number): string {
  const d = new Date(t)
  return `${formatoDiaMes.format(d)} ${formatoHoraSeg.format(d)}`
}

/** Instante atual em ms. Função própria para handlers de evento (e para os testes poderem fixá-la). */
export const instanteAtual = (): number => Date.now()
