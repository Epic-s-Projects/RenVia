<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\ListarLixeirasRequest;
use App\Http\Respostas\LixeiraJson;
use App\Http\Respostas\PaginacaoJson;
use App\Models\Lixeira;
use App\Services\ConsultaLixeiras;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

/**
 * GET /api/v1/lixeiras: a primeira tela do dashboard (Etapa 19, docs/api/contrato-consultas.md §3).
 *
 * Isolamento: Lixeira::visivelPara() decide pelo PAPEL (admin e operador veem só as da própria
 * organização; o superadmin nem chega aqui, papel.organizacional dá 403). Os ids da página que saem
 * dele são os únicos usados nas consultas em lote do ConsultaLixeiras, que não herdam scope
 * (CLAUDE.md §7).
 *
 * Consultas por requisição, independente de quantas lixeiras há na página: count, página,
 * organizações, instalações+dispositivos, últimas leituras, últimas coletas e alertas abertos (7), fora a autenticação.
 */
class ListarLixeirasController extends Controller
{
    public function __invoke(ListarLixeirasRequest $request, ConsultaLixeiras $consulta): JsonResponse
    {
        $agora = CarbonImmutable::now('UTC');

        $lixeiras = Lixeira::visivelPara($request->user())
            ->with('organizacao:id,nome')
            ->orderBy('lixeiras.codigo')
            ->orderBy('lixeiras.id');

        if ($request->has('ativo')) {
            $lixeiras->where('lixeiras.ativo', $request->boolean('ativo'));
        }

        match ($request->input('estado')) {
            // Crítico aberto ⇒ atenção aberta também (alertas aninhados, §12.1): o estado é o mais grave.
            'critico' => $lixeiras->whereExists($this->alertaAberto('nivel_critico')),
            'atencao' => $lixeiras->whereExists($this->alertaAberto('nivel_atencao'))
                ->whereNotExists($this->alertaAberto('nivel_critico')),
            'normal' => $lixeiras->whereNotExists($this->alertaAberto('nivel_atencao'))
                ->whereNotExists($this->alertaAberto('nivel_critico')),
            default => null,
        };

        match ($request->input('origem')) {
            'real', 'simulado' => $lixeiras->whereExists($this->instalacaoAtiva($request->input('origem'))),
            'sem_dispositivo' => $lixeiras->whereNotExists($this->instalacaoAtiva()),
            default => null,
        };

        $pagina = $lixeiras->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        $ids = $pagina->pluck('id')->all();
        $instalacoes = $consulta->instalacoes($ids, true);
        $ultimas = $consulta->ultimasLeituras($ids);
        $abertos = $consulta->alertasAbertos($ids);
        $coletas = $consulta->ultimasColetas($ids);

        $itens = $pagina->getCollection()->map(fn (Lixeira $lixeira) => LixeiraJson::resumo(
            $lixeira,
            $instalacoes->get($lixeira->id)?->first(),
            $ultimas->get($lixeira->id),
            $abertos->get($lixeira->id, collect()),
            $agora,
            $coletas->get($lixeira->id),
        ))->all();

        return response()->json(
            ['lixeiras' => $itens, 'paginacao' => PaginacaoJson::de($pagina)],
            200, [], JSON_UNESCAPED_UNICODE,
        );
    }

    /** Subconsulta: a lixeira tem um alerta aberto deste tipo. */
    private function alertaAberto(string $tipo): Closure
    {
        return fn (Builder $consulta) => $consulta->select(DB::raw(1))
            ->from('alertas')
            ->whereColumn('alertas.lixeira_id', 'lixeiras.id')
            ->whereNull('alertas.resolvido_em')
            ->where('alertas.tipo', $tipo);
    }

    /** Subconsulta: a lixeira tem instalação ativa (e, se informado, o dispositivo dela é deste tipo). */
    private function instalacaoAtiva(?string $tipoDoDispositivo = null): Closure
    {
        return fn (Builder $consulta) => $consulta->select(DB::raw(1))
            ->from('instalacoes as i')
            ->join('dispositivos as d', 'd.id', '=', 'i.dispositivo_id')
            ->whereColumn('i.lixeira_id', 'lixeiras.id')
            ->whereNull('i.encerrada_em')
            ->when($tipoDoDispositivo !== null, fn (Builder $q) => $q->where('d.tipo', $tipoDoDispositivo));
    }
}
