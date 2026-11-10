<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Admin\UsuarioController;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\RedefinirSenhaRequest;
use App\Models\Usuario;
use App\Services\GestaoDeUsuarios;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

/**
 * PUT /api/v1/usuarios/{id}/senha: redefinição ADMINISTRATIVA de senha (CLAUDE.md §8 e §9).
 * Sem e-mail, sem link.
 *
 * Etapa 24: o admin NÃO escolhe a senha. O Laravel gera uma senha temporária, substitui o hash e
 * devolve a conta ao primeiro acesso (senha_definida_em = NULL). A senha sai UMA vez, nesta resposta
 * (200, senha_temporaria, Cache-Control: no-store); o admin a entrega ao usuário, que define a dele
 * no próximo acesso antes de usar o sistema. As sessões abertas do alvo são encerradas pelo
 * AuthenticateSession na próxima requisição delas.
 *
 * Duas camadas, nesta ordem (o superadmin nem chega aqui: papel.organizacional → 403):
 * 1. scope visivelPara: usuário de outra organização (ou inexistente) = 404, a mesma resposta nos
 *    dois casos, para não revelar que o id existe;
 * 2. UsuarioPolicy::redefinirSenha: quem pode redefinir a senha de quem (403).
 * Sem route-model binding de propósito: o binding buscaria o usuário sem o scope.
 */
class RedefinirSenhaController extends Controller
{
    public function __invoke(RedefinirSenhaRequest $request, GestaoDeUsuarios $gestao, int $id): JsonResponse
    {
        $alvo = Usuario::visivelPara($request->user())->findOrFail($id);

        Gate::authorize('redefinirSenha', $alvo);

        $senha = $gestao->redefinirComSenhaTemporaria($alvo);

        return UsuarioController::comSenhaTemporaria($alvo, $senha, 200);
    }
}
