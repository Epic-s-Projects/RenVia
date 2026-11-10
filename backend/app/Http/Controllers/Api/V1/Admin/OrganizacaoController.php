<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\Admin\OrganizacaoRequest;
use App\Http\Requests\Api\V1\ListarPaginadoRequest;
use App\Http\Respostas\PaginacaoJson;
use App\Http\Respostas\Tempo;
use App\Models\Organizacao;
use App\Services\AdministracaoInicial;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * Organizações (Etapa 20). SÓ o superadmin (OrganizacaoPolicy): admin e operador recebem 403 em
 * todas, antes de qualquer busca (não distinguem id existente de inexistente).
 *
 * - GET   /api/v1/organizacoes              lista
 * - GET   /api/v1/organizacoes/{id}         detalhe
 * - POST  /api/v1/organizacoes              criar
 * - PATCH /api/v1/organizacoes/{id}         atualizar (parcial)
 * - POST  /api/v1/organizacoes/{id}/ativar  / desativar
 *
 * Desativar uma organização tira o acesso dos usuários dela na próxima requisição (GarantirAcessoAtivo,
 * Etapa 18). Lixeiras, dispositivos e o histórico continuam lá (sem DELETE, FKs RESTRICT). Desativar o
 * CADASTRO não dá ao superadmin nenhum acesso aos dados operacionais da organização (Etapa 24).
 *
 * Etapa 24: as respostas são INSTITUCIONAIS. Além do cadastro, só a situação administrativa e o
 * administrador inicial (nome, e-mail e situação da conta), de AdministracaoInicial. Nenhuma lixeira,
 * localização, dispositivo, leitura, alerta, coleta, contagem ou agregado operacional, nenhum operador
 * nem outro admin. Lista explícita de campos em json(), nunca toArray() nem relacionamentos.
 */
class OrganizacaoController extends Controller
{
    public function __construct(private readonly AdministracaoInicial $administracao) {}

    public function listar(ListarPaginadoRequest $request): JsonResponse
    {
        Gate::authorize('viewAny', Organizacao::class);

        $pagina = Organizacao::query()->orderBy('nome')->orderBy('id')
            ->paginate($request->porPagina(), ['*'], 'pagina', $request->pagina());

        $resumos = $this->administracao->resumos($pagina->pluck('id')->map(fn ($id) => (int) $id)->all());

        return response()->json([
            'organizacoes' => $pagina->getCollection()->map(fn (Organizacao $o) => self::json($o, $resumos->get($o->id)))->all(),
            'paginacao' => PaginacaoJson::de($pagina),
        ], 200, [], JSON_UNESCAPED_UNICODE);
    }

    public function mostrar(Request $request, int $id): JsonResponse
    {
        Gate::authorize('viewAny', Organizacao::class);

        return $this->resposta(Organizacao::findOrFail($id), 200);
    }

    public function criar(OrganizacaoRequest $request): JsonResponse
    {
        Gate::authorize('create', Organizacao::class);

        $organizacao = new Organizacao;
        $organizacao->forceFill($request->validated());
        $this->salvar($organizacao);

        return $this->resposta($organizacao, 201);
    }

    public function atualizar(OrganizacaoRequest $request, int $id): JsonResponse
    {
        Gate::authorize('viewAny', Organizacao::class);
        $organizacao = Organizacao::findOrFail($id);
        Gate::authorize('update', $organizacao);

        $organizacao->forceFill($request->validated());
        $this->salvar($organizacao);

        return $this->resposta($organizacao, 200);
    }

    public function ativar(Request $request, int $id): JsonResponse
    {
        return $this->mudarSituacao($id, true);
    }

    public function desativar(Request $request, int $id): JsonResponse
    {
        return $this->mudarSituacao($id, false);
    }

    private function mudarSituacao(int $id, bool $ativo): JsonResponse
    {
        Gate::authorize('viewAny', Organizacao::class);
        $organizacao = Organizacao::findOrFail($id);
        Gate::authorize('update', $organizacao);

        $organizacao->forceFill(['ativo' => $ativo])->save();

        return $this->resposta($organizacao, 200);
    }

    /** uq_organizacoes_cnpj, num savepoint (o 23505 não aborta a transação externa). */
    private function salvar(Organizacao $organizacao): void
    {
        try {
            DB::transaction(fn () => $organizacao->save());
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['cnpj' => ['Já existe uma organização com este cnpj.']]);
        }
    }

    private function resposta(Organizacao $organizacao, int $status): JsonResponse
    {
        $organizacao = $organizacao->fresh();

        return response()->json(
            ['organizacao' => self::json($organizacao, $this->administracao->resumos([$organizacao->id])->get($organizacao->id))],
            $status, [], JSON_UNESCAPED_UNICODE,
        );
    }

    /**
     * Lista explícita de campos. O CNPJ sai formatado, como está gravado.
     *
     * @param  array{situacao: string, administrador_inicial: ?array}  $administracao  AdministracaoInicial::resumos()
     */
    public static function json(Organizacao $o, array $administracao): array
    {
        return [
            'id' => $o->id,
            'nome' => $o->nome,
            'cnpj' => $o->cnpj,
            'tipo' => $o->tipo,
            'email' => $o->email,
            'telefone' => $o->telefone,
            'cidade' => $o->cidade,
            'estado' => $o->estado,
            'ativo' => $o->ativo,
            'criado_em' => Tempo::iso($o->getRawOriginal('created_at')),
            // Etapa 24: só o necessário ao fluxo institucional do administrador inicial.
            'administracao' => [
                'situacao' => $administracao['situacao'],
                'administrador_inicial' => $administracao['administrador_inicial'],
            ],
        ];
    }
}
