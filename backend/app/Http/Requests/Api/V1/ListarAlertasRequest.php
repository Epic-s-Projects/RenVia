<?php

namespace App\Http\Requests\Api\V1;

use Carbon\CarbonImmutable;
use Illuminate\Validation\Validator;

/**
 * GET /api/v1/alertas: paginação e filtros (contrato-consultas.md §6).
 *
 * "de"/"ate" filtram por aberto_em, [de, ate). Sem período o histórico inteiro é consultado, porque
 * a tela precisa dos episódios encerrados.
 */
class ListarAlertasRequest extends ConsultaRequest
{
    public const POR_PAGINA_PADRAO = 20;

    public const POR_PAGINA_MAXIMO = 100;

    protected function porPaginaPadrao(): int
    {
        return self::POR_PAGINA_PADRAO;
    }

    protected function porPaginaMaximo(): int
    {
        return self::POR_PAGINA_MAXIMO;
    }

    public function rules(): array
    {
        return $this->regrasDePaginacao() + [
            'lixeira_id' => ['sometimes', 'integer', 'min:1', 'max:999999999999999999'],
            // Os quatro tipos que o CHECK de alertas aceita, mesmo os que ainda não são gerados.
            'tipo' => ['sometimes', 'in:nivel_atencao,nivel_critico,temperatura_anomala,dispositivo_silencioso'],
            'severidade' => ['sometimes', 'in:atencao,critico'],
            'situacao' => ['sometimes', 'in:aberto,resolvido'],
            'de' => ['sometimes', self::FORMATO_INSTANTE],
            'ate' => ['sometimes', self::FORMATO_INSTANTE],
        ];
    }

    public function after(): array
    {
        return [function (Validator $validador): void {
            if ($validador->errors()->hasAny(['de', 'ate']) || ! $this->filled('de') || ! $this->filled('ate')) {
                return;
            }

            if (CarbonImmutable::parse($this->input('de'), 'UTC') >= CarbonImmutable::parse($this->input('ate'), 'UTC')) {
                $validador->errors()->add('de', 'de deve ser anterior a ate.');
            }
        }];
    }

    public function de(): ?CarbonImmutable
    {
        return $this->filled('de') ? CarbonImmutable::parse($this->input('de'), 'UTC') : null;
    }

    public function ate(): ?CarbonImmutable
    {
        return $this->filled('ate') ? CarbonImmutable::parse($this->input('ate'), 'UTC') : null;
    }
}
