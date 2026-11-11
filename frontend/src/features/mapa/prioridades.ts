import type { Alerta, LixeiraResumo, Origem, SeveridadeAlerta } from '@/api/tipos'
import { type ConectividadeOuSem, conectividadeDe } from '@/features/lixeiras/apresentacao'

/**
 * Fila de PRIORIDADES DE COLETA (Etapa 25). Funções puras sobre dados que a API já entrega:
 * a listagem de lixeiras e os alertas ABERTOS.
 *
 * O que ela É: uma ordem de leitura dos pontos que têm alerta aberto. O que NÃO é: rota, trajeto,
 * sequência de paradas, ETA ou distância (nada disso existe no RenVia). Não inventa urgência: sem
 * alerta aberto, a fila é vazia.
 *
 * REGRAS (determinísticas, nesta ordem):
 *  1. UMA entrada por lixeira. Atenção e crítico são episódios independentes (CLAUDE.md §12.1): a
 *     lixeira com os dois abertos aparece UMA vez, com prioridade CRÍTICO, e os dois alertas ficam
 *     como contexto da entrada.
 *  2. Severidade: crítico antes de atenção.
 *  3. Antiguidade: dentro da mesma severidade, quem está aberto há mais tempo primeiro. O instante é o
 *     `aberto_em` do alerta de MAIOR severidade da lixeira (desde quando ela está naquele nível). É o
 *     `medido_em` da leitura que confirmou a abertura (a 3ª, debounce de 3), não o `recebido_em`.
 *  4. Ocupação da última medição: maior primeiro; sem leitura por último.
 *  5. Código da lixeira (ordem natural: REN-2 antes de REN-10) e, por último, o id.
 * Alertas já RESOLVIDOS nunca entram: o histórico não vira demanda.
 */

const PESO: Record<SeveridadeAlerta, number> = { critico: 2, atencao: 1 }

export interface ItemFila {
  lixeira: { id: number; codigo: string; descricao: string }
  /** A maior severidade entre os alertas abertos da lixeira. */
  prioridade: SeveridadeAlerta
  /** Todos os alertas abertos da lixeira: o de maior severidade primeiro, depois o mais antigo. */
  alertas: Alerta[]
  /** `aberto_em` do alerta de maior severidade (o mais antigo, se houver mais de um). */
  abertoDesde: string
  origem: Origem
  /** Ocupação da ÚLTIMA MEDIÇÃO conhecida (pode ser antiga). `null` = sem leitura: nunca 0 %. */
  ocupacao: number | null
  /** `medido_em` da última medição (relógio do dispositivo), NÃO o instante de recebimento. */
  medidoEm: string | null
  /** `null` só se a lixeira ainda não está na listagem (corrida entre as duas consultas). */
  conectividade: ConectividadeOuSem | null
  /**
   * Sem telemetria recente: dispositivo offline, que nunca comunicou, ou ausente. O alerta continua na
   * fila (a prioridade não se perde), mas a ocupação mostrada é a de antes do silêncio: precisa de
   * verificação no local, não de confiança no número.
   */
  precisaVerificar: boolean
  resumo: LixeiraResumo | null
}

const porCodigo = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true })

function abertos(alertas: readonly Alerta[]): Alerta[] {
  // "Aberto" = não resolvido. Só os dois tipos de nível geram demanda de coleta.
  return alertas.filter((a) => a.estado === 'aberto' && a.resolvido_em === null && (a.severidade === 'critico' || a.severidade === 'atencao'))
}

/** Ordena os alertas de UMA lixeira: severidade desc, depois o mais antigo, depois o id. */
function ordenarAlertas(alertas: Alerta[]): Alerta[] {
  return [...alertas].sort((a, b) => PESO[b.severidade] - PESO[a.severidade] || Date.parse(a.aberto_em) - Date.parse(b.aberto_em) || a.id - b.id)
}

export function montarFila(lixeiras: readonly LixeiraResumo[], alertasAbertos: readonly Alerta[]): ItemFila[] {
  const porLixeira = new Map<number, Alerta[]>()
  for (const alerta of abertos(alertasAbertos)) {
    const lista = porLixeira.get(alerta.lixeira.id)
    if (lista) lista.push(alerta)
    else porLixeira.set(alerta.lixeira.id, [alerta])
  }

  const resumos = new Map(lixeiras.map((l) => [l.id, l]))
  const itens: ItemFila[] = []

  for (const [id, lista] of porLixeira) {
    const alertas = ordenarAlertas(lista)
    const principal = alertas[0]!
    const resumo = resumos.get(id) ?? null
    const conectividade = resumo ? conectividadeDe(resumo) : null

    itens.push({
      lixeira: { id, codigo: resumo?.codigo ?? principal.lixeira.codigo, descricao: resumo?.descricao ?? principal.lixeira.descricao },
      prioridade: principal.severidade,
      alertas,
      abertoDesde: principal.aberto_em,
      origem: resumo?.origem ?? principal.lixeira.origem,
      ocupacao: resumo?.ultima_leitura?.ocupacao_pct ?? null,
      medidoEm: resumo?.ultima_leitura?.medido_em ?? null,
      conectividade,
      precisaVerificar: conectividade !== null && conectividade !== 'online',
      resumo,
    })
  }

  return itens.sort(
    (a, b) =>
      PESO[b.prioridade] - PESO[a.prioridade] ||
      Date.parse(a.abertoDesde) - Date.parse(b.abertoDesde) ||
      (b.ocupacao ?? -1) - (a.ocupacao ?? -1) ||
      porCodigo(a.lixeira.codigo, b.lixeira.codigo) ||
      a.lixeira.id - b.lixeira.id,
  )
}
