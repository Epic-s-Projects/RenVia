import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ErroApi, ErroConexao, ehErroApi } from '@/api/cliente'
import type { Usuario } from '@/api/tipos'
import { CHAVE_SESSAO } from '@/features/auth/sessao'

/**
 * Ponto único de tratamento de erro do servidor (seção 4 da Etapa 21).
 *
 * - 401 `nao_autenticado` em qualquer consulta ou ação: a sessão acabou (expirou, logout em outra
 *   aba, senha trocada, usuário/organização desativados). A sessão em cache vira `null` e a
 *   RotaProtegida leva para o login. O 401 `credenciais_invalidas` do login NÃO passa por aqui:
 *   é um erro do formulário.
 * - 403 `senha_pendente` (Etapa 24): marca a sessão como "precisa trocar a senha"; as guardas de rota
 *   levam à tela de primeiro acesso. Sem toast.
 * - 403 `acesso_negado`: avisa e não repete.
 * - 404 / 422: tratados pela tela que os recebe (inexistente; erros por campo).
 * - 419: resolvido no cliente HTTP (renova o CSRF e repete uma vez).
 * - 429: a nova tentativa espera o Retry-After.
 * - Sem resposta ou 5xx: até 2 novas tentativas, com espera crescente.
 */

function tratarErroGlobal(erro: unknown, cliente: QueryClient): void {
  if (ehErroApi(erro, 401, 'nao_autenticado')) {
    if (cliente.getQueryData(CHAVE_SESSAO)) {
      cliente.setQueryData(CHAVE_SESSAO, null)
      toast.info('Sua sessão terminou. Entre novamente para continuar.', { id: 'sessao-encerrada' })
    }
    return
  }
  // Etapa 24 (ponto ÚNICO): o servidor diz que a senha ainda é a temporária (por exemplo, um admin a
  // redefiniu enquanto esta aba estava aberta). A sessão em cache passa a "precisa trocar" e as
  // guardas de rota levam à tela "Crie sua senha pessoal". Não é "acesso negado": sem toast de 403.
  if (ehErroApi(erro, 403, 'senha_pendente')) {
    const sessao = cliente.getQueryData<Usuario | null>(CHAVE_SESSAO)
    if (sessao && !sessao.precisa_trocar_senha) {
      const pendente: Usuario = { ...sessao, precisa_trocar_senha: true }
      cliente.setQueryData(CHAVE_SESSAO, pendente)
    }
    return
  }
  if (ehErroApi(erro, 403)) {
    toast.error(erro.message || 'Seu papel não permite esta ação.', { id: 'acesso-negado' })
  }
}

function deveRepetir(tentativas: number, erro: unknown): boolean {
  if (erro instanceof ErroConexao) return tentativas < 2
  if (erro instanceof ErroApi) {
    if (erro.status === 429) return tentativas < 1
    return erro.status >= 500 && tentativas < 2
  }
  return false
}

function esperaAntesDeRepetir(tentativas: number, erro: unknown): number {
  if (ehErroApi(erro, 429) && erro.retryAfter) return erro.retryAfter * 1000
  return Math.min(1000 * 2 ** tentativas, 8000)
}

export function criarQueryClient(): QueryClient {
  const cliente: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (erro) => tratarErroGlobal(erro, cliente) }),
    mutationCache: new MutationCache({ onError: (erro) => tratarErroGlobal(erro, cliente) }),
    defaultOptions: {
      queries: {
        retry: deveRepetir,
        retryDelay: esperaAntesDeRepetir,
        refetchOnWindowFocus: true,
        staleTime: 15_000,
      },
      mutations: { retry: false },
    },
  })
  return cliente
}
