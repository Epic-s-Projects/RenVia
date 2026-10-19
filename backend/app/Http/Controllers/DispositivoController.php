<?php

namespace App\Http\Controllers;

use App\Models\Dispositivo;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Hash;

class DispositivoController extends Controller
{
    private const int TAMANHO_STRING_TOKEN = 64;
    
    public function listar(): JsonResponse
    {
        $dispositivos = Dispositivo::query()->get();

        return response()->json($dispositivos);
    }

    public function registrar(Request $request): JsonResponse
    {
        $data = $this->validar($request, []);
        
        $tokenHash = $this->gerarTokenHash();

        $dispositivo = Dispositivo::create([
            'token_hash' => $tokenHash,
            ...$data
        ]);
        
        return response()->json([
            'dispositivo' => $dispositivo,
            'token' => $tokenHash,
        ], 201);
    }

    public function exibir(Dispositivo $dispositivo): JsonResponse
    {
        return response()->json($dispositivo);
    }

    public function atualizar(
        Request $request,
        Dispositivo $dispositivo,
    ): JsonResponse {
        $data = $this->validar($request, ['sometimes']);

        $dispositivo->update($data);

        return response()->json($dispositivo->refresh());
    }

    public function deletar(Dispositivo $dispositivo): Response
    {
        $dispositivo->delete();

        return response()->noContent();
    }

    private function validar(Request $request, array $validacoesExtras): array {
        return $request->validate([
            'organizacao_id' => [
                ...$validacoesExtras,
                'required',
                'integer',
                'exists:organizacoes,id',
            ],
            'codigo' => [
                ...$validacoesExtras,
                'required',
                'string',
                'max:32',
                Rule::unique('dispositivos', 'codigo')
                    ->where(
                        'organizacao_id',
                        $request->input('organizacao_id'),
                    ),
            ],
            'tipo' => [
                ...$validacoesExtras,
                'required',
                Rule::in(['real', 'simulado']),
            ],
            'firmware' => [
                ...$validacoesExtras,
                'required',
                'string',
                'max:32',
            ],
            'ativo' => ['sometimes', 'boolean'],
        ]);
    }

    private function gerarTokenHash(): string {
        $token = Str::random(self::TAMANHO_STRING_TOKEN);
        return Hash::make($token);
    }
}