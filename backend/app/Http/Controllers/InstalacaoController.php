<?php

namespace App\Http\Controllers;

use App\Models\Dispositivo;
use App\Models\Instalacao;
use App\Models\Lixeira;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use NaoZero;

use function Illuminate\Support\now;

class InstalacaoController extends Controller
{
    public function listar(): JsonResponse
    {
        $instalacoes = Instalacao::with(["dispositivo", "lixeira"])->paginate(
            15,
        );

        return response()->json($instalacoes);
    }

    public function iniciar(Request $request): JsonResponse
    {
        $dados = $request->validate([
            "dispositivo_id" => [
                "required",
                "integer",
                "exists:dispositivos,id",
            ],
            "lixeira_id" => ["required", "integer", "exists:lixeiras,id"],
            "peso_offset" => ["nullable", "integer"],
            "peso_escala" => ["nullable", "numeric", new NaoZero()],
            "observacao" => ["sometimes", "string"],
        ]);

        $dados = [...$dados, "iniciada_em" => now()];

        $dispositivo = Dispositivo::findOrFail($dados["dispositivo_id"]);

        $lixeira = Lixeira::findOrFail($dados["lixeira_id"]);

        if ($dispositivo->organizacao_id !== $lixeira->organizacao_id) {
            throw ValidationException::withMessages([
                "lixeira_id" =>
                    "O dispositivo e a lixeira devem pertencer à mesma organização.",
            ]);
        }

        if (
            Instalacao::ativa()
                ->where(function ($query) use ($dados) {
                    $query
                        ->where("dispositivo_id", $dados["dispositivo_id"])
                        ->orWhere("lixeira_id", $dados["lixeira_id"]);
                })
                ->exists()
        ) {
            throw ValidationException::withMessages([
                "dispositivo_id" =>
                    "O dispositivo ou a lixeira já possui uma instalação ativa.",
            ]);
        }

        $instalacao = Instalacao::create($dados);

        return response()->json(
            $instalacao->load(["dispositivo", "lixeira"]),
            201,
        );
    }

    public function exibir(Instalacao $instalacao): JsonResponse
    {
        return response()->json(
            $instalacao->load([
                "dispositivo",
                "lixeira",
                "leituras",
                "eventos",
            ]),
        );
    }

    public function atualizar(
        Request $request,
        Instalacao $instalacao,
    ): JsonResponse {
        $dados = $request->validate([
            "peso_offset" => ["sometimes", "nullable", "integer"],
            "peso_escala" => [
                "sometimes",
                "nullable",
                "numeric",
                new NaoZero(),
            ],
            "observacao" => ["sometimes", "string"],
        ]);

        if ($instalacao->encerrada_em !== null) {
            throw ValidationException::withMessages([
                "instalacao" =>
                    "Uma instalação encerrada não pode ser alterada.",
            ]);
        }

        $instalacao->update($dados);

        return response()->json($instalacao->refresh());
    }

    public function encerrar(Instalacao $instalacao): JsonResponse
    {
        if ($instalacao->encerrada_em !== null) {
            throw ValidationException::withMessages([
                "instalacao" => "Esta instalação já foi encerrada.",
            ]);
        }

        $instalacao->update([
            "encerrada_em" => now(),
        ]);

        return response()->json($instalacao->refresh());
    }
}
