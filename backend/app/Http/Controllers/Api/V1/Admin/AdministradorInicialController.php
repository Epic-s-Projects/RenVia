<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Admin\AdministradorInicialRequest;
use App\Http\Respostas\ErroApi;
use App\Models\Organizacao;
use App\Services\AdministracaoInicial;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * Administrador INICIAL de uma organização (Etapa 24). SÓ o superadmin (OrganizacaoPolicy): admin e
 * operador recebem 403 antes de qualquer busca. Regras e concorrência: AdministracaoInicial.
 *
 * - POST  /api/v1/organizacoes/{id}/administrador-inicial         designar (201 + senha_temporaria)
 * - PATCH /api/v1/organizacoes/{id}/administrador-inicial         corrigir o e-mail antes da ativação
 * - POST  /api/v1/organizacoes/{id}/administrador-inicial/senha   reemitir a senha antes da ativação
 *
 * Depois da ativação (o administrador definiu a própria senha), as três respondem 409: a gestão das
 * contas passou à organização. Não existe rota do superadmin para editar, desativar ou redefinir a
 * senha de administradores já ativos.
 *
 * A resposta é a da organização (formato institucional, OrganizacaoController::json) + a senha
 * temporária quando houver, com Cache-Control: no-store. A senha não é devolvida em nenhuma outra rota.
 */
class AdministradorInicialController extends Controller
{
    private const ERROS = [
        'organizacao_inativa' => 'A organização está desativada. Ative-a antes de designar ou alterar o administrador inicial.',
        'administrador_ja_designado' => 'Esta organização já recebeu um administrador. A partir daí, a gestão das contas pertence aos administradores dela.',
        'administracao_ativada' => 'O administrador da organização já ativou a conta. A gestão das contas passou aos administradores da organização.',
        'sem_administrador_inicial' => 'Esta organização ainda não tem administrador inicial designado.',
    ];

    public function __construct(private readonly AdministracaoInicial $administracao) {}

    public function designar(AdministradorInicialRequest $request, int $id): JsonResponse
    {
        $organizacao = $this->buscar($id);

        $resultado = $this->administracao->designar($organizacao, $request->validated('name'), $request->validated('email'));

        return $this->responder($organizacao, $resultado, 201);
    }

    public function corrigirEmail(AdministradorInicialRequest $request, int $id): JsonResponse
    {
        $organizacao = $this->buscar($id);

        return $this->responder($organizacao, $this->administracao->corrigirEmail($organizacao, $request->validated('email')), 200);
    }

    public function reemitirSenha(Request $request, int $id): JsonResponse
    {
        $organizacao = $this->buscar($id);

        return $this->responder($organizacao, $this->administracao->reemitirSenha($organizacao), 200);
    }

    /** 403 antes da busca (não distingue id existente de inexistente), depois 404. */
    private function buscar(int $id): Organizacao
    {
        Gate::authorize('viewAny', Organizacao::class);
        $organizacao = Organizacao::findOrFail($id);
        Gate::authorize('update', $organizacao);

        return $organizacao;
    }

    private function responder(Organizacao $organizacao, array $resultado, int $status): JsonResponse
    {
        if (isset($resultado['erro'])) {
            return ErroApi::resposta(409, $resultado['erro'], self::ERROS[$resultado['erro']]);
        }

        $corpo = ['organizacao' => OrganizacaoController::json($organizacao->fresh(), $this->administracao->resumos([$organizacao->id])->get($organizacao->id))];

        if (! isset($resultado['senha_temporaria'])) {
            return response()->json($corpo, $status, [], JSON_UNESCAPED_UNICODE);
        }

        // Exibida UMA vez. no-store: nenhum cache (navegador, proxy) guarda a resposta com o segredo.
        return response()->json(
            $corpo + ['senha_temporaria' => $resultado['senha_temporaria']],
            $status,
            ['Cache-Control' => 'no-store, private'],
            JSON_UNESCAPED_UNICODE,
        );
    }
}
