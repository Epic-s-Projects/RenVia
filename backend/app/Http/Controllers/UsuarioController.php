<?php

namespace App\Http\Controllers;

use App\Models\Usuario;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

class UsuarioController extends Controller
{
    public function listar(): JsonResponse
    {
        $usuarios = Usuario::query()->get();

        return response()->json($usuarios);
    }

    public function registrar(Request $request): JsonResponse
    {
        $data = $this->validar($request, []);

        $usuario = Usuario::create($data);

        return response()->json($usuario, 201);
    }

    public function exibir(Usuario $usuario): JsonResponse
    {
        return response()->json($usuario);
    }

    public function atualizar(
        Request $request,
        Usuario $usuario,
    ): JsonResponse {
        $data = $this->validar($request, ['sometimes']);

        $usuario->update($data);

        return response()->json($usuario->refresh());
    }

    public function deletar(Usuario $usuario): Response
    {
        $usuario->delete();

        return response()->noContent();
    }

    private function validar(Request $request, array $validacoesExtras): array {        
        return $request->validate([
            'organizacao_id' => [
                'nullable',
                'integer',
                'exists:organizacoes,id',
            ],
            'name' => [
                ...$validacoesExtras,
                'required',
                'string',
                'max:120'
            ],
            'email' => [
                ...$validacoesExtras,
                'required',
                'email',
                'max:160',
                'unique:usuarios,email',
            ],
            'password' => [
                ...$validacoesExtras,
                'required',
                'string',
                'min:8',
                'max:255',
                'confirmed',
            ],
            'papel' => [
                ...$validacoesExtras,
                'required',
                Rule::in(['superadmin', 'admin', 'operador']),
            ],
            'tag_rfid_uid' => [
                ...$validacoesExtras,
                'nullable',
                'string',
                'max:32',
                'unique:usuarios,tag_rfid_uid',
            ],
            'ativo' => ['sometimes', 'boolean'],
        ]);
    }
}
