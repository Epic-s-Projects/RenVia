<?php

namespace App\Exceptions;

use App\Http\Respostas\ErroApi;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * Recusa de negócio do simulador manual (Etapa 30): carrega o status HTTP, o código estável de
 * `erro.codigo` (contrato §4.1) e a mensagem em português. O controller a converte em resposta.
 */
class ErroDeSimulacao extends RuntimeException
{
    /** @param array<string, mixed> $detalhes */
    public function __construct(
        public readonly int $status,
        public readonly string $codigo,
        string $mensagem,
        public readonly array $detalhes = [],
    ) {
        parent::__construct($mensagem);
    }

    public function resposta(): JsonResponse
    {
        return ErroApi::resposta($this->status, $this->codigo, $this->getMessage(), $this->detalhes);
    }
}
