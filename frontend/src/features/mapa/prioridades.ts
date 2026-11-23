import type { Alerta, LixeiraResumo, Origem, SeveridadeAlerta } from '@/api/tipos'
import { type ConectividadeOuSem, conectividadeDe } from '@/features/lixeiras/apresentacao'

/**
 * Fila de PRIORIDADES DE COLETA (Etapa 25; ordenação por ocupação e dois grupos na Etapa 31). Funções puras
 * sobre dados que a API já entrega: a listagem de lixeiras e os alertas ABERTOS.
 *
 * O que ela É: uma ordem de leitura dos pontos que têm alerta aberto. O que NÃO é: rota, trajeto,
 * sequência de paradas, ETA ou distância (nada disso existe no RenVia). Não inventa urgência: sem
 * alerta aberto, a fila é vazia.
 *
 * ELEGIBILIDADE (inalterada): só entra quem tem alerta ABERTO de nível atenção ou crítico. Alertas
 * já RESOLVIDOS nunca entram: o histórico não vira demanda. Uma lixeira cheia sem alerta aberto fica de fora.
 * UMA entrada por lixeira: atenção e crítico são episódios independentes (CLAUDE.md §12.1); a lixeira com
 * os dois abertos aparece UMA vez, com prioridade CRÍTICO, e os dois alertas ficam como contexto.
 *
 * DOIS GRUPOS (Etapa 31), pela MESMA regra de antes (`precisaVerificar`: conectividade diferente de online):
 *  - coleta: dispositivo com COMUNICAÇÃO recente (`ultimo_contato_em`). Isto NÃO garante que a última
 *    medição (`medido_em`) seja recente: a listagem não traz o intervalo de envio nem um critério de frescor
 *    da medição, e nenhum foi inventado (Etapa 31). A idade da medição é mostrada em cada item;
 *  - verificacao: dispositivo offline, que nunca comunicou ou ausente; a ocupação mostrada é a ÚLTIMA
 *    CONHECIDA, de antes do silêncio, e nunca se apresenta como medição atual.
 *
 * ORDEM (determinística; um comparador só, usado pelos dois grupos):
 *  1. grupo: coleta antes de verificação;
 *  2. maior ocupação da última medição primeiro; SEM leitura por último (nunca vira 0 %);
 *  3. alerta aberto mais antigo: o `aberto_em` do alerta de MAIOR severidade da lixeira (desde quando ela
 *     está naquele nível), que é o `medido_em` da leitura que abriu o alerta (a 1ª a atingir o limiar desde a Etapa 34; nos alertas
 *    anteriores, a 3ª, do debounce de 3 que existia até a Etapa 33);
 *  4. código da lixeira (ordem natural: REN-2 antes de REN-10);
 *  5. id (estável; o código só é único dentro da organização, e a fila nunca mistura organizações).
 * A severidade NÃO é critério de ordem desde a Etapa 31 (a ocupação a acompanha de perto); ela continua
 * visível em cada entrada.
 */

/** Em que grupo operacional a entrada está (Etapa 31). */
export type GrupoFila = 'coleta' | 'verificacao'

const GRUPOS: readonly GrupoFila[] = ['coleta', 'verificacao']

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
   * Sem comunicação recente: dispositivo offline, que nunca comunicou, ou ausente. O alerta continua na
   * fila (a prioridade não se perde), mas a ocupação mostrada é a de antes do silêncio: precisa de
   * verificação no local, não de confiança no número.
   */
  precisaVerificar: boolean
  /** `verificacao` se `precisaVerificar`, senão `coleta`. Derivado: nunca é uma segunda regra. */
  grupo: GrupoFila
  resumo: LixeiraResumo | null
}

const porCodigo = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true })

/**
 * A regra única de coleta × verificação: sem comunicação recente (offline, nunca comunicou, sem dispositivo) =
 * verificação. `null` (a lixeira ainda não está na listagem) não é afirmado como verificação. Usada pela fila E
 * pelo painel da ligação, para nunca existirem duas versões da regra.
 */
export function grupoDe(conectividade: ConectividadeOuSem | null): GrupoFila {
  return conectividade !== null && conectividade !== 'online' ? 'verificacao' : 'coleta'
}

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

    const grupo = grupoDe(conectividade)
    itens.push({
      lixeira: { id, codigo: resumo?.codigo ?? principal.lixeira.codigo, descricao: resumo?.descricao ?? principal.lixeira.descricao },
      prioridade: principal.severidade,
      alertas,
      abertoDesde: principal.aberto_em,
      origem: resumo?.origem ?? principal.lixeira.origem,
      ocupacao: resumo?.ultima_leitura?.ocupacao_pct ?? null,
      medidoEm: resumo?.ultima_leitura?.medido_em ?? null,
      conectividade,
      precisaVerificar: grupo === 'verificacao',
      grupo,
      resumo,
    })
  }

  return itens.sort(
    (a, b) =>
      GRUPOS.indexOf(a.grupo) - GRUPOS.indexOf(b.grupo) ||
      (b.ocupacao ?? -1) - (a.ocupacao ?? -1) ||
      Date.parse(a.abertoDesde) - Date.parse(b.abertoDesde) ||
      porCodigo(a.lixeira.codigo, b.lixeira.codigo) ||
      a.lixeira.id - b.lixeira.id,
  )
}

/** Separa a fila já ordenada nos dois grupos, preservando a ordem. */
export function dividirFila(fila: readonly ItemFila[]): Record<GrupoFila, ItemFila[]> {
  return { coleta: fila.filter((i) => i.grupo === 'coleta'), verificacao: fila.filter((i) => i.grupo === 'verificacao') }
}

/**
 * O destino PRIORITÁRIO: o primeiro de "Precisam de coleta" ou, se esse grupo está vazio, o primeiro de
 * "Precisam de verificação". Recebe a fila inteira (sem os filtros da tela): "o mais prioritário" não
 * muda porque alguém filtrou a visualização. `null` = fila vazia.
 */
export function destinoPrioritario(fila: readonly ItemFila[]): ItemFila | null {
  const { coleta, verificacao } = dividirFila(fila)
  return coleta[0] ?? verificacao[0] ?? null
}
