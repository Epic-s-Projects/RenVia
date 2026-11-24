import type { Alerta, LixeiraResumo, Origem, SeveridadeAlerta } from '@/api/tipos'
import { type ConectividadeOuSem, conectividadeDe } from '@/features/lixeiras/apresentacao'
import { type VisaoOcupacao, valorOperacional, visaoOcupacao } from '@/features/lixeiras/ocupacao'

/**
 * Fila de PRIORIDADES DE COLETA (Etapa 25; ordenação por ocupação na Etapa 31; UMA lista só na Etapa 36).
 * Funções puras sobre dados que a API já entrega: a listagem de lixeiras e os alertas ABERTOS.
 *
 * O que ela É: uma ordem de leitura dos pontos que têm alerta aberto. O que NÃO é: rota, trajeto,
 * sequência de paradas, ETA ou distância (nada disso existe no RenVia). Não inventa urgência: sem
 * alerta aberto, a fila é vazia.
 *
 * ELEGIBILIDADE (inalterada): só entra quem tem alerta ABERTO de nível atenção ou crítico, como o Laravel
 * informou (a tela nunca reavalia alerta pela ocupação: a histerese mantém um alerta aberto abaixo do limiar
 * de abertura). Alertas RESOLVIDOS nunca entram. UMA entrada por lixeira: atenção e crítico são episódios
 * independentes (CLAUDE.md §12.1); a lixeira com os dois abertos aparece UMA vez, com prioridade CRÍTICO.
 *
 * UMA LISTA (Etapa 36): a conectividade NÃO separa mais a fila. Online ou offline, a lixeira com alerta
 * aberto está na mesma lista; a conectividade é informação do item, e quem está offline (ou sem
 * dispositivo, ou nunca comunicou) ganha um aviso de que a ocupação pode estar desatualizada
 * (`semComunicacaoRecente`).
 *
 * ORDEM (determinística):
 *  1. maior OCUPAÇÃO OPERACIONAL (a do Laravel, `ocupacao_operacional.valor_pct`, Etapa 35) primeiro;
 *     sem valor numérico (aguardando confirmação, sem leitura) por último, NUNCA como 0 %;
 *  2. alerta aberto mais antigo: o `aberto_em` do alerta de MAIOR severidade da lixeira;
 *  3. código da lixeira (ordem natural: REN-2 antes de REN-10);
 *  4. id (estável; o código só é único dentro da organização, e a fila nunca mistura organizações).
 * A severidade NÃO é critério de ordem; continua visível em cada entrada.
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
  /** Ocupação OPERACIONAL numérica, como o Laravel a calculou (Etapa 35). `null` = não confirmada ou sem leitura: nunca 0 %. */
  ocupacao: number | null
  /** Como a ocupação deve ser lida (medida, esvaziada, aguardando confirmação, sem leitura). */
  visao: VisaoOcupacao
  /** `medido_em` da última medição (relógio do dispositivo), NÃO o instante de recebimento. */
  medidoEm: string | null
  /** `null` só se a lixeira ainda não está na listagem (corrida entre as duas consultas). */
  conectividade: ConectividadeOuSem | null
  /**
   * Sem comunicação recente: dispositivo offline, que nunca comunicou, ou ausente. O alerta continua na
   * fila (a prioridade não se perde), mas a ocupação mostrada pode estar desatualizada.
   */
  semComunicacaoRecente: boolean
  resumo: LixeiraResumo | null
}

const porCodigo = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true })

/**
 * Sem comunicação recente (offline, nunca comunicou, sem dispositivo). `null` (a lixeira ainda não está na
 * listagem) não é afirmado como sem comunicação. Usada pela fila E pelo painel da ligação: uma regra só.
 */
export function semComunicacaoRecente(conectividade: ConectividadeOuSem | null): boolean {
  return conectividade !== null && conectividade !== 'online'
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
    const visao: VisaoOcupacao = resumo ? visaoOcupacao(resumo) : { tipo: 'sem_leitura' }

    itens.push({
      lixeira: { id, codigo: resumo?.codigo ?? principal.lixeira.codigo, descricao: resumo?.descricao ?? principal.lixeira.descricao },
      prioridade: principal.severidade,
      alertas,
      abertoDesde: principal.aberto_em,
      origem: resumo?.origem ?? principal.lixeira.origem,
      ocupacao: valorOperacional(visao),
      visao,
      medidoEm: resumo?.ultima_leitura?.medido_em ?? null,
      conectividade,
      semComunicacaoRecente: semComunicacaoRecente(conectividade),
      resumo,
    })
  }

  return itens.sort(
    (a, b) =>
      (b.ocupacao ?? -1) - (a.ocupacao ?? -1) ||
      Date.parse(a.abertoDesde) - Date.parse(b.abertoDesde) ||
      porCodigo(a.lixeira.codigo, b.lixeira.codigo) ||
      a.lixeira.id - b.lixeira.id,
  )
}

/**
 * O destino PRIORITÁRIO: o primeiro da fila. Recebe a fila inteira (sem os filtros da tela): "o mais
 * prioritário" não muda porque alguém filtrou a visualização. `null` = fila vazia.
 */
export function destinoPrioritario(fila: readonly ItemFila[]): ItemFila | null {
  return fila[0] ?? null
}
