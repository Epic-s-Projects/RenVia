import type { Alerta, DispositivoAdm, Leitura, LixeiraDetalhe, LixeiraResumo, OcupacaoOperacional, Organizacao, UsuarioAdm } from '@/api/tipos'

/** Fábricas de dados de teste, no formato dos contratos. Sem rede e sem banco. */

export function leitura(sobrescrever: Partial<Leitura> & { ocupacao?: number; tipo?: 'real' | 'simulado' } = {}): Leitura {
  const { ocupacao = 50, tipo = 'real', ...resto } = sobrescrever
  return {
    id: 1,
    medido_em: '2026-11-02T18:00:00.000Z',
    recebido_em: '2026-11-02T18:00:05.000Z',
    instalacao_id: 1,
    dispositivo: { id: tipo === 'real' ? 1 : 2, codigo: tipo === 'real' ? 'ESP32-001' : 'SIM-002', tipo },
    bruto: { distancia_mm: 140, distancia_desvio_mm: 2, leituras_rejeitadas: 0, peso_raw: null, temperatura_c: 24.5, rssi: -67 },
    derivado: { ocupacao_pct: ocupacao, peso_kg: null },
    ...resto,
  }
}

export function alerta(sobrescrever: Partial<Alerta> = {}): Alerta {
  return {
    id: 1,
    tipo: 'nivel_atencao',
    severidade: 'atencao',
    estado: 'aberto',
    aberto_em: '2026-11-02T17:00:00.000Z',
    reconhecido_em: null,
    resolvido_em: null,
    motivo_resolucao: null,
    valor_disparo: 72,
    duracao_s: null,
    lixeira: { id: 1, codigo: 'REN-001', descricao: 'Pátio', origem: 'real' },
    ...sobrescrever,
  }
}

type ConectividadeTeste = 'online' | 'offline' | 'nunca_comunicou'

/**
 * ESPELHO DE FIXTURE da regra do Laravel (ConsultaLixeiras::ocupacaoOperacional, Etapa 35): só existe aqui, para os
 * testes não precisarem escrever `ocupacao_operacional` à mão quando mexem em `ultima_leitura`/`ultima_coleta_em`.
 * O código da aplicação NUNCA calcula isto: lê o campo que o servidor manda. Coleta estritamente posterior à
 * medição; simulada só se a medição E a origem atual são simuladas.
 */
export function operacionalDeFixture(
  ultima: { ocupacao_pct?: number; derivado?: { ocupacao_pct: number }; medido_em: string; dispositivo: { tipo: string } } | null,
  coleta: string | null,
  origem: string,
): OcupacaoOperacional {
  if (ultima === null) return { valor_pct: null, base: 'sem_leitura', referencia_em: null }
  const pct = ultima.derivado?.ocupacao_pct ?? ultima.ocupacao_pct ?? 0
  if (coleta === null || !(Date.parse(coleta) > Date.parse(ultima.medido_em))) return { valor_pct: pct, base: 'medicao', referencia_em: ultima.medido_em }
  return ultima.dispositivo.tipo === 'simulado' && origem === 'simulado'
    ? { valor_pct: 0, base: 'coleta_simulada', referencia_em: coleta }
    : { valor_pct: null, base: 'anterior_a_coleta', referencia_em: coleta }
}

export function lixeiraResumo(
  sobrescrever: Partial<LixeiraResumo> & { ocupacao?: number | null; conectividade?: ConectividadeTeste } = {},
): LixeiraResumo {
  const { ocupacao = 40, conectividade = 'online', ...resto } = sobrescrever
  const l: Omit<LixeiraResumo, 'ocupacao_operacional'> & Partial<Pick<LixeiraResumo, 'ocupacao_operacional'>> = {
    id: 1,
    codigo: 'REN-001',
    descricao: 'Pátio central',
    ativo: true,
    organizacao: { id: 1, nome: 'FHO' },
    latitude: 0,
    longitude: 0,
    origem: 'real',
    dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real', ultimo_contato_em: '2026-11-02T19:00:00.000Z', conectividade },
    ultima_leitura:
      ocupacao === null
        ? null
        : { id: 1, medido_em: '2026-11-02T18:45:00.000Z', ocupacao_pct: ocupacao, peso_kg: null, dispositivo: { id: 1, codigo: 'ESP32-001', tipo: 'real' } },
    ultima_coleta_em: null,
    estado: 'normal',
    alertas_abertos: 0,
    ...resto,
  }
  return { ...l, ocupacao_operacional: l.ocupacao_operacional ?? operacionalDeFixture(l.ultima_leitura, l.ultima_coleta_em, l.origem) }
}

