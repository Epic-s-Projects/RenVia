import { BellRing, Building2, Cpu, FlaskConical, MapIcon, Trash2, Users, type LucideIcon } from 'lucide-react'
import type { Papel } from '@/api/tipos'

/**
 * Itens da sidebar, por papel (CLAUDE.md §8 e contrato-administracao.md §1).
 *
 * Etapa 24: DOIS menus, escolhidos pelo PAPEL (nunca por `organizacao` ser `null`):
 * - institucional (superadmin): só Organizações. Nada operacional é oferecido nem montado (o
 *   contador de alertas da sidebar, por exemplo, não existe neste menu, então não consulta /alertas);
 * - organizacional (admin e operador): monitoramento e administração da própria organização.
 *
 * `disponivel: false` = tela planejada para uma etapa futura. Aparece desabilitada, com o selo
 * "em breve", e só para os papéis que poderão usá-la.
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

const ORGANIZACIONAIS: readonly Papel[] = ['admin', 'operador']

export const NAVEGACAO_ORGANIZACIONAL: SecaoNavegacao[] = [
  {
    titulo: 'Monitoramento',
    itens: [
      { rotulo: 'Lixeiras', caminho: '/lixeiras', icone: Trash2, papeis: ORGANIZACIONAIS, disponivel: true },
      { rotulo: 'Alertas', caminho: '/alertas', icone: BellRing, papeis: ORGANIZACIONAIS, disponivel: true, contador: 'alertas' },
      // Etapa 25: o mapa operacional. Lixeiras ainda sem localização (0, 0) aparecem numa lista própria.
      { rotulo: 'Mapa', caminho: '/mapa', icone: MapIcon, papeis: ORGANIZACIONAIS, disponivel: true },
    ],
  },
  {
    titulo: 'Administração',
    itens: [
      // Dispositivos: só o admin (o operador não vê o item nem a tela; ver DispositivosPage).
      { rotulo: 'Dispositivos', caminho: '/dispositivos', icone: Cpu, papeis: ['admin'], disponivel: true },
      { rotulo: 'Usuários', caminho: '/usuarios', icone: Users, papeis: ['admin'], disponivel: true },
      // Etapa 30: simulador manual (só o admin). Sempre disponível: não há habilitação por ambiente.
      { rotulo: 'Simulador', caminho: '/simulacao', icone: FlaskConical, papeis: ['admin'], disponivel: true },
    ],
  },
]

export const NAVEGACAO_INSTITUCIONAL: SecaoNavegacao[] = [
  {
    titulo: 'Administração institucional',
    itens: [{ rotulo: 'Organizações', caminho: '/organizacoes', icone: Building2, papeis: ['superadmin'], disponivel: true }],
  },
]

export function navegacaoPara(papel: Papel): SecaoNavegacao[] {
  const base = papel === 'superadmin' ? NAVEGACAO_INSTITUCIONAL : NAVEGACAO_ORGANIZACIONAL
  return base
    .map((secao) => ({ ...secao, itens: secao.itens.filter((i) => i.papeis.includes(papel)) }))
    .filter((secao) => secao.itens.length > 0)
}
