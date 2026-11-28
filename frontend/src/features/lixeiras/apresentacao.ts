import { normalizar } from '@/lib/texto'
import type { Conectividade, EstadoLixeira, LixeiraResumo, Origem } from '@/api/tipos'
import { valorOperacional, visaoOcupacao } from './ocupacao'

/**
 * Regras de apresentação da listagem. Nada aqui inventa dado: tudo é derivado dos campos que a
 * API devolve. Estado e conectividade são DUAS dimensões independentes (contrato-consultas §1.4):
 * uma lixeira pode estar crítica e offline ao mesmo tempo, e esse é o caso mais grave.
 */

export const ROTULO_ESTADO: Record<EstadoLixeira, string> = {
  normal: 'Normal',
  atencao: 'Atenção',
  critico: 'Crítico',
}

export const ROTULO_ORIGEM: Record<Origem, string> = {
  real: 'Real',
  simulado: 'Simulado',
  sem_dispositivo: 'Sem dispositivo',
}

export type ConectividadeOuSem = Conectividade | 'sem_dispositivo'

export const ROTULO_CONECTIVIDADE: Record<ConectividadeOuSem, string> = {
  online: 'Online',
  offline: 'Offline',
  nunca_comunicou: 'Nunca comunicou',
  sem_dispositivo: 'Sem dispositivo',
}

export function conectividadeDe(l: LixeiraResumo): ConectividadeOuSem {
  return l.dispositivo?.conectividade ?? 'sem_dispositivo'
}

/** Em alerta (crítico ou atenção) E sem comunicação: ninguém sabe se piorou. */
export function emAlertaSemComunicacao(l: LixeiraResumo): boolean {
  return l.estado !== 'normal' && conectividadeDe(l) !== 'online'
}

// ── Ordenação ───────────────────────────────────────────────────────────────

export type Ordem = 'prioridade' | 'codigo' | 'ocupacao' | 'leitura'

export const ROTULO_ORDEM: Record<Ordem, string> = {
  prioridade: 'Prioridade',
  codigo: 'Código',
  ocupacao: 'Maior ocupação',
  leitura: 'Leitura mais recente',
}

const PESO_ESTADO: Record<EstadoLixeira, number> = { critico: 2, atencao: 1, normal: 0 }

const porCodigo = (a: LixeiraResumo, b: LixeiraResumo) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })
// Etapa 35: ordena pela ocupação OPERACIONAL, a mesma que o cartão mostra (sem valor = último, nunca 0 %).
const ocupacao = (l: LixeiraResumo) => valorOperacional(visaoOcupacao(l)) ?? -1
const medidoEm = (l: LixeiraResumo) => (l.ultima_leitura ? Date.parse(l.ultima_leitura.medido_em) : -Infinity)

// Sem comunicação = qualquer conectividade diferente de "online" (offline, nunca comunicou, sem dispositivo).
const semComunicacao = (l: LixeiraResumo) => conectividadeDe(l) !== 'online'

/**
 * Prioridade (decisão da equipe, 28/11/2026): crítico → atenção → normal. Dentro do mesmo estado,
 * a maior ocupação operacional primeiro (sem valor numérico por último, nunca como 0 %). Só se a
 * ocupação empatar a lixeira SEM COMUNICAÇÃO vem antes da online; depois, código em ordem natural
 * e, por fim, o id. A conectividade NÃO supera a ocupação: continua visível em cada cartão (selo
 * Offline, "Leitura há N dias"), mas não muda a posição de uma lixeira com ocupação maior.
 * É uma ordem de leitura da tela, não uma rota de coleta.
 */
function porPrioridade(a: LixeiraResumo, b: LixeiraResumo): number {
  return (
    PESO_ESTADO[b.estado] - PESO_ESTADO[a.estado] ||
    ocupacao(b) - ocupacao(a) ||
    Number(semComunicacao(b)) - Number(semComunicacao(a)) ||
    porCodigo(a, b) ||
    a.id - b.id
  )
}

export function ordenar(lixeiras: LixeiraResumo[], ordem: Ordem): LixeiraResumo[] {
  const copia = [...lixeiras]
  switch (ordem) {
    case 'codigo':
      return copia.sort(porCodigo)
    case 'ocupacao':
      return copia.sort((a, b) => ocupacao(b) - ocupacao(a) || porCodigo(a, b))
    case 'leitura':
      return copia.sort((a, b) => medidoEm(b) - medidoEm(a) || porCodigo(a, b))
    default:
      return copia.sort(porPrioridade)
  }
}

// ── Filtros e busca ─────────────────────────────────────────────────────────

export interface Filtros {
  estado: EstadoLixeira | null
  conectividade: Conectividade | null
  origem: Origem | null
  busca: string
}

export function filtrar(lixeiras: LixeiraResumo[], f: Filtros): LixeiraResumo[] {
  const termo = normalizar(f.busca)
  return lixeiras.filter((l) => {
    if (f.estado && l.estado !== f.estado) return false
    if (f.origem && l.origem !== f.origem) return false
    if (f.conectividade && conectividadeDe(l) !== f.conectividade) return false
    if (!termo) return true
    const alvo = normalizar(
      [l.codigo, l.descricao, l.dispositivo?.codigo, l.ultima_leitura?.dispositivo.codigo, l.organizacao.nome]
        .filter(Boolean)
        .join(' '),
    )
    return alvo.includes(termo)
  })
}

// ── Resumo da frota ─────────────────────────────────────────────────────────

export interface Resumo {
  total: number
  estado: Record<EstadoLixeira, number>
  conectividade: Record<Conectividade, number>
  origem: Record<Origem, number>
  comDispositivo: number
  /** Comunicação mais recente entre todos os dispositivos instalados (ISO), ou null. */
  ultimoContato: string | null
}

export function resumir(lixeiras: LixeiraResumo[]): Resumo {
  const r: Resumo = {
    total: lixeiras.length,
    estado: { normal: 0, atencao: 0, critico: 0 },
    conectividade: { online: 0, offline: 0, nunca_comunicou: 0 },
    origem: { real: 0, simulado: 0, sem_dispositivo: 0 },
    comDispositivo: 0,
    ultimoContato: null,
  }
  for (const l of lixeiras) {
    r.estado[l.estado] += 1
    r.origem[l.origem] += 1
    if (l.dispositivo) {
      r.comDispositivo += 1
      r.conectividade[l.dispositivo.conectividade] += 1
      const contato = l.dispositivo.ultimo_contato_em
      if (contato && (!r.ultimoContato || Date.parse(contato) > Date.parse(r.ultimoContato))) r.ultimoContato = contato
    }
  }
  return r
}
