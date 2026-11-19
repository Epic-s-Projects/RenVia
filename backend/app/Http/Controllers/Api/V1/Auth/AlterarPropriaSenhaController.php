<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Auth\AlterarPropriaSenhaRequest;
use App\Services\GestaoDeUsuarios;
use Illuminate\Http\Response;

/**
 * PUT /api/v1/auth/senha: o usuário troca a PRÓPRIA senha (exige a atual).
 *
 * Também conclui o primeiro acesso, por compatibilidade (Etapa 24): a "senha atual" é a temporária
 * recebida de quem cadastrou (ou redefiniu) e a nova precisa ser diferente dela. Ao concluir,
 * senha_definida_em = agora e o middleware senha.definida libera o resto da API. A tela de primeiro
 * acesso usa PUT /auth/primeiro-acesso, que não pede a temporária de novo (Etapa 27). Numa troca
 * voluntária posterior, o timestamp é atualizado e a exigência de troca nunca volta.
 *
 * Esta rota fica FORA de senha.definida de propósito (com /auth/me e /auth/logout): é por ela que a
 * conta pendente sai do bloqueio.
 *
 * As OUTRAS sessões do usuário são encerradas pelo AuthenticateSession do Sanctum, que guarda o hash
 * da senha na sessão. A sessão atual continua: o hash novo é gravado nela ao fim desta requisição,
 * porque o objeto alterado aqui é o mesmo usuário do guard.
 */
class AlterarPropriaSenhaController extends Controller
{
    public function __invoke(AlterarPropriaSenhaRequest $request, GestaoDeUsuarios $gestao): Response
    {
        // Só a senha e o timestamp (forceFill no Service): nada do corpo vai para o Model em massa
        // (CLAUDE.md §14). O cast "hashed" do Usuario grava o hash, nunca o texto.
        $gestao->definirPropriaSenha($request->user(), $request->validated('password'));

        return response()->noContent();
    }
}
