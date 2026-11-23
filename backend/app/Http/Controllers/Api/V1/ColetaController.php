<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\ListarPaginadoRequest;
use App\Http\Requests\Api\V1\RegistrarColetaRequest;
use App\Http\Respostas\ColetaJson;
use App\Http\Respostas\ErroApi;
use App\Http\Respostas\PaginacaoJson;
use App\Models\Lixeira;
use App\Services\ColetaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/**
 * Coletas de uma lixeira (Etapa 20):
 * - POST /api/v1/lixeiras/{id}/coletas: registra uma coleta MANUAL (ColetaService);
 * - GET  /api/v1/lixeiras/{id}/coletas: histórico, por ocorrida_em decrescente.
 *
 * Isolamento: Lixeira::visivelPara (outra organização = 404, idêntico a inexistente), depois a
 * LixeiraPolicy. Os ids usados nas consultas cruas abaixo vêm da lixeira que passou pelo scope.
 */
class ColetaController extends Controller
{
    public function registrar(RegistrarColetaRequest $request, ColetaService $coletas, int $id): JsonResponse
    {
        $lixeira = Lixeira::visivelPara($request->user())->findOrFail($id);

        Gate::authorize('registrarColeta', $lixeira);

        $resultado = $coletas->registrarManual($request->user(), $lixeira, $request->ocorridaEm());

        if (($resultado['erro'] ?? null) === 'sem_medicao_apos_coleta') {
            return ErroApi::resposta(
                422,
                'sem_medicao_apos_coleta',
                'Esta lixeira real já tem uma coleta registrada depois da última medição. Para registrar outra coleta, é necessária uma nova medição do dispositivo após a coleta anterior.',
            );
        }

        if (isset($resultado['erro'])) {
            return ErroApi::resposta(
                422,
                'sem_leitura',
                'A lixeira não tem nenhuma leitura até o instante da coleta: não há como registrar a ocupação antes do esvaziamento.',
            );
        }

        // 201 = coleta nova; 200 = já existia uma coleta desta lixeira dentro da janela de
        // deduplicação, e ela é devolvida sem gravar outra (duplo clique, reenvio).
        return response()->json(
            ['coleta' => $this->coleta($resultado['coleta_id'])],
            $resultado['nova'] ? 201 : 200,
            [],
            JSON_UNESCAPED_UNICODE,
        );
    }

    public function listar(ListarPaginadoRequest $request, int $id): JsonResponse
    {
        $lixeira = Lixeira::visivelPara($request->user())->findOrFail($id);

        Gate::authorize('view', $lixeira);

        $pagina = DB::table('coletas')
            ->where('lixeira_id', $lixeira->id)
            ->orderByDesc('ocorrida_em')
            ->orderByDesc('id')
            ->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        $usuarios = $this->usuarios($pagina->pluck('usuario_id')->filter()->unique()->values()->all());

        return response()->json([
            'coletas' => $pagina->getCollection()->map(fn (object $c) => ColetaJson::de($c, $usuarios->get($c->usuario_id)))->all(),
            'paginacao' => PaginacaoJson::de($pagina),
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }

    private function coleta(int $id): array
    {
        $coleta = DB::table('coletas')->where('id', $id)->first();

        return ColetaJson::de($coleta, $this->usuarios(array_filter([$coleta->usuario_id]))->get($coleta->usuario_id));
    }

    /** Só id e nome de quem registrou: o e-mail não pertence a esta resposta. */
    private function usuarios(array $ids)
    {
        return DB::table('usuarios')->whereIn('id', $ids)->get(['id', 'name'])->keyBy('id');
    }
}
