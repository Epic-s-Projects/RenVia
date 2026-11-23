<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Admin\AtualizarLixeiraRequest;
use App\Http\Requests\Api\V1\Admin\CriarLixeiraRequest;
use App\Http\Respostas\ErroApi;
use App\Http\Respostas\LixeiraJson;
use App\Models\Instalacao;
use App\Models\Leitura;
use App\Models\Lixeira;
use App\Services\ConsultaLixeiras;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * Cadastro de lixeiras (Etapa 20). Listagem e detalhe continuam nos controllers da Etapa 19.
 *
 * - POST  /api/v1/lixeiras                criar
 * - PATCH /api/v1/lixeiras/{id}           cadastro e configuração (parcial)
 * - POST  /api/v1/lixeiras/{id}/ativar    ativo = true
 * - POST  /api/v1/lixeiras/{id}/desativar ativo = false (a telemetria continua sendo gravada, §11.6)
 *
 * Não há DELETE: desativação lógica, histórico preservado (FKs RESTRICT).
 *
 * GEOMETRIA COM LEITURAS (decisão (a) da Etapa 20): altura_util_mm e zona_morta_mm NÃO podem mudar
 * numa lixeira que já tem leituras (409 geometria_com_leituras). ocupacao_pct é um derivado GRAVADO
 * com a geometria da época; mudar a geometria deixaria todo o histórico (gráficos, alertas já
 * gravados) inconsistente com a lixeira, sem aviso. Recalcular o histórico (c) é operação pesada e
 * fica para decisão própria. Limiares, histerese e intervalo podem mudar: valem daqui para frente.
 *
 * Respostas: o mesmo formato de GET /lixeiras/{id} (LixeiraJson::detalhe).
 */
class LixeiraController extends Controller
{
    private const GEOMETRIA = ['altura_util_mm', 'zona_morta_mm'];

    public function criar(CriarLixeiraRequest $request, ConsultaLixeiras $consulta): JsonResponse
    {
        Gate::authorize('create', Lixeira::class);

        $campos = $request->safe()->except('organizacao_id') + Lixeira::PADROES;
        $this->exigirConfiguracaoValida($campos);

        $lixeira = new Lixeira;
        // forceFill da lista validada (nunca o corpo inteiro); organizacao_id é a do admin logado
        // (CadastroRequest::organizacaoId), nunca do corpo.
        $lixeira->forceFill($campos + ['organizacao_id' => $request->organizacaoId()]);
        $this->salvar($lixeira);

        return $this->detalhe($lixeira, $consulta, 201);
    }

    public function atualizar(AtualizarLixeiraRequest $request, ConsultaLixeiras $consulta, int $id): JsonResponse
    {
        $lixeira = Lixeira::visivelPara($request->user())->findOrFail($id);
        Gate::authorize('update', $lixeira);

        $alteracoes = $request->validated();

        return DB::transaction(function () use ($lixeira, $alteracoes, $consulta) {
            // Trava a lixeira: a ingestão de telemetria lê a geometria e os limiares desta linha com
            // o mesmo lock (TelemetriaService). A checagem "tem leituras?" e o UPDATE ficam atômicos.
            $lixeira = Lixeira::whereKey($lixeira->id)->lockForUpdate()->firstOrFail();

            $mudaGeometria = collect(self::GEOMETRIA)->contains(
                fn (string $campo) => array_key_exists($campo, $alteracoes) && (int) $alteracoes[$campo] !== (int) $lixeira->{$campo}
            );

            if ($mudaGeometria && $this->temLeituras($lixeira)) {
                return ErroApi::resposta(
                    409,
                    'geometria_com_leituras',
                    'altura_util_mm e zona_morta_mm não podem mudar numa lixeira com leituras: a ocupação já gravada foi calculada com a geometria atual.',
                );
            }

            $finais = $alteracoes + $lixeira->only(['altura_util_mm', 'zona_morta_mm', 'limiar_atencao', 'limiar_critico', 'histerese_pct']);
            $this->exigirConfiguracaoValida($finais);

            $lixeira->forceFill($alteracoes);
            $this->salvar($lixeira);

            return $this->detalhe($lixeira, $consulta, 200);
        });
    }

    public function ativar(Request $request, ConsultaLixeiras $consulta, int $id): JsonResponse
    {
        return $this->mudarSituacao($request, $consulta, $id, true);
    }

    public function desativar(Request $request, ConsultaLixeiras $consulta, int $id): JsonResponse
    {
        return $this->mudarSituacao($request, $consulta, $id, false);
    }

    /** Idempotente: ativar uma lixeira ativa responde 200 sem mudar nada. */
    private function mudarSituacao(Request $request, ConsultaLixeiras $consulta, int $id, bool $ativo): JsonResponse
    {
        $lixeira = Lixeira::visivelPara($request->user())->findOrFail($id);
        Gate::authorize('update', $lixeira);

        $lixeira->forceFill(['ativo' => $ativo])->save();

        return $this->detalhe($lixeira, $consulta, 200);
    }

    private function temLeituras(Lixeira $lixeira): bool
    {
        return Leitura::whereIn('instalacao_id', Instalacao::select('id')->where('lixeira_id', $lixeira->id))->exists();
    }

    private function exigirConfiguracaoValida(array $valores): void
    {
        $erros = Lixeira::errosDeConfiguracao(array_map('intval', array_intersect_key($valores, array_flip([
            'altura_util_mm', 'zona_morta_mm', 'limiar_atencao', 'limiar_critico', 'histerese_pct',
        ]))));

        if ($erros !== []) {
            throw ValidationException::withMessages($erros);
        }
    }

    /** uq_lixeiras_org_codigo: o código é único dentro da organização. */
    private function salvar(Lixeira $lixeira): void
    {
        try {
            // Savepoint: no PostgreSQL um comando que falha aborta a transação inteira; assim a
            // transação externa (se houver) continua utilizável depois do 23505.
            DB::transaction(fn () => $lixeira->save());
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['codigo' => ['Já existe uma lixeira com este codigo nesta organização.']]);
        }
    }

    private function detalhe(Lixeira $lixeira, ConsultaLixeiras $consulta, int $status): JsonResponse
    {
        $lixeira = Lixeira::with('organizacao:id,nome')->findOrFail($lixeira->id);
        $ids = [$lixeira->id];

        return response()->json(['lixeira' => LixeiraJson::detalhe(
            $lixeira,
            $consulta->instalacoes($ids, false)->get($lixeira->id, collect()),
            $consulta->ultimasLeituras($ids)->get($lixeira->id),
            $consulta->alertasAbertos($ids)->get($lixeira->id, collect()),
            CarbonImmutable::now('UTC'),
            $consulta->ultimasColetas($ids)->get($lixeira->id),
        )], $status, [], JSON_UNESCAPED_UNICODE);
    }
}
