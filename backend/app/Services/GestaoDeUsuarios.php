<?php

namespace App\Services;

use App\Models\Usuario;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Alterações de usuário que podem tirar o último admin ativo de uma organização (CLAUDE.md §8):
 * rebaixar admin → operador e desativar um admin.
 *
 * Regra: uma organização nunca fica sem pelo menos um admin ativo. Por que num Service com lock, e
 * não numa Policy ou num Form Request: dois admins rebaixando um ao outro AO MESMO TEMPO passariam
 * os dois pela checagem "há outro admin ativo?" antes de qualquer UPDATE. Aqui as linhas dos admins
 * ativos da organização são travadas (SELECT ... FOR UPDATE, em ordem de id para não haver deadlock)
 * antes de contar: a segunda transação espera a primeira e, no READ COMMITTED do PostgreSQL, relê as
 * linhas já atualizadas, então vê que não sobrou ninguém e recusa.
 *
 * LIMITAÇÃO DECLARADA: não há teste automatizado de concorrência real (o PHPUnit usa uma conexão só,
 * como nas Etapas 14 e 17). Os testes cobrem a regra SEQUENCIAL.
 */
class GestaoDeUsuarios
{
    /**
     * @param  array{name?: string, email?: string, papel?: string}  $dados  já validados
     * @return array{erro: string}|array{ok: true}
     */
    public function atualizar(Usuario $alvo, array $dados): array
    {
        return DB::transaction(function () use ($alvo, $dados): array {
            $alvo->refresh();
            $rebaixa = isset($dados['papel']) && $dados['papel'] !== 'admin' && $alvo->ehAdmin();

            if ($rebaixa && $alvo->ativo && $this->ehOUltimoAdminAtivo($alvo)) {
                return ['erro' => 'ultimo_admin'];
            }

            // Lista explícita de campos (nunca o corpo inteiro: papel e organizacao_id estão no
            // $fillable, CLAUDE.md §14). organizacao_id nunca muda.
            $alvo->forceFill(array_intersect_key($dados, array_flip(['name', 'email', 'papel'])));
            $this->salvar($alvo);

            return ['ok' => true];
        });
    }

    /** @return array{erro: string}|array{ok: true} */
    public function mudarSituacao(Usuario $alvo, bool $ativo): array
    {
        return DB::transaction(function () use ($alvo, $ativo): array {
            $alvo->refresh();

            if (! $ativo && $alvo->ehAdmin() && $alvo->ativo && $this->ehOUltimoAdminAtivo($alvo)) {
                return ['erro' => 'ultimo_admin'];
            }

            // A sessão do desativado cai na próxima requisição (GarantirAcessoAtivo, Etapa 18).
            $alvo->forceFill(['ativo' => $ativo])->save();

            return ['ok' => true];
        });
    }

    /** Trava os admins ativos da organização e confere se $alvo é o único. */
    private function ehOUltimoAdminAtivo(Usuario $alvo): bool
    {
        $ids = DB::table('usuarios')
            ->where('organizacao_id', $alvo->organizacao_id)
            ->where('papel', 'admin')
            ->where('ativo', true)
            ->orderBy('id')
            ->lockForUpdate()
            ->pluck('id')
            ->map(fn ($id) => (int) $id);

        return $ids->reject(fn (int $id) => $id === $alvo->id)->isEmpty();
    }

    /** uq_usuarios_email, num savepoint (o 23505 não aborta a transação externa). */
    public function salvar(Usuario $usuario): void
    {
        try {
            DB::transaction(fn () => $usuario->save());
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['email' => ['Já existe um usuário com este email.']]);
        }
    }
}
