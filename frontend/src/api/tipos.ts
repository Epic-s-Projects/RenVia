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
  /**
   * Etapa 24: `true` enquanto a senha for a temporária (gerada por quem cadastrou ou redefiniu). A
   * interface leva à tela "Crie sua senha pessoal"; o backend bloqueia o resto com 403 `senha_pendente`.
   */
  precisa_trocar_senha: boolean
  /**
   * `null` para o superadmin: ele não pertence a uma organização. Desde a Etapa 24 isso NÃO significa
   * "vê todas": ele administra só o cadastro institucional e não acessa dados operacionais.
   */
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
  /** Ponto da lixeira (contrato-consultas §3, acrescentado na Etapa 25). O par exato (0, 0) = "localização não cadastrada". */
  latitude: number
  longitude: number
  origem: Origem
  /** `null` sem instalação ativa (origem `sem_dispositivo`). */
  dispositivo: DispositivoInstalado | null
  /** `null` = lixeira sem nenhuma leitura. Mostrar "Sem leitura", nunca 0 %. */
  ultima_leitura: UltimaLeituraResumo | null
  /**
   * Instante (`ocorrida_em`) da última coleta, ou `null` sem coleta (contrato-consultas §3, Etapa 33).
   * Informativo: quem decide o que ela significa para a ocupação é `ocupacao_operacional` (Etapa 35).
   */
  ultima_coleta_em: string | null
  /** Ocupação VÁLIDA agora, calculada pelo Laravel (Etapa 35). A tela não compara medição e coleta por conta própria. */
  ocupacao_operacional: OcupacaoOperacional
  estado: EstadoLixeira
  alertas_abertos: number
}

/**
 * De onde vem a ocupação operacional (Etapa 35, contrato-consultas §3):
 * - `medicao`: a última medição do sensor (sem coleta posterior);
 * - `coleta_simulada`: coleta posterior à última medição numa lixeira SIMULADA; o valor 0 é DERIVADO da coleta, não é medição;
 * - `anterior_a_coleta`: coleta posterior numa lixeira REAL (ou sem dispositivo); ocupação NÃO confirmada, valor `null`;
 * - `sem_leitura`: nenhuma leitura, valor `null`.
 */
export type BaseOcupacao = 'medicao' | 'coleta_simulada' | 'anterior_a_coleta' | 'sem_leitura'

