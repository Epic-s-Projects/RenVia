<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Admin\AtualizarDispositivoRequest;
use App\Http\Requests\Api\V1\Admin\CriarDispositivoRequest;
use App\Http\Requests\Api\V1\Admin\ListarDispositivosRequest;
use App\Http\Respostas\DispositivoJson;
use App\Http\Respostas\PaginacaoJson;
use App\Models\Dispositivo;
use App\Services\CredencialDeDispositivo;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * Administração de dispositivos pelo usuário (Etapa 20). NÃO confundir com
 * App\Http\Controllers\Api\V1\DispositivoController, que é o GET /dispositivo do PRÓPRIO dispositivo.
 *
 * - GET   /api/v1/dispositivos               lista (SÓ admin, isolada por organização; operador: 403)
 * - GET   /api/v1/dispositivos/{id}          detalhe (SÓ admin; operador: 403)
 * - POST  /api/v1/dispositivos               criar + emitir a credencial inicial (só admin)
 * - PATCH /api/v1/dispositivos/{id}          código
 * - POST  /api/v1/dispositivos/{id}/ativar   / desativar (desativado: a API do dispositivo responde 403)
 * - POST  /api/v1/dispositivos/{id}/token    rotacionar: o token anterior para de valer na hora
 *
 * O TOKEN EM CLARO só aparece na resposta de criar (dispositivo REAL) e de rotacionar, com
 * Cache-Control: no-store. Nunca é gravado (só o bcrypt, token_hash), nunca é logado e não há rota que
 * o devolva de novo.
 *
 * Dispositivo SIMULADO: a criação NÃO devolve token. O simulador manual do dashboard usa a sessão do
 * admin e não precisa dele. `token_hash` é NOT NULL, então a criação guarda o hash de um segredo gerado
 * e DESCARTADO na hora: ninguém o conhece, e nenhuma credencial utilizável existe. A rotação
 * (POST /dispositivos/{id}/token) é a mesma para qualquer tipo e continua aceitando um simulado. Sem
 * migration.
 */
class DispositivoController extends Controller
{
    public function listar(ListarDispositivosRequest $request): JsonResponse
    {
        Gate::authorize('viewAny', Dispositivo::class);

        $consulta = Dispositivo::visivelPara($request->user())
            ->with('organizacao:id,nome')
            ->orderBy('dispositivos.codigo')
            ->orderBy('dispositivos.id');

        if ($request->filled('tipo')) {
            $consulta->where('dispositivos.tipo', $request->input('tipo'));
        }
        if ($request->has('ativo')) {
            $consulta->where('dispositivos.ativo', $request->boolean('ativo'));
        }

        $pagina = $consulta->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());
        $ativas = $this->instalacoesAtivas($pagina->pluck('id')->all());

