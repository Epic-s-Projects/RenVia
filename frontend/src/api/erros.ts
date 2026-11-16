import { ErroApi, ErroConexao } from './cliente'

/**
 * Tradução central dos erros das ações administrativas, na MESMA ordem em que o backend decide
 * (contrato-administracao §1):
 *
 *   papel (403, antes de validar o corpo) → validação (422) → organização (404) → Policy (403) → regra (409)
 *
 * Consequências, todas garantidas aqui:
 *  - 403 NUNCA traz erros de campo: o corpo nem foi validado. A tela mostra só "seu papel não permite".
 *  - 404 tem UMA mensagem, igual para "não existe" e "é de outra organização" (o backend também não distingue).
 *  - 422 de um id do corpo (`dispositivo_id`, `lixeira_id`) de outra organização é igual ao de id inexistente:
 *    a mensagem do servidor é mostrada como veio, sem a tela insinuar a diferença.
 *  - 409 é regra de negócio: informação clara, não erro cru. Decidido por `erro.codigo`, nunca pelo texto.
 */

export type ClasseErro = 'sessao' | 'senha_pendente' | 'permissao' | 'nao_encontrado' | 'validacao' | 'conflito' | 'limite' | 'conexao' | 'outro'

export interface ErroDescrito {
  classe: ClasseErro
  /** Texto para o banner do formulário ou o toast. */
  mensagem: string
  /** Mensagens por campo (só em 422). */
  campos: Record<string, string[]>
  codigo: string | null
}

export const MENSAGEM_403 = 'Seu papel não permite esta ação.'
/** Etapa 24: 403 `senha_pendente`. Não é falta de permissão: falta criar a senha pessoal. */
export const MENSAGEM_SENHA_PENDENTE = 'Crie sua senha pessoal antes de continuar.'
export const MENSAGEM_404 = 'Não encontrado: o registro não existe ou não pertence à sua organização.'

/** Conflitos (409) conhecidos, por código. Códigos novos caem na mensagem do servidor. */
const CONFLITOS: Record<string, string> = {
  geometria_com_leituras:
    'A geometria está bloqueada porque esta lixeira já tem leituras. Para recalibrar, as leituras anteriores precisam ser removidas por quem administra o banco — é um procedimento excepcional.',
  lixeira_com_instalacao_ativa: 'Esta lixeira já tem um dispositivo instalado. Encerre a instalação atual antes de instalar outro.',
  dispositivo_com_instalacao_ativa: 'Este dispositivo já está instalado em outra lixeira. Encerre a instalação atual antes de instalá-lo de novo.',
  instalacao_ativa_existente: 'Já existe uma instalação ativa para este par. Encerre a atual antes de criar outra.',
  instalacao_encerrada: 'Esta instalação já foi encerrada.',
  periodo_invalido: 'Não é possível encerrar no mesmo instante em que a instalação começou. Aguarde alguns segundos e tente de novo.',
  ultimo_admin: 'Esta ação deixaria a organização sem nenhum administrador ativo. Promova ou ative outro administrador antes.',
  alerta_resolvido: 'Este alerta já foi resolvido.',
  // Etapa 24: administrador inicial (institucional).
  administrador_ja_designado: 'Esta organização já recebeu um administrador. A partir daí, a gestão das contas pertence aos administradores dela.',
  administracao_ativada: 'O administrador já ativou a conta: a gestão das contas passou à organização e não pode mais ser feita por aqui.',
  sem_administrador_inicial: 'Esta organização ainda não tem administrador inicial designado.',
  organizacao_inativa: 'A organização está desativada. Reative-a antes de designar ou alterar o administrador inicial.',
  // Etapa 30: simulador manual.
  lixeira_nao_simulada: 'O dispositivo instalado nesta lixeira não é simulado: o simulador nunca envia leituras por dispositivos reais.',
  sem_instalacao_ativa: 'A lixeira não tem dispositivo instalado. Instale um dispositivo simulado nela para usar o simulador.',
  dispositivo_inativo: 'O dispositivo simulado desta lixeira está desativado. Reative-o para usar o simulador.',
  leitura_anterior_a_mais_recente: 'O relógio do servidor está atrás da leitura mais recente desta lixeira: a leitura não seria avaliada pelos alertas. Tente de novo em instantes.',
  colisao_de_idempotencia: 'A leitura colidiu com outra já gravada e foi descartada. Tente de novo.',
}

export function descreverErro(erro: unknown): ErroDescrito {
  if (erro instanceof ErroApi) {
    const base = { campos: {}, codigo: erro.codigo }
    switch (erro.status) {
      case 401:
        return { ...base, classe: 'sessao', mensagem: 'Sua sessão terminou. Entre novamente para continuar.' }
      case 403:
        // Decidido pelo código, nunca pelo texto: senha pendente ≠ papel sem permissão.
        if (erro.codigo === 'senha_pendente') return { ...base, classe: 'senha_pendente', mensagem: MENSAGEM_SENHA_PENDENTE }
        return { ...base, classe: 'permissao', mensagem: MENSAGEM_403 }
      case 404:
        return { ...base, classe: 'nao_encontrado', mensagem: MENSAGEM_404 }
      case 409:
        return { ...base, classe: 'conflito', mensagem: CONFLITOS[erro.codigo] ?? erro.message }
      case 422: {
        const campos: Record<string, string[]> = {}
        for (const chave of Object.keys(erro.detalhes)) campos[chave] = erro.errosDoCampo(chave)
        // `sem_leitura` (coleta) é 422 sem campos: a tela que o dispara trata pelo código.
        return { ...base, classe: 'validacao', mensagem: erro.codigo === 'validacao_falhou' ? 'Confira os campos destacados.' : erro.message, campos }
      }
      case 429:
        return { ...base, classe: 'limite', mensagem: `Muitas requisições. Tente de novo em ${erro.retryAfter ?? 60} s.` }
      default:
        return { ...base, classe: 'outro', mensagem: `O servidor recusou a operação (${erro.status}).` }
    }
  }
  if (erro instanceof ErroConexao) {
    return {
      classe: 'conexao',
      mensagem: 'Não foi possível falar com o servidor. A operação pode ter sido concluída mesmo sem resposta: confira a lista antes de tentar de novo.',
      campos: {},
      codigo: null,
    }
  }
  return { classe: 'outro', mensagem: 'Erro inesperado.', campos: {}, codigo: null }
}

/** Primeira mensagem de um campo, ou undefined. */
export function erroDoCampo(erro: ErroDescrito | null, campo: string): string | undefined {
  return erro?.campos[campo]?.[0]
}

/** Campos que o servidor recusou mas o formulário não tem (para não engolir erro em silêncio). */
export function camposSemLugar(erro: ErroDescrito | null, conhecidos: readonly string[]): string[] {
  if (!erro) return []
  return Object.entries(erro.campos)
    .filter(([campo]) => !conhecidos.includes(campo))
    .flatMap(([, mensagens]) => mensagens)
}
