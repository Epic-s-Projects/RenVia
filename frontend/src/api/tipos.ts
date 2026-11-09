/**
 * Tipos das respostas da API, escritos a partir dos contratos em docs/api/.
 * Cada campo que o contrato declara como anulável está como `| null`: é isso que obriga o código
 * a tratar a ausência e evita a tela branca de `lixeira.ultima_leitura.dispositivo.codigo`.
 */

// ── Usuários (contrato-usuarios.md §2) ──────────────────────────────────────

export type Papel = 'superadmin' | 'admin' | 'operador'

export interface OrganizacaoResumo {
  id: number
  nome: string
}

export interface Usuario {
  id: number
  name: string
  email: string
  papel: Papel
  /** `null` para o superadmin: ele não pertence a uma organização e vê todas. Não é erro. */
  organizacao: OrganizacaoResumo | null
}

export interface RespostaUsuario {
  usuario: Usuario
}

// ── Consultas (contrato-consultas.md) ───────────────────────────────────────

/** Derivado dos alertas abertos (§12.1). Uma dimensão; a conectividade é outra. */
export type EstadoLixeira = 'normal' | 'atencao' | 'critico'

/** Sempre texto, nunca `null` (§1.3). */
export type Origem = 'real' | 'simulado' | 'sem_dispositivo'

export type TipoDispositivo = 'real' | 'simulado'

/** Derivada de `ultimo_contato_em` (§1.4). Independente do estado. */
export type Conectividade = 'online' | 'offline' | 'nunca_comunicou'

export interface DispositivoResumo {
  id: number
  codigo: string
  tipo: TipoDispositivo
}

/** Dispositivo da instalação ATIVA, como vem na listagem. */
export interface DispositivoInstalado extends DispositivoResumo {
  /** Relógio do servidor. `null` = nunca comunicou. */
  ultimo_contato_em: string | null
  conectividade: Conectividade
}

export interface UltimaLeituraResumo {
  id: number
  /** Relógio do dispositivo: quando a medição ocorreu. */
  medido_em: string
  ocupacao_pct: number
  peso_kg: number | null
  /** Quem mediu. Pode diferir do dispositivo atual numa lixeira que trocou de ESP32. */
  dispositivo: DispositivoResumo
}

export interface LixeiraResumo {
  id: number
  codigo: string
  descricao: string
  ativo: boolean
  organizacao: OrganizacaoResumo
  origem: Origem
  /** `null` sem instalação ativa (origem `sem_dispositivo`). */
  dispositivo: DispositivoInstalado | null
  /** `null` = lixeira sem nenhuma leitura. Mostrar "Sem leitura", nunca 0 %. */
  ultima_leitura: UltimaLeituraResumo | null
  estado: EstadoLixeira
  alertas_abertos: number
}

export interface Paginacao {
  pagina: number
  por_pagina: number
  total: number
  ultima_pagina: number
}

export interface ListaLixeiras {
  lixeiras: LixeiraResumo[]
  paginacao: Paginacao
}

// ── Erros (formato único, contrato de telemetria §4.1) ─────────────────────

export interface CorpoErro {
  erro: {
    codigo: string
    mensagem: string
    detalhes: Record<string, unknown>
  }
}
