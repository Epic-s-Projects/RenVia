<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Respostas\LixeiraJson;
use App\Models\Lixeira;
use App\Services\ConsultaLixeiras;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * GET /api/v1/lixeiras/{id}: detalhe de uma lixeira (docs/api/contrato-consultas.md §4).
 *
 * Duas camadas, nesta ordem (como o RedefinirSenhaController):
 * 1. scope visivelPara: lixeira de outra organização (ou inexistente) = 404 `recurso_nao_encontrado`,
 *    a MESMA resposta nos dois casos, para não revelar que o id existe;
 * 2. LixeiraPolicy::view: segunda camada, se alguém um dia esquecer o scope (403).
 * Sem route-model binding de propósito: o binding buscaria a lixeira sem o scope.
 */
class MostrarLixeiraController extends Controller
{
    public function __invoke(Request $request, ConsultaLixeiras $consulta, int $id): JsonResponse
    {
        $lixeira = Lixeira::visivelPara($request->user())->with('organizacao:id,nome')->findOrFail($id);

        Gate::authorize('view', $lixeira);

        $ids = [$lixeira->id];

        return response()->json(['lixeira' => LixeiraJson::detalhe(
            $lixeira,
            $consulta->instalacoes($ids, false)->get($lixeira->id, collect()),
            $consulta->ultimasLeituras($ids)->get($lixeira->id),
            $consulta->alertasAbertos($ids)->get($lixeira->id, collect()),
            CarbonImmutable::now('UTC'),
            $consulta->ultimasColetas($ids)->get($lixeira->id),
        )], 200, [], JSON_UNESCAPED_UNICODE);
    }
}