export interface OcupacaoOperacional {
  /** `null` em `anterior_a_coleta` e `sem_leitura`: nunca um percentual antigo como se fosse atual. */
  valor_pct: number | null
  base: BaseOcupacao
  /** O instante que sustenta o valor: a medição (`medicao`) ou a coleta (as demais bases). `null` sem leitura. */
  referencia_em: string | null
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

// ── Detalhe, leituras, alertas e coletas (contrato-consultas §4–§6, contrato-administracao §2–§3) ──

export interface Limiar {
  abre: number
  fecha: number
}

export interface Limiares {
  atencao: Limiar
  critico: Limiar
  histerese_pct: number
}

/** Dispositivo da instalação ativa, como vem no DETALHE (mais campos que na listagem). */
export interface DispositivoDetalhado extends DispositivoInstalado {
  firmware: string
  /** Snapshot da última medição válida conhecida, não o sinal neste instante. `null` = nunca reportou. */
  rssi: number | null
  ativo: boolean
}

export interface InstalacaoAtiva {
  id: number
  iniciada_em: string
  /** Só diz SE há calibração; offset e escala não são expostos. */
  peso_calibrado: boolean
  dispositivo: DispositivoDetalhado
}

export interface InstalacaoAnterior {
  id: number
  iniciada_em: string
  encerrada_em: string
  dispositivo: DispositivoResumo
}

/** O que o dispositivo mediu. Nunca sobrescrito (CLAUDE.md §11.1). */
export interface LeituraBruta {
  distancia_mm: number
  distancia_desvio_mm: number | null
  leituras_rejeitadas: number | null
  peso_raw: number | null
  temperatura_c: number | null
  rssi: number | null
}

/** O que o backend calculou (CLAUDE.md §11.4). `peso_kg: null` = sem calibração, nunca 0 kg. */
export interface LeituraDerivada {
  ocupacao_pct: number
  peso_kg: number | null
}

export interface Leitura {
  id: number
  /** Quando o dispositivo mediu. É o eixo do gráfico. */
  medido_em: string
  /** Quando a API recebeu. Nunca usar como eixo. */
  recebido_em: string
  instalacao_id: number
  dispositivo: DispositivoResumo
  bruto: LeituraBruta
  derivado: LeituraDerivada
}

export interface AlertaAbertoResumo {
  id: number
  tipo: TipoAlerta
  severidade: SeveridadeAlerta
  aberto_em: string
  valor_disparo: number
}

export interface LixeiraDetalhe {
  id: number
  codigo: string
  descricao: string
  ativo: boolean
  organizacao: OrganizacaoResumo
  latitude: number
  longitude: number
  criado_em: string
  altura_util_mm: number
  zona_morta_mm: number
  volume_util_l: number
  intervalo_envio_s: number
  limiares: Limiares
  origem: Origem
  instalacao_ativa: InstalacaoAtiva | null
  instalacoes_anteriores: InstalacaoAnterior[]
  ultima_leitura: Leitura | null
  /** Ver `LixeiraResumo.ultima_coleta_em`. */
  ultima_coleta_em: string | null
  /** Ver `LixeiraResumo.ocupacao_operacional`. */
  ocupacao_operacional: OcupacaoOperacional
  estado: EstadoLixeira
  alertas_abertos: AlertaAbertoResumo[]
}

export interface RespostaLixeira {
  lixeira: LixeiraDetalhe
}

export interface PeriodoEfetivo {
  de: string
  ate: string
}

export interface ListaLeituras {
  leituras: Leitura[]
  periodo: PeriodoEfetivo
  ordem: 'asc' | 'desc'
  paginacao: Paginacao
}

export type TipoAlerta = 'nivel_atencao' | 'nivel_critico' | 'temperatura_anomala' | 'dispositivo_silencioso'
export type SeveridadeAlerta = 'atencao' | 'critico'
export type SituacaoAlerta = 'aberto' | 'resolvido'
/** `manual` = regularização administrativa (Etapa 34.1): não houve nova medição nem coleta. */
export type MotivoResolucao = 'histerese' | 'coleta' | 'manual' | (string & {})

export interface Alerta {
  id: number
  tipo: TipoAlerta
  severidade: SeveridadeAlerta
  estado: SituacaoAlerta
  aberto_em: string
  /** Ciência de um usuário. NÃO é resolução. */
  reconhecido_em: string | null
  resolvido_em: string | null
  motivo_resolucao: MotivoResolucao | null
  valor_disparo: number
  /** Segundos; `null` enquanto aberto. */
  duracao_s: number | null
  lixeira: { id: number; codigo: string; descricao: string; origem: Origem }
}

export interface ListaAlertas {
  alertas: Alerta[]
  paginacao: Paginacao
}

export interface RespostaAlerta {
  alerta: Alerta
}

export interface Coleta {
  id: number
  lixeira_id: number
  origem: string
  ocorrida_em: string
  ocupacao_antes: number
  peso_antes_kg: number | null
  usuario: { id: number; name: string } | null
  evento_id: number | null
  registrada_em: string
}

export interface ListaColetas {
  coletas: Coleta[]
  paginacao: Paginacao
}

export interface RespostaColeta {
  coleta: Coleta
}

// ── Administração (contrato-administracao.md) ───────────────────────────────

export type TipoOrganizacao = 'universidade' | 'empresa' | 'escola' | 'orgao_publico' | 'outro'

export interface Organizacao {
  id: number
  nome: string
  /** Sempre formatado: 00.000.000/0000-00 (CLAUDE.md §6.4). */
  cnpj: string
  tipo: TipoOrganizacao
  email: string
  telefone: string
  cidade: string
  estado: string
  ativo: boolean
  criado_em: string
  /** Etapa 24: o único dado de contas que a resposta institucional traz (contrato-administracao §3). */
  administracao: AdministracaoOrganizacao
}

/**
 * Situação administrativa (derivada pelo servidor):
 * - `sem_administrador`: nunca recebeu admin; o superadmin pode designar o inicial;
 * - `aguardando_primeiro_acesso`: o inicial foi designado e ainda não criou a senha pessoal; o
 *   superadmin pode reemitir a senha temporária ou corrigir o e-mail;
 * - `ativa`: algum admin já ativou a conta; a gestão passou à organização (o superadmin não age mais).
 */
export type SituacaoAdministrativa = 'sem_administrador' | 'aguardando_primeiro_acesso' | 'ativa'

export interface AdministracaoOrganizacao {
  situacao: SituacaoAdministrativa
  /** Só nome, e-mail e situação da conta do administrador inicial. `null` em `sem_administrador`. */
  administrador_inicial: { name: string; email: string; ativo: boolean; senha_pendente: boolean } | null
}

/** Designar ou reemitir (Etapa 24): a ÚNICA resposta com a senha temporária do administrador inicial. */
export interface RespostaOrganizacaoComSenha {
  organizacao: Organizacao
  senha_temporaria: string
}

/** Usuário como a ADMINISTRAÇÃO o vê. `tag_rfid_uid` e senha nunca saem da API. */
export interface UsuarioAdm {
  id: number
  name: string
  email: string
  papel: Papel
  organizacao: OrganizacaoResumo | null
  ativo: boolean
  /** Etapa 24: conta aguardando o primeiro acesso (senha temporária ainda não trocada). */
  precisa_trocar_senha: boolean
  criado_em: string
}

/**
 * Criar usuário e redefinição administrativa (Etapa 24): a ÚNICA resposta com a senha temporária.
 * Não confundir com o token Bearer do ESP32 (RespostaTokenEmitido): são credenciais independentes.
 */
export interface RespostaUsuarioComSenha {
  usuario: UsuarioAdm
  senha_temporaria: string
}

/** Dispositivo na administração. `token_hash` nunca sai; a conectividade só existe nas consultas de lixeira. */
export interface DispositivoAdm {
  id: number
  codigo: string
  tipo: TipoDispositivo
  ativo: boolean
  organizacao: OrganizacaoResumo
  firmware: string
  rssi: number | null
  ultimo_contato_em: string | null
  instalacao_ativa: { id: number; lixeira: { id: number; codigo: string } } | null
  criado_em: string
}

/** Resposta de ROTACIONAR (e de criar um dispositivo REAL): o ÚNICO lugar em que o token em claro existe. */
export interface RespostaTokenEmitido {
  dispositivo: DispositivoAdm
  token: string
}

/**
 * Resposta de CRIAR dispositivo. REAL: traz o token (exibido uma vez). SIMULADO: NÃO traz token (o
 * Simulador manual do dashboard usa a sessão do admin).
 */
export interface RespostaCriacaoDispositivo {
  dispositivo: DispositivoAdm
  token?: string
}

export interface InstalacaoAdm {
  id: number
  ativa: boolean
  iniciada_em: string
  encerrada_em: string | null
  lixeira: { id: number; codigo: string }
  dispositivo: DispositivoResumo
  peso_offset: number | null
  peso_escala: number | null
  observacao: string | null
}

// ── Simulador manual (Etapa 30, docs/api/contrato-simulacao.md) ──────────────────────────────

/**
 * Situação de UM tipo de alerta (o servidor decide; a tela só mostra). Etapa 34: uma leitura abre
 * (>= limiar_abre) e uma leitura fecha (< limiar_fecha); não há mais contagem de leituras seguidas
 * (os campos de debounce, `seguidas_*` e `faltam_*`, deixaram de existir no contrato).
 */
export interface SituacaoNivel {
  aberto: boolean
  limiar_abre: number
  limiar_fecha: number
}

export interface SituacaoAlertas {
  /** Estado derivado dos alertas ABERTOS (o do Laravel; nunca a ocupação pedida). */
  estado: EstadoLixeira
  nivel_atencao: SituacaoNivel
  nivel_critico: SituacaoNivel
}

export interface LixeiraSimulavel {
  id: number
  codigo: string
  descricao: string
  ativo: boolean
  geometria: { altura_util_mm: number; zona_morta_mm: number; volume_util_l: number }
  /** Pontos percentuais por milímetro: acima de 1,00 nem todo percentual existe (resultado aproximado). */
  resolucao_pct: number
  limiares: { atencao: number; critico: number; histerese_pct: number }
  intervalo_envio_s: number
  dispositivo: { id: number; codigo: string; tipo: 'simulado' } | null
  ultima_leitura: { ocupacao_pct: number; distancia_mm: number; medido_em: string } | null
  /** Ver `LixeiraResumo.ocupacao_operacional` (Etapa 35). */
  ocupacao_operacional: OcupacaoOperacional
  historico: { total_leituras: number; primeira_leitura_em: string | null }
}

export interface LixeiraSimulavelDetalhe extends LixeiraSimulavel {
  alertas: SituacaoAlertas
}

export interface LeituraSimulada {
  id: number
  boot_count: number
  sequencia: number
  medido_em: string
  distancia_mm: number
  ocupacao_pedida: number
  ocupacao_gravada: number
  /** false = a geometria não permite o percentual pedido: o servidor gravou o mais próximo. */
  exata: boolean
}

export interface ResultadoDoEnvio {
  leitura: LeituraSimulada
  alertas: SituacaoAlertas
}
