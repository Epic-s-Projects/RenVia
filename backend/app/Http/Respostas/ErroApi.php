<?php

namespace App\Http\Respostas;

use Illuminate\Auth\AuthenticationException;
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
 */
class ErroApi
{
    /** Status de HttpException => [codigo, mensagem], conforme a tabela do contrato §4.2. */
    private const HTTP = [
        404 => ['rota_nao_encontrada', 'Rota não encontrada.'],
        405 => ['metodo_nao_permitido', 'Método HTTP não permitido para esta rota.'],
        413 => ['corpo_grande_demais', 'O corpo da requisição excede o tamanho máximo.'],
        415 => ['tipo_nao_suportado', 'Content-Type não suportado. Use application/json.'],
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

    public static function naoAutenticado(): JsonResponse
    {
        return self::resposta(401, 'nao_autenticado', 'Token ausente ou inválido.');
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

        if ($e instanceof AuthenticationException) {
            return self::naoAutenticado();
        }

        if ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();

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