export function lixeiraDetalhe(sobrescrever: Partial<LixeiraDetalhe> = {}): LixeiraDetalhe {
  const l: Omit<LixeiraDetalhe, 'ocupacao_operacional'> & Partial<Pick<LixeiraDetalhe, 'ocupacao_operacional'>> = {
    id: 1,
    codigo: 'REN-001',
    descricao: 'Pátio central',
    ativo: true,
    organizacao: { id: 1, nome: 'FHO' },
    latitude: 0,
    longitude: 0,
    criado_em: '2026-10-05T12:00:00.000Z',
    altura_util_mm: 260,
    zona_morta_mm: 20,
    volume_util_l: 10,
    intervalo_envio_s: 900,
    limiares: { atencao: { abre: 70, fecha: 65 }, critico: { abre: 90, fecha: 85 }, histerese_pct: 5 },
    origem: 'real',
    instalacao_ativa: {
      id: 1,
      iniciada_em: '2026-10-05T12:00:00.000Z',
      peso_calibrado: false,
      dispositivo: {
        id: 1,
        codigo: 'ESP32-001',
        tipo: 'real',
        ultimo_contato_em: null,
        conectividade: 'nunca_comunicou',
        firmware: 'nao-reportado',
        rssi: null,
        ativo: true,
      },
    },
    instalacoes_anteriores: [],
    ultima_leitura: leitura({ ocupacao: 50 }),
    ultima_coleta_em: null,
    estado: 'normal',
    alertas_abertos: [],
    ...sobrescrever,
  }
  return { ...l, ocupacao_operacional: l.ocupacao_operacional ?? operacionalDeFixture(l.ultima_leitura, l.ultima_coleta_em, l.origem) }
}

/** Resposta simulada do `fetch`. */
export function resposta(status: number, corpo: unknown, cabecalhos: Record<string, string> = {}): Response {
  return new Response(corpo === undefined ? null : JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json', ...cabecalhos },
  })
}

export function erroApi(status: number, codigo: string, mensagem = 'mensagem', detalhes: Record<string, unknown> = {}): Response {
  return resposta(status, { erro: { codigo, mensagem, detalhes } })
}

export function dispositivoAdm(sobrescrever: Partial<DispositivoAdm> = {}): DispositivoAdm {
  return {
    id: 1,
    codigo: 'ESP32-001',
    tipo: 'real',
    ativo: true,
    organizacao: { id: 1, nome: 'FHO' },
    firmware: 'nao-reportado',
    rssi: null,
    ultimo_contato_em: null,
    instalacao_ativa: null,
    criado_em: '2026-10-05T12:00:00.000Z',
    ...sobrescrever,
  }
}

export function usuarioAdm(sobrescrever: Partial<UsuarioAdm> = {}): UsuarioAdm {
  return {
    id: 10,
    name: 'Fulana',
    email: 'fulana@x',
    papel: 'operador',
    organizacao: { id: 1, nome: 'FHO' },
    ativo: true,
    precisa_trocar_senha: false,
    criado_em: '2026-10-05T12:00:00.000Z',
    ...sobrescrever,
  }
}

export function organizacao(sobrescrever: Partial<Organizacao> = {}): Organizacao {
  return {
    id: 1,
    nome: 'FHO',
    cnpj: '11.222.333/0001-81',
    tipo: 'universidade',
    email: 'fho@x',
    telefone: '(19) 3000-0000',
    cidade: 'Araras',
    estado: 'SP',
    ativo: true,
    criado_em: '2026-10-05T12:00:00.000Z',
    // Etapa 24: organização já operando (administrador ativado).
    administracao: { situacao: 'ativa', administrador_inicial: { name: 'Admin FHO', email: 'admin@x', ativo: true, senha_pendente: false } },
    ...sobrescrever,
  }
}

/** Página única no formato das listas administrativas. */
export function paginaUnica(chave: string, itens: unknown[]): Response {
  return resposta(200, { [chave]: itens, paginacao: { pagina: 1, por_pagina: 100, total: itens.length, ultima_pagina: 1 } })
}
