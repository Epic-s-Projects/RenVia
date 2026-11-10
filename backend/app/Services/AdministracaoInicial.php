<?php

namespace App\Services;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * O administrador INICIAL de uma organização (Etapa 24): o único ato do superadmin sobre contas.
 *
 * Regra central: o superadmin cadastra a organização e designa o primeiro administrador. A partir da
 * ATIVAÇÃO (o administrador definiu a própria senha), a gestão interna pertence aos administradores
 * da organização, e o superadmin perde de vez estas permissões.
 *
 * Situação administrativa da organização (derivada, sem coluna):
 * - sem_administrador: nenhuma linha papel = 'admin' na organização (em qualquer situação);
 * - aguardando_primeiro_acesso: há admin, mas NENHUM admin da organização tem senha_definida_em;
 * - ativa: algum admin da organização já definiu a própria senha.
 *
 * Por que essas condições bastam (e não "nenhum admin ATIVO", que abriria uma brecha):
 * - designar exige que a organização NUNCA tenha recebido admin. Não há DELETE, e a regra do último
 *   admin ativo impede que a última linha de admin suma por rebaixamento; então "não existe linha
 *   admin" equivale a "nunca recebeu". Uma conta pendente de primeiro acesso já conta como designada;
 * - "ativa" não volta atrás: o ator de qualquer mudança de conta é um admin ativo COM senha definida
 *   (o pendente é barrado por senha.definida), e ninguém altera a si mesmo. Depois da primeira
 *   ativação sempre resta ao menos um admin com senha definida, e reemitir/corrigir nunca mais é
 *   permitido ao superadmin.
 * - contas anteriores à Etapa 24 receberam senha_definida_em = created_at: as organizações que já
 *   operavam nascem "ativa".
 *
 * Concorrência: toda operação trava a linha da ORGANIZAÇÃO (SELECT ... FOR UPDATE) antes de conferir.
 * Duas designações simultâneas: a segunda espera a primeira e, relendo, vê o admin criado → 409.
 *
 * Exposição mínima: o resumo traz SÓ nome, e-mail e situação da conta do administrador inicial (o
 * admin de menor id). Nenhum operador, nenhum outro admin, nenhum dado operacional ou agregado.
 */
class AdministracaoInicial
{
    public const SEM_ADMINISTRADOR = 'sem_administrador';

    public const AGUARDANDO_PRIMEIRO_ACESSO = 'aguardando_primeiro_acesso';

    public const ATIVA = 'ativa';

    public function __construct(private readonly GestaoDeUsuarios $gestao) {}

    /**
     * Resumo institucional das organizações informadas, em 2 consultas (qualquer quantidade).
     *
     * @param  list<int>  $organizacaoIds
     * @return Collection<int, array{situacao: string, administrador_inicial: ?array{name: string, email: string, ativo: bool, senha_pendente: bool}}>
     */
    public function resumos(array $organizacaoIds): Collection
    {
        if ($organizacaoIds === []) {
            return collect();
        }

        // O administrador inicial: o admin de MENOR id de cada organização (DISTINCT ON + ORDER BY).
        $iniciais = DB::table('usuarios')
            ->selectRaw('DISTINCT ON (organizacao_id) organizacao_id, name, email, ativo, senha_definida_em')
            ->whereIn('organizacao_id', $organizacaoIds)
            ->where('papel', 'admin')
            ->orderBy('organizacao_id')
            ->orderBy('id')
            ->get()
            ->keyBy(fn (object $linha) => (int) $linha->organizacao_id);

        $ativadas = $this->ativadas($organizacaoIds);

        return collect($organizacaoIds)->mapWithKeys(function (int $id) use ($iniciais, $ativadas) {
            $inicial = $iniciais->get($id);

            return [$id => [
                'situacao' => match (true) {
                    $ativadas->contains($id) => self::ATIVA,
                    $inicial !== null => self::AGUARDANDO_PRIMEIRO_ACESSO,
                    default => self::SEM_ADMINISTRADOR,
                },
                'administrador_inicial' => $inicial === null ? null : [
                    'name' => $inicial->name,
                    'email' => $inicial->email,
                    'ativo' => (bool) $inicial->ativo,
                    'senha_pendente' => $inicial->senha_definida_em === null,
                ],
            ]];
        });
    }

