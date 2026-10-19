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
        $data = $request->validate([
            'nome' => ['required', 'string', 'max:255'],
            'cnpj' => ['required', 'string', 'max:18', 'unique:organizacoes,cnpj'],
            'tipo' => ['required', 'string'],
            'email' => ['required', 'email', 'max:255'],
            'telefone' => ['nullable', 'string', 'max:20'],
            'cidade' => ['required', 'string', 'max:255'],
            'estado' => ['required', 'string', 'size:2'],
            'ativo' => ['sometimes', 'boolean'],
        ]);

        $organizacao = Organizacao::create($data);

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
        $data = $request->validate([
            'nome' => ['sometimes', 'required', 'string', 'max:255'],
            'cnpj' => [
                'sometimes',
                'required',
                'string',
                'max:18',
                'unique:organizacoes,cnpj,' . $organizacao->getKey(),
            ],
            'tipo' => ['sometimes', 'required', 'string'],
            'email' => ['sometimes', 'required', 'email', 'max:255'],
            'telefone' => ['sometimes', 'nullable', 'string', 'max:20'],
            'cidade' => ['sometimes', 'required', 'string', 'max:255'],
            'estado' => ['sometimes', 'required', 'string', 'size:2'],
            'ativo' => ['sometimes', 'boolean'],
        ]);

        $organizacao->update($data);

        return response()->json($organizacao->refresh());
    }

    public function deletar(Organizacao $organizacao): Response
    {
        $organizacao->delete();

        return response()->noContent();
    }
}