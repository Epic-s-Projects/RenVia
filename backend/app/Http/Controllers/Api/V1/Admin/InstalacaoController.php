<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Admin\CriarInstalacaoRequest;
use App\Http\Requests\Api\V1\ListarPaginadoRequest;
use App\Http\Respostas\ErroApi;
use App\Http\Respostas\InstalacaoJson;
use App\Http\Respostas\PaginacaoJson;
use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use App\Services\InstalacaoService;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * Instalações (Etapa 20):
 * - POST /api/v1/instalacoes                criar (admin/superadmin), regras no InstalacaoService
 * - GET  /api/v1/instalacoes/{id}           detalhe (qualquer papel da organização)
 * - GET  /api/v1/lixeiras/{id}/instalacoes  histórico da lixeira: a ativa primeiro, depois as encerradas
 * - POST /api/v1/instalacoes/{id}/encerrar  encerrar agora (admin/superadmin)
 *
 * Os ids do CORPO (dispositivo_id, lixeira_id) passam pelo scope visivelPara: um id de outra
 * organização recebe a MESMA mensagem de um id inexistente (422, "não encontrado"), sem revelar
 * que existe. Nunca vão direto para uma consulta crua.
 */
class InstalacaoController extends Controller
{
    public function criar(CriarInstalacaoRequest $request, InstalacaoService $instalacoes): JsonResponse
    {
        Gate::authorize('create', Instalacao::class);

        $usuario = $request->user();
        $dispositivo = Dispositivo::visivelPara($usuario)->find($request->validated('dispositivo_id'));
        $lixeira = Lixeira::visivelPara($usuario)->find($request->validated('lixeira_id'));

        $erros = array_filter([
            'dispositivo_id' => $dispositivo === null ? ['Dispositivo não encontrado.'] : null,
            'lixeira_id' => $lixeira === null ? ['Lixeira não encontrada.'] : null,
        ]);
        if ($erros !== []) {
            throw ValidationException::withMessages($erros);
        }

        // Admin: a lixeira e o dispositivo já são da organização dele (scope). A Policy confere de novo.
        Gate::authorize('update', $lixeira);
        Gate::authorize('update', $dispositivo);

        $resultado = $instalacoes->criar($dispositivo, $lixeira, $request->safe()->only(['peso_offset', 'peso_escala', 'observacao']));

        return $this->responder($resultado, 201);
    }

    public function mostrar(Request $request, int $id): JsonResponse
    {
        $instalacao = Instalacao::visivelPara($request->user())->findOrFail($id);
        Gate::authorize('view', $instalacao);

        return response()->json(['instalacao' => InstalacaoJson::de($this->consulta()->where('i.id', $instalacao->id)->first())], 200, [], JSON_UNESCAPED_UNICODE);
    }

    public function encerrar(Request $request, InstalacaoService $instalacoes, int $id): JsonResponse
    {
        $instalacao = Instalacao::visivelPara($request->user())->findOrFail($id);
        Gate::authorize('update', $instalacao);

        return $this->responder($instalacoes->encerrar($instalacao), 200);
    }

    public function daLixeira(ListarPaginadoRequest $request, int $id): JsonResponse
    {
        $lixeira = Lixeira::visivelPara($request->user())->findOrFail($id);
        Gate::authorize('view', $lixeira);

        $pagina = $this->consulta()
            ->where('i.lixeira_id', $lixeira->id)
            ->orderByRaw('i.encerrada_em IS NULL DESC')
            ->orderByDesc('i.iniciada_em')
            ->orderByDesc('i.id')
            ->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        return response()->json([
            'instalacoes' => $pagina->getCollection()->map(fn (object $linha) => InstalacaoJson::de($linha))->all(),
            'paginacao' => PaginacaoJson::de($pagina),
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }

    private function responder(array $resultado, int $status): JsonResponse
    {
        if (isset($resultado['erro'])) {
            $detalhes = isset($resultado['campo']) ? [$resultado['campo'] => [$resultado['mensagem']]] : [];
            $mensagem = $resultado['erro'] === 'validacao_falhou' ? 'Os dados enviados são inválidos.' : $resultado['mensagem'];

            return ErroApi::resposta($resultado['status'], $resultado['erro'], $mensagem, $detalhes);
        }

        $linha = $this->consulta()->where('i.id', $resultado['instalacao_id'])->first();

        return response()->json(['instalacao' => InstalacaoJson::de($linha)], $status, [], JSON_UNESCAPED_UNICODE);
    }

    /** Só recebe ids que já passaram pelo scope (CLAUDE.md §7). */
    private function consulta(): Builder
    {
        return DB::table('instalacoes as i')
            ->join('lixeiras as l', 'l.id', '=', 'i.lixeira_id')
            ->join('dispositivos as d', 'd.id', '=', 'i.dispositivo_id')
            ->select(['i.*', 'l.codigo as lixeira_codigo', 'd.codigo as dispositivo_codigo', 'd.tipo as dispositivo_tipo']);
    }
}