    /**
     * Designa o primeiro administrador. Só numa organização ATIVA que nunca recebeu admin.
     * Senha temporária gerada pelo Laravel (devolvida uma vez); conta pendente de primeiro acesso.
     *
     * @return array{erro: string}|array{senha_temporaria: string}
     */
    public function designar(Organizacao $organizacao, string $nome, string $email): array
    {
        return DB::transaction(function () use ($organizacao, $nome, $email): array {
            if (! $this->travarAtiva($organizacao)) {
                return ['erro' => 'organizacao_inativa'];
            }

            if (DB::table('usuarios')->where('organizacao_id', $organizacao->id)->where('papel', 'admin')->exists()) {
                return ['erro' => 'administrador_ja_designado'];
            }

            // E-mail repetido: 422 pelo GestaoDeUsuarios::salvar (uq_usuarios_email, num savepoint).
            $criado = $this->gestao->criarComSenhaTemporaria([
                'organizacao_id' => $organizacao->id,
                'name' => $nome,
                'email' => $email,
                'papel' => 'admin',
            ]);

            return ['senha_temporaria' => $criado['senha_temporaria']];
        });
    }

    /**
     * Caso A da recuperação: a senha temporária se perdeu ANTES do primeiro acesso. Gera outra (a
     * anterior deixa de valer). Só enquanto a organização está aguardando o primeiro acesso.
     *
     * @return array{erro: string}|array{senha_temporaria: string}
     */
    public function reemitirSenha(Organizacao $organizacao): array
    {
        return DB::transaction(function () use ($organizacao): array {
            $inicial = $this->inicialAindaNaoAtivado($organizacao, $erro);
            if ($inicial === null) {
                return ['erro' => $erro];
            }

            return ['senha_temporaria' => $this->gestao->redefinirComSenhaTemporaria($inicial)];
        });
    }

    /**
     * Corrige o e-mail do administrador inicial (digitado errado), só antes da ativação.
     *
     * @return array{erro: string}|array{ok: true}
     */
    public function corrigirEmail(Organizacao $organizacao, string $email): array
    {
        return DB::transaction(function () use ($organizacao, $email): array {
            $inicial = $this->inicialAindaNaoAtivado($organizacao, $erro);
            if ($inicial === null) {
                return ['erro' => $erro];
            }

            $inicial->forceFill(['email' => $email]);
            $this->gestao->salvar($inicial);

            return ['ok' => true];
        });
    }

    /**
     * Trava a organização e devolve o administrador inicial, travado, se o superadmin ainda pode agir
     * sobre ele. Senão, null e o código do erro em $erro.
     */
    private function inicialAindaNaoAtivado(Organizacao $organizacao, ?string &$erro): ?Usuario
    {
        if (! $this->travarAtiva($organizacao)) {
            $erro = 'organizacao_inativa';

            return null;
        }

        $admins = DB::table('usuarios')->where('organizacao_id', $organizacao->id)->where('papel', 'admin');

        if ((clone $admins)->whereNotNull('senha_definida_em')->exists()) {
            $erro = 'administracao_ativada';

            return null;
        }

        $inicial = Usuario::whereKey((clone $admins)->orderBy('id')->value('id'))->lockForUpdate()->first();
        if ($inicial === null) {
            $erro = 'sem_administrador_inicial';
        }

        return $inicial;
    }

    /** SELECT ... FOR UPDATE na organização; true se ela está ativa. */
    private function travarAtiva(Organizacao $organizacao): bool
    {
        return (bool) DB::table('organizacoes')->where('id', $organizacao->id)->lockForUpdate()->value('ativo');
    }

    /** @param list<int> $organizacaoIds */
    private function ativadas(array $organizacaoIds): Collection
    {
        return DB::table('usuarios')
            ->whereIn('organizacao_id', $organizacaoIds)
            ->where('papel', 'admin')
            ->whereNotNull('senha_definida_em')
            ->distinct()
            ->pluck('organizacao_id')
            ->map(fn ($id) => (int) $id);
    }
}
