<?php 

namespace App\Http\Controllers;

use App\Models\Lixeira;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

class LixeiraController extends Controller
{
    public function listar(): JsonResponse
    {
        $lixeiras = Lixeira::query()->get();

        return response()->json($lixeiras);
    }

    public function cadastrar(Request $request): JsonResponse
    {
        $data = $this->validar($request, []);

        $lixeira = Lixeira::create($data);

        return response()->json($lixeira, 201);
    }

    public function exibir(Lixeira $lixeira): JsonResponse
    {
        return response()->json($lixeira);
    }

    public function atualizar(Request $request, Lixeira $lixeira): JsonResponse
    {
        $data = $this->validar($request, ['sometimes']);

        $lixeira->update($data);

        return response()->json($lixeira->refresh());
    }

    public function deletar(Lixeira $lixeira): Response
    {
        $lixeira->delete();

        return response()->noContent();
    }

    private function validar(Request $request, array $validacoesExtras): array {
        return $request->validate([
            "organizacao_id" => [
                ...$validacoesExtras,
                "required",
                "integer",
                "exists:organizacoes,id",
            ],
            "codigo" => [
                ...$validacoesExtras,
                "required",
                "string",
                "max:32",
                Rule::unique("lixeiras", "codigo")->where(
                    "organizacao_id",
                    $request->input("organizacao_id"),
                ),
            ],
            "descricao" => [...$validacoesExtras, "nullable", "string", "max:120"],
            "latitude" => [...$validacoesExtras, "required", "numeric", "between:-90,90"],
            "longitude" => [...$validacoesExtras, "required", "numeric", "between:-180,180"],
            "altura_util_mm" => [...$validacoesExtras, "required", "integer", "gt:0"],
            "zona_morta_mm" => [...$validacoesExtras, "required", "integer", "min:0"],
            "volume_util_l" => [...$validacoesExtras, "required", "numeric", "gt:0"],
            "limiar_atencao" => [...$validacoesExtras, "required", "numeric", "between:0,100"],
            "limiar_critico" => [...$validacoesExtras, "required", "numeric", "between:0,100"],
            "histerese_pct" => [...$validacoesExtras, "required", "numeric", "between:0,100"],
            "intervalo_envio_s" => [...$validacoesExtras, "required", "integer", "gt:0"],
            "ativo" => ["sometimes", "boolean"],
        ]);
    }
}