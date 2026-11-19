<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\ListarAlertasRequest;
use App\Http\Respostas\AlertaJson;
use App\Http\Respostas\PaginacaoJson;
use App\Http\Respostas\Tempo;
use App\Models\Alerta;
use App\Models\Lixeira;
use App\Services\ConsultaLixeiras;
use Illuminate\Http\JsonResponse;

/**
 * GET /api/v1/alertas: episódios de alerta, abertos e resolvidos (docs/api/contrato-consultas.md §6).
 *
 * Só leitura (reconhecer é ReconhecerAlertaController; não existe resolução manual). O histórico
 * inclui os episódios encerrados; com nenhum alerta aberto, `situacao=aberto` devolve 200 e lista
 * vazia (é o estado em que o dashboard abre).
 *
 * Isolamento: Alerta::visivelPara() (via lixeira). O filtro `lixeira_id` é uma INTERSEÇÃO com o
 * scope: o id de uma lixeira de outra organização devolve lista vazia, idêntica à de um id
 * inexistente (é um filtro, não um recurso; 404 aqui revelaria a existência).
 */
class ListarAlertasController extends Controller
{
    public function __invoke(ListarAlertasRequest $request, ConsultaLixeiras $consulta): JsonResponse
    {
        $alertas = Alerta::visivelPara($request->user())
            ->orderByDesc('alertas.aberto_em')
            ->orderByDesc('alertas.id');

        foreach (['tipo', 'severidade'] as $campo) {
            if ($request->filled($campo)) {
                $alertas->where("alertas.{$campo}", $request->input($campo));
            }
        }

        if ($request->filled('lixeira_id')) {
            $alertas->where('alertas.lixeira_id', $request->integer('lixeira_id'));
        }

        match ($request->input('situacao')) {
            'aberto' => $alertas->whereNull('alertas.resolvido_em'),
            'resolvido' => $alertas->whereNotNull('alertas.resolvido_em'),
            default => null,
        };

        if ($request->de() !== null) {
            $alertas->where('alertas.aberto_em', '>=', Tempo::paraBanco($request->de()));
        }
        if ($request->ate() !== null) {
            $alertas->where('alertas.aberto_em', '<', Tempo::paraBanco($request->ate()));
        }

        $pagina = $alertas
            ->select([
                'alertas.id', 'alertas.lixeira_id', 'alertas.tipo', 'alertas.severidade', 'alertas.aberto_em',
                'alertas.reconhecido_em', 'alertas.resolvido_em', 'alertas.motivo_resolucao', 'alertas.valor_disparo',
            ])
            ->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        // Os ids vêm de alertas que já passaram pelo scope: as consultas abaixo não precisam dele.
        $ids = $pagina->pluck('lixeira_id')->unique()->values()->all();
        $lixeiras = Lixeira::query()->whereIn('id', $ids)->toBase()->get(['id', 'codigo', 'descricao'])->keyBy('id');
        $ativas = $consulta->instalacoes($ids, true);

        $itens = $pagina->getCollection()->map(function (Alerta $alerta) use ($lixeiras, $ativas) {
            $lixeira = $lixeiras->get($alerta->lixeira_id);

            return AlertaJson::completo($alerta->getAttributes(), [
                'id' => (int) $lixeira->id,
                'codigo' => $lixeira->codigo,
                'descricao' => $lixeira->descricao,
                'origem' => ConsultaLixeiras::origem($ativas->get($lixeira->id)?->first()),
            ]);
        })->all();

        return response()->json(
            ['alertas' => $itens, 'paginacao' => PaginacaoJson::de($pagina)],
            200, [], JSON_UNESCAPED_UNICODE,
        );
    }
}
