<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\ListarLeiturasRequest;
use App\Http\Respostas\LeituraJson;
use App\Http\Respostas\PaginacaoJson;
use App\Http\Respostas\Tempo;
use App\Models\Leitura;
use App\Models\Lixeira;
use App\Services\ConsultaLixeiras;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

/**
 * GET /api/v1/lixeiras/{id}/leituras: histórico de medições (docs/api/contrato-consultas.md §5).
 *
 * As leituras referenciam instalacao_id, não lixeira_id. Uma lixeira que trocou de ESP32 tem
 * leituras em mais de uma instalação: aqui entram TODAS as instalações da lixeira, e cada leitura
 * carrega o dispositivo da instalação em que foi medida (não o da instalação ativa de hoje).
 *
 * Ordem: SEMPRE medido_em, depois id (desempate determinístico). Nunca recebido_em: leituras
 * retroativas (Etapa 17, regra c) chegam agora com medido_em de horas atrás.
 *
 * Isolamento: scope da lixeira (404) e, na consulta das leituras, Leitura::visivelPara() de novo.
 * É redundante de propósito: o plano de execução continua usando idx_leituras_instalacao_medido.
 */
class ListarLeiturasController extends Controller
{
    public function __invoke(ListarLeiturasRequest $request, ConsultaLixeiras $consulta, int $id): JsonResponse
    {
        $usuario = $request->user();

        $lixeira = Lixeira::visivelPara($usuario)->findOrFail($id);
        Gate::authorize('view', $lixeira);

        [$de, $ate] = $request->periodo();
        $ordem = $request->ordem();

        $instalacoes = $consulta->instalacoes([$lixeira->id], false)->get($lixeira->id, collect());
        $dispositivoPorInstalacao = $instalacoes->keyBy('instalacao_id');

        $pagina = Leitura::visivelPara($usuario)
            ->whereIn('leituras.instalacao_id', $instalacoes->pluck('instalacao_id')->all())
            // Instantes como texto ISO com Z e fração, não Carbon: ver Tempo::paraBanco().
            ->where('leituras.medido_em', '>=', Tempo::paraBanco($de))
            ->where('leituras.medido_em', '<', Tempo::paraBanco($ate))
            ->orderBy('leituras.medido_em', $ordem)
            ->orderBy('leituras.id', $ordem)
            ->select([
                'leituras.id', 'leituras.instalacao_id', 'leituras.medido_em', 'leituras.recebido_em',
                'leituras.distancia_mm', 'leituras.distancia_desvio_mm', 'leituras.leituras_rejeitadas',
                'leituras.peso_raw', 'leituras.temperatura_c', 'leituras.rssi',
                'leituras.ocupacao_pct', 'leituras.peso_kg',
            ])
            ->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        $itens = $pagina->getCollection()->map(function (Leitura $leitura) use ($dispositivoPorInstalacao) {
            $dispositivo = $dispositivoPorInstalacao->get($leitura->instalacao_id);

            return LeituraJson::de($leitura->getAttributes(), [
                'id' => $dispositivo->dispositivo_id, 'codigo' => $dispositivo->codigo, 'tipo' => $dispositivo->tipo,
            ]);
        })->all();

        return response()->json([
            'leituras' => $itens,
            // Os valores efetivos: o cliente os reenvia (de/ate) nas próximas páginas e a lista não "anda".
            'periodo' => ['de' => Tempo::iso($de), 'ate' => Tempo::iso($ate)],
            'ordem' => $ordem,
            'paginacao' => PaginacaoJson::de($pagina),
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }
}
