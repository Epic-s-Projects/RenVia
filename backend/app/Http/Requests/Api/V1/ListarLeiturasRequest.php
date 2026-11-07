<?php

namespace App\Http\Requests\Api\V1;

use Carbon\CarbonImmutable;
use Illuminate\Validation\Validator;

/**
 * GET /api/v1/lixeiras/{id}/leituras: paginação, período e ordem (contrato-consultas.md §5).
 *
 * O período é [de, ate): "de" inclusive, "ate" exclusivo, para duas janelas seguidas não repetirem
 * a leitura da fronteira. Sem parâmetros: as últimas 24 h. O máximo é 31 dias (cerca de 3 mil
 * leituras por instalação a cada 15 min), o que mantém o COUNT e o OFFSET baratos (EXPLAIN ANALYZE
 * no plano da Etapa 19: 1,2 ms e 0,5 ms).
 */
class ListarLeiturasRequest extends ConsultaRequest
{
    public const POR_PAGINA_PADRAO = 50;

    public const POR_PAGINA_MAXIMO = 500;

    public const PERIODO_PADRAO_HORAS = 24;

    public const PERIODO_MAXIMO_DIAS = 31;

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
            'de' => ['sometimes', self::FORMATO_INSTANTE],
            'ate' => ['sometimes', self::FORMATO_INSTANTE],
            'ordem' => ['sometimes', 'in:asc,desc'],
        ];
    }

    /** Regras entre campos; só rodam se "de" e "ate" já têm formato válido. */
    public function after(): array
    {
        return [function (Validator $validador): void {
            if ($validador->errors()->hasAny(['de', 'ate'])) {
                return;
            }

            [$de, $ate] = $this->periodo();

            if ($de >= $ate) {
                $validador->errors()->add('de', 'de deve ser anterior a ate.');

                return;
            }

            if ((float) $ate->format('U.u') - (float) $de->format('U.u') > self::PERIODO_MAXIMO_DIAS * 86400) {
                $validador->errors()->add('ate', 'O período máximo é de '.self::PERIODO_MAXIMO_DIAS.' dias.');
            }
        }];
    }

    /**
     * O período efetivo, já com os padrões: "ate" = agora (em milissegundos, para o valor devolvido
     * em "periodo" poder ser reenviado nas próximas páginas), "de" = ate - 24 h.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public function periodo(): array
    {
        $agora = CarbonImmutable::now('UTC');
        $agora = $agora->setMicrosecond(intdiv($agora->micro, 1000) * 1000);

        $ate = $this->filled('ate') ? CarbonImmutable::parse($this->input('ate'), 'UTC') : $agora;
        $de = $this->filled('de')
            ? CarbonImmutable::parse($this->input('de'), 'UTC')
            : $ate->subHours(self::PERIODO_PADRAO_HORAS);

        return [$de, $ate];
    }

    public function ordem(): string
    {
        return $this->input('ordem', 'desc');
    }
}
