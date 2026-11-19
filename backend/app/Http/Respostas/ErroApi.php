<?php

namespace App\Http\Respostas;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * Formato único de erro da API (docs/api/contrato-telemetria.md §4.1):
 *
 *     {"erro": {"codigo": "...", "mensagem": "...", "detalhes": {}}}
 *
 * O firmware decide pelo status HTTP e por erro.codigo; a mensagem é só para humanos.
 * Vale para TODA a API, inclusive as rotas de usuário (docs/api/contrato-usuarios.md, Etapa 18).
 */
class ErroApi
{
    /**
     * Status de HttpException => [codigo, mensagem], conforme a tabela do contrato §4.2 e, para 403
     * e 419, do contrato de usuários (Etapa 18). Sem 403 e 419 aqui, uma Policy que nega ou um CSRF
     * inválido sairiam com o status certo e o código "erro_interno".
     */
    private const HTTP = [
        403 => ['acesso_negado', 'Você não tem permissão para esta ação.'],
        404 => ['rota_nao_encontrada', 'Rota não encontrada.'],
        405 => ['metodo_nao_permitido', 'Método HTTP não permitido para esta rota.'],
        413 => ['corpo_grande_demais', 'O corpo da requisição excede o tamanho máximo.'],
        415 => ['tipo_nao_suportado', 'Content-Type não suportado. Use application/json.'],
        419 => ['csrf_invalido', 'Token CSRF ausente ou inválido. Obtenha um novo em /sanctum/csrf-cookie e repita a requisição.'],
        429 => ['limite_excedido', 'Limite de requisições excedido. Tente novamente mais tarde.'],
        503 => ['indisponivel', 'Serviço temporariamente indisponível.'],
    ];

    public static function resposta(
        int $status,
        string $codigo,
        string $mensagem,
        array $detalhes = [],
        array $headers = [],
    ): JsonResponse {
        return response()->json([
            'erro' => [
                'codigo' => $codigo,
                'mensagem' => $mensagem,
                // Array vazio do PHP vira [] no JSON; o contrato exige objeto ({}).
                'detalhes' => (object) $detalhes,
            ],
        ], $status, $headers, JSON_UNESCAPED_UNICODE);
    }

    /** 401 do DISPOSITIVO (middleware AutenticarDispositivo): resposta idêntica para as quatro causas. */
    public static function naoAutenticado(): JsonResponse
    {
        return self::resposta(401, 'nao_autenticado', 'Token ausente ou inválido.');
    }

    /** 401 de USUÁRIO sem sessão válida (AuthenticationException das rotas auth:sanctum). Mesmo código. */
    public static function sessaoAusente(): JsonResponse
    {
        return self::resposta(401, 'nao_autenticado', 'Sessão ausente ou expirada. Faça login.');
    }

    /**
     * 403 do SUPERADMIN numa rota operacional ou de usuários (Etapa 24, middleware
     * papel.organizacional). O código é o mesmo acesso_negado de qualquer recusa por papel; a
     * mensagem explica a regra. Vem antes de qualquer busca: não distingue id existente de inexistente.
     */
    public static function superadminSemAcessoOperacional(): JsonResponse
    {
        return self::resposta(
            403,
            'acesso_negado',
            'O superadmin administra apenas o cadastro institucional das organizações. Os dados e as operações de cada organização pertencem aos administradores dela.'
        );
    }

    /**
     * 403 de quem ainda não definiu a própria senha (Etapa 24, middleware senha.definida). Código
     * próprio e estável: o React decide por ele, nunca pela mensagem. O caminho normal para sair deste
     * estado é PUT /auth/primeiro-acesso (Etapa 27); PUT /auth/senha, com a temporária como senha atual,
     * continua aceito por compatibilidade.
     */
    public static function senhaPendente(): JsonResponse
    {
        return self::resposta(
            403,
            'senha_pendente',
            'Defina sua senha pessoal antes de usar a plataforma (PUT /api/v1/auth/senha).'
        );
    }

    /**
     * 409 de quem tenta o PRIMEIRO ACESSO numa conta que já tem senha pessoal (Etapa 27). Código próprio e
     * estável: a operação só existe enquanto usuarios.senha_definida_em for NULL; depois, trocar a senha
     * é PUT /auth/senha (que exige a atual).
     */
    public static function primeiroAcessoConcluido(): JsonResponse
    {
        return self::resposta(
            409,
            'primeiro_acesso_concluido',
            'Esta conta já tem senha pessoal. Para trocá-la, informe a senha atual (PUT /api/v1/auth/senha).'
        );
    }

    /**
     * Login recusado. Resposta IDÊNTICA para e-mail inexistente, senha errada, usuário inativo e
     * organização inativa, para não revelar quais e-mails existem (Etapa 18, decisão 4).
     */
    public static function credenciaisInvalidas(): JsonResponse
    {
        return self::resposta(401, 'credenciais_invalidas', 'E-mail ou senha inválidos, ou acesso desativado.');
    }

    /**
     * Converte qualquer exceção de uma rota da API para o formato do contrato.
     * Devolve null para HttpResponseException: quem a lançou já montou a resposta.
     */
    public static function deExcecao(Throwable $e): ?JsonResponse
    {
        if ($e instanceof HttpResponseException) {
            return null;
        }

        if ($e instanceof ValidationException) {
            return self::resposta(422, 'validacao_falhou', 'Os dados enviados são inválidos.', $e->errors());
        }

        // Só as rotas de usuário lançam AuthenticationException (auth:sanctum e AuthenticateSession).
        // O middleware do dispositivo devolve a própria resposta, sem exceção, e não passa por aqui.
        if ($e instanceof AuthenticationException) {
            return self::sessaoAusente();
        }

        if ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();

            // findOrFail() de um registro inexistente OU de outra organização (scope visivelPara):
            // a mesma resposta nos dois casos, para não revelar que o id existe em outra organização.
            if ($status === 404 && $e->getPrevious() instanceof ModelNotFoundException) {
                return self::resposta(404, 'recurso_nao_encontrado', 'Recurso não encontrado.');
            }

            if (isset(self::HTTP[$status])) {
                [$codigo, $mensagem] = self::HTTP[$status];

                // Preserva cabeçalhos como Allow (405) e Retry-After (429).
                return self::resposta($status, $codigo, $mensagem, [], $e->getHeaders());
            }

            // Status fora da tabela do contrato (nenhum é produzido hoje): mantém o status.
            return self::resposta($status, 'erro_interno', 'Erro inesperado no servidor.', [], $e->getHeaders());
        }

        // Exceção não tratada. Nunca expõe trace nem mensagem interna, mesmo com APP_DEBUG=true;
        // o detalhe continua indo para o log pelo report() normal do Laravel.
        return self::resposta(500, 'erro_interno', 'Erro inesperado no servidor.');
    }
}
