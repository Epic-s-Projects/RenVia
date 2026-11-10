<?php

namespace App\Console\Commands;

use App\Models\Organizacao;
use App\Models\Usuario;
use App\Services\GestaoDeUsuarios;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Recuperação EXCEPCIONAL do acesso administrativo de uma organização (Etapa 24, caso B).
 *
 * Para quando nenhum administrador legítimo consegue entrar (o último perdeu a senha, e não há
 * recuperação por e-mail nem o superadmin pode redefinir). Não existe rota de API para isto: o
 * comando é executado por quem administra o SERVIDOR, que já tem acesso ao banco. Não abre privilégio
 * novo e não dá ao superadmin nenhuma permissão permanente sobre as contas da organização.
 *
 * O que faz, sobre um administrador JÁ EXISTENTE daquela organização (nunca cria conta):
 * - gera uma senha temporária forte (SenhaTemporaria), grava só o hash e senha_definida_em = NULL
 *   (troca obrigatória no próximo acesso); as sessões antigas da conta caem (AuthenticateSession);
 * - mostra a senha UMA vez no terminal. Ela NÃO é gravada em arquivo (nem em storage/app/private),
 *   log, cache ou banco em texto claro;
 * - registra a operação no log (warning, "renvia.recuperacao_admin") com organização, conta, motivo e
 *   instante, SEM a senha.
 *
 * Travas:
 * - exige --motivo (texto, registrado) e confirmação explícita (pergunta interativa, ou --confirmar
 *   em modo não interativo);
 * - a conta precisa ser papel = admin DAQUELA organização (o id e o e-mail têm de concordar);
 * - conta desativada NÃO é reativada automaticamente: só com --reativar, explícito;
 * - organização desativada é recusada (reative o cadastro antes, pelo fluxo institucional).
 * A regra do último admin ativo não é afetada: nada é rebaixado nem desativado.
 *
 * Limitações de confiança (documentadas, aceitas no MVP): verificar QUEM pede a recuperação é um
 * procedimento fora do sistema; quem roda o comando conhece a senha temporária até a primeira troca;
 * o log em arquivo registra, mas não é à prova de adulteração por quem administra o servidor.
 */
class RecuperarAcessoAdmin extends Command
{
    protected $signature = 'renvia:recuperar-acesso-admin
        {organizacao : Id da organização}
        {email : E-mail do administrador EXISTENTE dessa organização}
        {--motivo= : Por que a recuperação é necessária (obrigatório, vai para o log)}
        {--reativar : Reativa a conta se ela estiver desativada (sem isto, conta desativada é recusada)}
        {--confirmar : Confirma sem perguntar (necessário em modo não interativo)}';

    protected $description = 'Recuperação excepcional: nova senha temporária para um administrador existente de uma organização';

    private const MOTIVO_MINIMO = 10;

    public function handle(GestaoDeUsuarios $gestao): int
    {
        $motivo = trim((string) $this->option('motivo'));
        if (mb_strlen($motivo) < self::MOTIVO_MINIMO) {
            $this->error('Informe --motivo com pelo menos '.self::MOTIVO_MINIMO.' caracteres (ele é registrado no log).');

            return self::FAILURE;
        }

        $organizacao = Organizacao::find((int) $this->argument('organizacao'));
        if ($organizacao === null) {
            $this->error('Organização não encontrada.');

            return self::FAILURE;
        }
        if (! $organizacao->ativo) {
            $this->error("A organização \"{$organizacao->nome}\" está desativada. Reative o cadastro antes da recuperação.");

            return self::FAILURE;
        }

        $admin = Usuario::where('email', (string) $this->argument('email'))->first();
        if ($admin === null || (int) $admin->organizacao_id !== (int) $organizacao->id || ! $admin->ehAdmin()) {
            // Mensagem única: não confirma se o e-mail existe em outra organização ou com outro papel.
            $this->error('Não há administrador com esse e-mail nessa organização. A recuperação nunca cria contas.');

            return self::FAILURE;
        }

        $reativar = (bool) $this->option('reativar');
        if (! $admin->ativo && ! $reativar) {
            $this->error('A conta está desativada. Para reativá-la junto com a recuperação, repita com --reativar.');

            return self::FAILURE;
        }

        $this->warn('RECUPERAÇÃO EXCEPCIONAL DE ACESSO ADMINISTRATIVO');
        $this->line("Organização: {$organizacao->nome} (id {$organizacao->id})");
        $this->line("Administrador: {$admin->name} <{$admin->email}> (id {$admin->id})".($admin->ativo ? '' : ' — DESATIVADO, será reativado'));
        $this->line("Motivo: {$motivo}");
        $this->line('A senha atual deixa de valer e as sessões abertas dessa conta são encerradas.');

        if (! $this->option('confirmar') && ! $this->confirm('Confirma a recuperação?', false)) {
            $this->error('Cancelado: nada foi alterado.');

            return self::FAILURE;
        }

        $senha = DB::transaction(function () use ($gestao, $organizacao, $admin, $reativar): string {
            DB::table('organizacoes')->where('id', $organizacao->id)->lockForUpdate()->first();
            $alvo = Usuario::whereKey($admin->id)->lockForUpdate()->firstOrFail();

            if ($reativar && ! $alvo->ativo) {
                $alvo->forceFill(['ativo' => true])->save();
            }

            return $gestao->redefinirComSenhaTemporaria($alvo);
        });

        // Registro da operação, SEM a senha.
        Log::warning('renvia.recuperacao_admin', [
            'organizacao_id' => $organizacao->id,
            'usuario_id' => $admin->id,
            'email' => $admin->email,
            'motivo' => $motivo,
            'reativada' => $reativar && ! $admin->ativo,
            'executado_em' => now('UTC')->toIso8601ZuluString(),
            'origem' => 'artisan renvia:recuperar-acesso-admin',
        ]);

        $this->newLine();
        $this->info('Senha temporária (mostrada UMA vez; não fica gravada em lugar nenhum):');
        $this->line("  {$senha}");
        $this->newLine();
        $this->line('Entregue-a ao administrador por um canal confiável. Ele vai criar a senha pessoal no próximo acesso.');

        return self::SUCCESS;
    }
}
