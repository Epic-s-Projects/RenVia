import type { EstadoLixeira, LixeiraResumo, Origem } from '@/api/tipos'
import { type ConectividadeOuSem, type Filtros, conectividadeDe, filtrar } from '@/features/lixeiras/apresentacao'
import { valorOperacional, visaoOcupacao } from '@/features/lixeiras/ocupacao'
import { type Coordenadas, temLocalizacao } from './localizacao'

/**
 * Combina a listagem de lixeiras (estado, ocupação, conectividade, origem) com as COORDENADAS (que vêm
 * da própria listagem, ver consulta.ts). Funções puras.
 *
 * Uma lixeira tem TRÊS situações de localização, não duas:
 *  - `localizada`: coordenadas plotáveis (diferentes da sentinela 0,0);
 *  - `sem_localizacao`: a resposta trouxe o par e ele é (0, 0);
 *  - `desconhecida`: a resposta não trouxe coordenadas numéricas válidas. NÃO é "sem localização": mostrar a
 *    lixeira como "sem localização" antes de saber seria afirmar o que não se verificou.
 */
export type SituacaoLocal = 'localizada' | 'sem_localizacao' | 'desconhecida'

/** O que o mapa precisa para desenhar UM marcador. Só existe para lixeira com localização. */
export interface PinoMapa extends Coordenadas {
  id: number
  codigo: string
  estado: EstadoLixeira
  conectividade: ConectividadeOuSem
  origem: Origem
  /** Ocupação OPERACIONAL (Etapa 35), a mesma da listagem. `null` = sem leitura ou aguardando confirmação. */
  ocupacao: number | null
  situacaoOcupacao: 'medida' | 'esvaziada' | 'aguardando' | 'sem_leitura'
}

/** Filtro da tela: todas, só as com localização, ou só as sem. */
export type FiltroLocal = 'todas' | 'com' | 'sem'

export function situacaoLocal(c: Coordenadas | undefined): SituacaoLocal {
  if (c === undefined) return 'desconhecida'
  return temLocalizacao(c) ? 'localizada' : 'sem_localizacao'
}

export function situacoesPorId(lixeiras: readonly LixeiraResumo[], coordenadas: ReadonlyMap<number, Coordenadas>): Map<number, SituacaoLocal> {
  return new Map(lixeiras.map((l) => [l.id, situacaoLocal(coordenadas.get(l.id))]))
}

/** Os filtros da listagem (estado, comunicação, origem, busca) + o de localização. */
export function filtrarMapa(
  lixeiras: readonly LixeiraResumo[],
  filtros: Filtros,
  filtroLocal: FiltroLocal,
  situacoes: ReadonlyMap<number, SituacaoLocal>,
): LixeiraResumo[] {
  const base = filtrar([...lixeiras], filtros)
  if (filtroLocal === 'todas') return base
  const alvo: SituacaoLocal = filtroLocal === 'com' ? 'localizada' : 'sem_localizacao'
  // 'desconhecida' não entra em nenhum dos dois recortes: ainda não se sabe.
  return base.filter((l) => situacoes.get(l.id) === alvo)
}

export interface ResumoDoMapa {
  total: number
  localizadas: number
  semLocalizacao: number
  desconhecidas: number
}

export function resumirLocalizacao(lixeiras: readonly LixeiraResumo[], situacoes: ReadonlyMap<number, SituacaoLocal>): ResumoDoMapa {
  const r: ResumoDoMapa = { total: lixeiras.length, localizadas: 0, semLocalizacao: 0, desconhecidas: 0 }
  for (const l of lixeiras) {
    const s = situacoes.get(l.id) ?? 'desconhecida'
    if (s === 'localizada') r.localizadas += 1
    else if (s === 'sem_localizacao') r.semLocalizacao += 1
    else r.desconhecidas += 1
  }
  return r
}

/** Só as lixeiras localizadas viram pino. O (0, 0) nunca chega aqui. */
export function pinosDe(lixeiras: readonly LixeiraResumo[], coordenadas: ReadonlyMap<number, Coordenadas>): PinoMapa[] {
  const pinos: PinoMapa[] = []
  for (const l of lixeiras) {
    const c = coordenadas.get(l.id)
    if (!temLocalizacao(c)) continue
    const visao = visaoOcupacao(l)
    pinos.push({
      id: l.id,
      codigo: l.codigo,
      latitude: c.latitude,
      longitude: c.longitude,
      estado: l.estado,
      conectividade: conectividadeDe(l),
      origem: l.origem,
      ocupacao: valorOperacional(visao),
      situacaoOcupacao: visao.tipo,
    })
  }
  return pinos
}
