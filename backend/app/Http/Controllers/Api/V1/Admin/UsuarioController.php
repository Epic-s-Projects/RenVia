<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Admin\AtualizarUsuarioRequest;
use App\Http\Requests\Api\V1\Admin\CriarUsuarioRequest;
use App\Http\Requests\Api\V1\Admin\ListarUsuariosRequest;
use App\Http\Respostas\ErroApi;
use App\Http\Respostas\PaginacaoJson;
use App\Http\Respostas\UsuarioJson;
use App\Models\Usuario;
use App\Services\GestaoDeUsuarios;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * Gestão de usuários (Etapa 20, CLAUDE.md §8). A redefinição administrativa de senha continua no
 * RedefinirSenhaController (Etapa 18).
 *
 * - GET   /api/v1/usuarios                lista (admin: a própria organização; superadmin: todas)
 * - GET   /api/v1/usuarios/{id}           detalhe
 * - POST  /api/v1/usuarios                criar (admin ou operador; nunca superadmin)
 * - PATCH /api/v1/usuarios/{id}           nome, e-mail, papel
 * - POST  /api/v1/usuarios/{id}/ativar    / desativar
 *
 * Sempre nesta ordem: scope visivelPara (outra organização = 404; o admin nem enxerga o superadmin)
 * e depois a UsuarioPolicy (403). Operador: 403 em todas.
 *
 * NUNCA fill($request->all()) nem update($request->all()) (CLAUDE.md §14): papel e organizacao_id
 * estão no $fillable. Só forceFill de campos validados e listados.
 */
class UsuarioController extends Controller
{
    public function listar(ListarUsuariosRequest $request): JsonResponse
    {
        Gate::authorize('viewAny', Usuario::class);

        $consulta = Usuario::visivelPara($request->user())
            ->with('organizacao:id,nome')
            ->orderBy('usuarios.name')
            ->orderBy('usuarios.id');

        if ($request->filled('papel')) {
            $consulta->where('usuarios.papel', $request->input('papel'));
        }
        if ($request->has('ativo')) {
            $consulta->where('usuarios.ativo', $request->boolean('ativo'));
        }

        $pagina = $consulta->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        return response()->json([
            'usuarios' => $pagina->getCollection()->map(fn (Usuario $u) => UsuarioJson::administrativo($u))->all(),
            'paginacao' => PaginacaoJson::de($pagina),
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }

    public function mostrar(Request $request, int $id): JsonResponse
    {
        Gate::authorize('viewAny', Usuario::class);
        $alvo = $this->buscar($request, $id);
        Gate::authorize('view', $alvo);

        return $this->resposta($alvo, 200);
    }

    public function criar(CriarUsuarioRequest $request, GestaoDeUsuarios $gestao): JsonResponse
    {
        Gate::authorize('create', Usuario::class);

        $usuario = new Usuario;
        $usuario->forceFill([
            'organizacao_id' => $request->organizacaoId(),
            'name' => $request->validated('name'),
            'email' => $request->validated('email'),
            // Cast "hashed" do Model: grava o bcrypt, nunca o texto.
            'password' => $request->validated('password'),
            'papel' => $request->validated('papel'),
        ]);
        $gestao->salvar($usuario);

        return $this->resposta($usuario, 201);
    }

    public function atualizar(AtualizarUsuarioRequest $request, GestaoDeUsuarios $gestao, int $id): JsonResponse
    {
        Gate::authorize('viewAny', Usuario::class);
        $alvo = $this->buscar($request, $id);
        Gate::authorize('update', $alvo);

        $dados = $request->validated();

        // Mudar o papel é ato administrativo à parte: não em si mesmo, não num superadmin.
        if (array_key_exists('papel', $dados) && $dados['papel'] !== $alvo->papel) {
            Gate::authorize('administrar', $alvo);
        }

        return $this->resultado($gestao->atualizar($alvo, $dados), $alvo);
    }

    public function ativar(Request $request, GestaoDeUsuarios $gestao, int $id): JsonResponse
    {
        return $this->mudarSituacao($request, $gestao, $id, true);
    }

    public function desativar(Request $request, GestaoDeUsuarios $gestao, int $id): JsonResponse
    {
        return $this->mudarSituacao($request, $gestao, $id, false);
    }

    private function mudarSituacao(Request $request, GestaoDeUsuarios $gestao, int $id, bool $ativo): JsonResponse
    {
        // Operador: 403 antes de qualquer busca, sem distinguir id existente de inexistente.
        Gate::authorize('viewAny', Usuario::class);
        $alvo = $this->buscar($request, $id);
        Gate::authorize('administrar', $alvo);

        return $this->resultado($gestao->mudarSituacao($alvo, $ativo), $alvo);
    }

    private function buscar(Request $request, int $id): Usuario
    {
        return Usuario::visivelPara($request->user())->findOrFail($id);
    }

    private function resultado(array $resultado, Usuario $alvo): JsonResponse
    {
        if (isset($resultado['erro'])) {
            return ErroApi::resposta(409, 'ultimo_admin', 'A organização ficaria sem nenhum admin ativo. Promova ou ative outro admin antes.');
        }

        return $this->resposta($alvo, 200);
    }

    private function resposta(Usuario $usuario, int $status): JsonResponse
    {
        $usuario = Usuario::with('organizacao:id,nome')->findOrFail($usuario->id);

        return response()->json(['usuario' => UsuarioJson::administrativo($usuario)], $status, [], JSON_UNESCAPED_UNICODE);
    }
}