        return response()->json([
            'dispositivos' => $pagina->getCollection()->map(fn (Dispositivo $d) => DispositivoJson::de($d, $ativas->get($d->id)))->all(),
            'paginacao' => PaginacaoJson::de($pagina),
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }

    public function mostrar(Request $request, int $id): JsonResponse
    {
        // Antes da busca, como em UsuarioController: o operador recebe 403 mesmo para um id que não existe
        // ou é de outra organização (nada sobre a existência do registro).
        Gate::authorize('viewAny', Dispositivo::class);
        $dispositivo = $this->buscar($request, $id);
        Gate::authorize('view', $dispositivo);

        return $this->resposta($dispositivo, 200);
    }

    public function criar(CriarDispositivoRequest $request): JsonResponse
    {
        Gate::authorize('create', Dispositivo::class);

        $credencial = CredencialDeDispositivo::gerar();

        $dispositivo = new Dispositivo;
        $dispositivo->forceFill([
            'organizacao_id' => $request->organizacaoId(),
            'codigo' => $request->validated('codigo'),
            'tipo' => $request->validated('tipo'),
            'token_hash' => $credencial['hash'],
            // firmware é NOT NULL: o mesmo valor deliberadamente não-versão do DispositivoSeeder,
            // até a primeira telemetria reportar o real (contrato §5.7).
            'firmware' => 'nao-reportado',
        ]);
        $this->salvar($dispositivo);

        // Simulado: o segredo não sai daqui (nem na resposta, nem em log). Real: exibido uma vez.
        $token = $dispositivo->tipo === 'real' ? CredencialDeDispositivo::token($dispositivo->id, $credencial['segredo']) : null;

        return $this->resposta($dispositivo, 201, $token);
    }

    public function atualizar(AtualizarDispositivoRequest $request, int $id): JsonResponse
    {
        $dispositivo = $this->buscar($request, $id);
        Gate::authorize('update', $dispositivo);

        $dispositivo->forceFill($request->validated());
        $this->salvar($dispositivo);

        return $this->resposta($dispositivo, 200);
    }

    public function ativar(Request $request, int $id): JsonResponse
    {
        return $this->mudarSituacao($request, $id, true);
    }

    public function desativar(Request $request, int $id): JsonResponse
    {
        return $this->mudarSituacao($request, $id, false);
    }

    public function rotacionarToken(Request $request, int $id): JsonResponse
    {
        $dispositivo = $this->buscar($request, $id);
        Gate::authorize('update', $dispositivo);

        $credencial = CredencialDeDispositivo::gerar();
        $dispositivo->forceFill(['token_hash' => $credencial['hash']])->save();

        return $this->resposta($dispositivo, 200, CredencialDeDispositivo::token($dispositivo->id, $credencial['segredo']));
    }

    private function mudarSituacao(Request $request, int $id, bool $ativo): JsonResponse
    {
        $dispositivo = $this->buscar($request, $id);
        Gate::authorize('update', $dispositivo);

        $dispositivo->forceFill(['ativo' => $ativo])->save();

        return $this->resposta($dispositivo, 200);
    }

    /** Scope visivelPara: outra organização = 404, idêntico a inexistente. */
    private function buscar(Request $request, int $id): Dispositivo
    {
        return Dispositivo::visivelPara($request->user())->findOrFail($id);
    }

    /** uq_dispositivos_org_codigo, num savepoint (o 23505 não aborta a transação externa). */
    private function salvar(Dispositivo $dispositivo): void
    {
        try {
            DB::transaction(fn () => $dispositivo->save());
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['codigo' => ['Já existe um dispositivo com este codigo nesta organização.']]);
        }
    }

    private function resposta(Dispositivo $dispositivo, int $status, ?string $token = null): JsonResponse
    {
        $dispositivo = Dispositivo::with('organizacao:id,nome')->findOrFail($dispositivo->id);
        $corpo = ['dispositivo' => DispositivoJson::de($dispositivo, $this->instalacoesAtivas([$dispositivo->id])->get($dispositivo->id))];

        if ($token === null) {
            return response()->json($corpo, $status, [], JSON_UNESCAPED_UNICODE);
        }

        // Exibido UMA vez. no-store: nenhum cache (navegador, proxy) guarda a resposta com o segredo.
        return response()->json($corpo + ['token' => $token], $status, ['Cache-Control' => 'no-store, private'], JSON_UNESCAPED_UNICODE);
    }

    /**
     * Instalação ativa de cada dispositivo, com o código da lixeira. Os ids vêm de dispositivos que
     * já passaram pelo scope.
     *
     * @return Collection<int, object>
     */
    private function instalacoesAtivas(array $ids): Collection
    {
        return DB::table('instalacoes as i')
            ->join('lixeiras as l', 'l.id', '=', 'i.lixeira_id')
            ->whereIn('i.dispositivo_id', $ids)
            ->whereNull('i.encerrada_em')
            ->get(['i.id', 'i.dispositivo_id', 'i.lixeira_id', 'l.codigo as lixeira_codigo'])
            ->keyBy('dispositivo_id');
    }
}
