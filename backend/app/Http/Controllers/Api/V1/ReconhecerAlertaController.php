<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Respostas\AlertaJson;
use App\Http\Respostas\ErroApi;
use App\Models\Alerta;
use App\Services\ConsultaLixeiras;
use App\Services\TelemetriaService;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/**
 * POST /api/v1/alertas/{id}/reconhecer (Etapa 20): o usuário declara que VIU o alerta.
 *
 * Reconhecer NÃO resolve: o alerta continua aberto e só fecha por histerese (AlertaService) ou por
 * coleta. A máquina de estados, o debounce e a histerese não mudam (CLAUDE.md §12.1). É por isso que
 * não existe "resolver manualmente": com a lixeira ainda cheia, as próximas leituras o reabririam.
 *
 * Regras (decisões da Etapa 20):
 * - operador e admin podem reconhecer (scope visivelPara: outra organização = 404); o superadmin
 *   recebe 403 (Etapa 24);
 * - alerta já resolvido: 409 alerta_resolvido;
 * - reconhecimento repetido: 200, mantém o PRIMEIRO reconhecido_em (idempotente);
 * - reconhecido_em = GREATEST(agora, aberto_em): aberto_em é o medido_em da leitura que confirmou a
 *   abertura e pode estar até 5 min no futuro (§11.6). Sem o GREATEST, chk_alertas_reconhecido
 *   (reconhecido_em >= aberto_em) daria 500.
 *
 * Concorrência: a linha do alerta é travada (FOR UPDATE). Se a telemetria estiver resolvendo o mesmo
 * alerta, um espera o outro: ou o reconhecimento vem antes (e a resolução usa GREATEST com ele), ou
 * a resolução vem antes (e o reconhecimento devolve 409).
 */
class ReconhecerAlertaController extends Controller
{
    public function __invoke(Request $request, ConsultaLixeiras $consulta, int $id): JsonResponse
    {
        $alerta = Alerta::visivelPara($request->user())->findOrFail($id);

        Gate::authorize('reconhecer', $alerta);

        // Relógio do PHP, como recebido_em (CLAUDE.md §11.6), em texto ISO com Z (§6.6).
        $agora = CarbonImmutable::now('UTC')->format(TelemetriaService::FORMATO_BANCO);

        $resolvido = DB::transaction(function () use ($alerta, $agora): bool {
            $linha = DB::table('alertas')->where('id', $alerta->id)->lockForUpdate()->first(['resolvido_em', 'reconhecido_em']);

            if ($linha->resolvido_em !== null) {
                return true;
            }

            if ($linha->reconhecido_em === null) {
                DB::update(
                    'UPDATE alertas SET reconhecido_em = GREATEST(CAST(? AS timestamptz), aberto_em), updated_at = ? WHERE id = ?',
                    [$agora, $agora, $alerta->id],
                );
            }

            return false;
        });

        if ($resolvido) {
            return ErroApi::resposta(409, 'alerta_resolvido', 'O alerta já foi resolvido e não pode mais ser reconhecido.');
        }

        // O id já passou pelo scope: a consulta abaixo não precisa dele.
        $atual = DB::table('alertas')->where('id', $alerta->id)->first([
            'id', 'lixeira_id', 'tipo', 'severidade', 'aberto_em', 'reconhecido_em', 'resolvido_em', 'motivo_resolucao', 'valor_disparo',
        ]);
        $lixeira = DB::table('lixeiras')->where('id', $atual->lixeira_id)->first(['id', 'codigo', 'descricao']);

        return response()->json(['alerta' => AlertaJson::completo((array) $atual, [
            'id' => (int) $lixeira->id,
            'codigo' => $lixeira->codigo,
            'descricao' => $lixeira->descricao,
            'origem' => ConsultaLixeiras::origem($consulta->instalacoes([$lixeira->id], true)->get($lixeira->id)?->first()),
        ])], 200, [], JSON_UNESCAPED_UNICODE);
    }
}
