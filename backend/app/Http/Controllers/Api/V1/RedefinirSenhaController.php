<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\RedefinirSenhaRequest;
use App\Models\Usuario;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

/**
 * PUT /api/v1/usuarios/{id}/senha: redefinição ADMINISTRATIVA de senha (CLAUDE.md §8 e §9).
 * Sem e-mail, sem link: o admin define a senha nova e a comunica ao usuário por fora.
 *
 * Duas camadas, nesta ordem:
 * 1. scope visivelPara: usuário de outra organização (ou inexistente) = 404, a mesma resposta nos
 *    dois casos, para não revelar que o id existe;
 * 2. UsuarioPolicy::redefinirSenha: quem pode redefinir a senha de quem (403).
 * Sem route-model binding de propósito: o binding buscaria o usuário sem o scope.
 */
class RedefinirSenhaController extends Controller
{
    public function __invoke(RedefinirSenhaRequest $request, int $id): Response
    {
        $alvo = Usuario::visivelPara($request->user())->findOrFail($id);

        Gate::authorize('redefinirSenha', $alvo);

        // Só a senha (forceFill), nunca o corpo em massa (CLAUDE.md §14). As sessões abertas do
        // alvo são encerradas pelo AuthenticateSession na próxima requisição delas.
        $alvo->forceFill(['password' => $request->validated('password')])->save();

        return response()->noContent();
    }
}
