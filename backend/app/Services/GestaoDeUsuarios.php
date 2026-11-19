<?php

namespace App\Services;

use App\Models\Usuario;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Alterações de usuário que podem tirar o último admin ativo de uma organização (CLAUDE.md §8):
 * rebaixar admin → operador e desativar um admin. Desde a Etapa 24, também o fluxo de senha: criar com
 * senha temporária, redefinir com senha temporária e o próprio usuário definir a dele.
 *
 * Etapa 24: sem o superadmin, o ator de toda mudança é um admin ativo da própria organização, que não
 * age sobre si mesmo. Em sequência, então, o alvo nunca é o último admin ativo; a regra abaixo segura
 * a CORRIDA (dois admins rebaixando ou desativando um ao outro ao mesmo tempo).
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

    /**
     * Cria uma conta POR OUTRA PESSOA (Etapa 24): o admin criando admin ou operador da própria
     * organização, ou o superadmin designando o administrador inicial (AdministracaoInicial).
     *
     * A senha é gerada aqui (SenhaTemporaria), nunca escolhida por quem cadastra; só o hash é gravado
     * (cast "hashed"). senha_definida_em fica NULL: o novo usuário define a própria senha no primeiro
     * acesso. O texto claro é devolvido UMA vez, para a resposta da operação que o gerou.
     *
     * @param  array{organizacao_id: int, name: string, email: string, papel: string}  $dados  já validados
     * @return array{usuario: Usuario, senha_temporaria: string}
     */
    public function criarComSenhaTemporaria(array $dados): array
    {
        $senha = SenhaTemporaria::gerar();

        $usuario = new Usuario;
        // Lista explícita de campos (nunca o corpo inteiro, CLAUDE.md §14).
        $usuario->forceFill([
            'organizacao_id' => $dados['organizacao_id'],
            'name' => $dados['name'],
            'email' => $dados['email'],
            'papel' => $dados['papel'],
            'password' => $senha,
            'senha_definida_em' => null,
        ]);
        $this->salvar($usuario);

        return ['usuario' => $usuario, 'senha_temporaria' => $senha];
    }

    /**
     * Redefinição por OUTRA PESSOA (Etapa 24): nova senha temporária, hash antigo substituído e a conta
     * de volta ao primeiro acesso (senha_definida_em = NULL).
     *
     * As sessões abertas do alvo caem na próxima requisição delas: o AuthenticateSession do Sanctum
     * guarda o hash da senha na sessão e encerra a que não confere (provado em RedefinirSenhaTest).
     *
     * @return string a senha temporária, em texto claro, para a resposta que a gerou
     */
    public function redefinirComSenhaTemporaria(Usuario $alvo): string
    {
        $senha = SenhaTemporaria::gerar();

        $alvo->forceFill(['password' => $senha, 'senha_definida_em' => null])->save();

        return $senha;
    }

    /**
     * O PRÓPRIO usuário definiu a senha (PUT /auth/senha, Etapa 24; o primeiro acesso de
     * PUT /auth/primeiro-acesso passa por concluirPrimeiroAcesso): primeiro acesso concluído, ou troca
     * voluntária. senha_definida_em = agora; nunca reativa a exigência de troca.
     */
    public function definirPropriaSenha(Usuario $usuario, string $senha): void
    {
        $usuario->forceFill(['password' => $senha, 'senha_definida_em' => CarbonImmutable::now('UTC')])->save();
    }

    /**
     * PRIMEIRO ACESSO (Etapa 27): o titular, já autenticado pela senha temporária no login, define a
     * senha pessoal SEM digitar a temporária de novo. Devolve false se a conta NÃO está mais pendente.
     *
     * A condição "ainda pendente" é conferida de novo NO BANCO, com a linha travada (FOR UPDATE), e não
     * no objeto em memória: duas requisições simultâneas da mesma conta (duas abas) não podem as duas
     * "concluir" o primeiro acesso, e a segunda recebe false. Quem grava é o MESMO objeto do guard (como
     * em definirPropriaSenha), para o AuthenticateSession reconhecer o hash novo e a sessão atual
     * continuar válida.
     */
    public function concluirPrimeiroAcesso(Usuario $usuario, string $senha): bool
    {
        return DB::transaction(function () use ($usuario, $senha): bool {
            $linha = DB::table('usuarios')->where('id', $usuario->getKey())->lockForUpdate()->first(['senha_definida_em']);

            if ($linha === null || $linha->senha_definida_em !== null) {
                return false;
            }

            $this->definirPropriaSenha($usuario, $senha);

            return true;
        });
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
