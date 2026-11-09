import { BellRing, Building2, Cpu, MapIcon, Trash2, Users, type LucideIcon } from 'lucide-react'
import type { Papel } from '@/api/tipos'

/**
 * Itens da sidebar, por papel (CLAUDE.md §8 e contrato-administracao.md §1).
 *
 * `disponivel: false` = tela planejada para uma etapa futura. Aparece desabilitada, com o selo
 * "em breve", e só para os papéis que poderão usá-la. Ao implementar a tela, basta trocar para
 * `true` e registrar a rota em app/rotas.tsx.
 */

export interface ItemNavegacao {
  rotulo: string
  caminho: string
  icone: LucideIcon
  papeis: readonly Papel[]
  disponivel: boolean
  /** Etapa prevista (apenas documentação). */
  etapa?: number
  /** Mostra um contador ao lado do rótulo (alertas abertos). */
  contador?: 'alertas'
}

export interface SecaoNavegacao {
  titulo: string
  itens: ItemNavegacao[]
}

const TODOS: readonly Papel[] = ['superadmin', 'admin', 'operador']

export const NAVEGACAO: SecaoNavegacao[] = [
  {
    titulo: 'Monitoramento',
    itens: [
      { rotulo: 'Lixeiras', caminho: '/lixeiras', icone: Trash2, papeis: TODOS, disponivel: true },
      { rotulo: 'Alertas', caminho: '/alertas', icone: BellRing, papeis: TODOS, disponivel: true, contador: 'alertas' },
      // Mapa: depende de coordenadas reais (hoje todas em 0,0). Ver plano da Etapa 24.
      { rotulo: 'Mapa', caminho: '/mapa', icone: MapIcon, papeis: TODOS, disponivel: false, etapa: 24 },
    ],
  },
  {
    titulo: 'Administração',
    itens: [
      // Leitura de dispositivos é permitida a todos os papéis; criar/editar só admin e superadmin.
      { rotulo: 'Dispositivos', caminho: '/dispositivos', icone: Cpu, papeis: TODOS, disponivel: false, etapa: 23 },
      { rotulo: 'Usuários', caminho: '/usuarios', icone: Users, papeis: ['superadmin', 'admin'], disponivel: false, etapa: 23 },
      { rotulo: 'Organizações', caminho: '/organizacoes', icone: Building2, papeis: ['superadmin'], disponivel: false, etapa: 23 },
    ],
  },
]

export function navegacaoPara(papel: Papel): SecaoNavegacao[] {
  return NAVEGACAO.map((secao) => ({ ...secao, itens: secao.itens.filter((i) => i.papeis.includes(papel)) })).filter(
    (secao) => secao.itens.length > 0,
  )
}
