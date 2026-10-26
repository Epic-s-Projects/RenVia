<?php

namespace App\Http\Controllers;

use App\Models\Organizacao;
use Illuminate\Http\Response;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OrganizacaoController extends Controller
{
    public function listar(): JsonResponse
    {
        $organizacoes = Organizacao::query()->get();

        return response()->json($organizacoes);
    }

    public function registrar(Request $request): JsonResponse
    {
        $dados = $this->validar($request, []);

        $organizacao = Organizacao::create($dados);

        return response()->json($organizacao, 201);
    }

    public function exibir(Organizacao $organizacao): JsonResponse
    {
        return response()->json($organizacao);
    }

    public function atualizar(
        Request $request,
        Organizacao $organizacao,
    ): JsonResponse {
        $dados = $this->validar($request, ['sometimes']);

        $organizacao->update($dados);

        return response()->json($organizacao->refresh());
    }

    public function deletar(Organizacao $organizacao): Response
    {
        $organizacao->delete();

        return response()->noContent();
    }

    private function validar(Request $request, array $outrasValidacoes): array {
        return $request->validate([
            'nome' => [...$outrasValidacoes, 'required', 'string', 'max:255'],
            'cnpj' => [...$outrasValidacoes, 'required', 'string', 'max:18', 'unique:organizacoes,cnpj'],
            'tipo' => [...$outrasValidacoes, 'required', 'string'],
            'email' => [...$outrasValidacoes, 'required', 'email', 'max:255'],
            'telefone' => [...$outrasValidacoes, 'nullable', 'string', 'max:20'],
            'cidade' => [...$outrasValidacoes, 'required', 'string', 'max:255'],
            'estado' => [...$outrasValidacoes, 'required', 'string', 'size:2'],
            'ativo' => ['sometimes', 'boolean']
        ]);
    }
}