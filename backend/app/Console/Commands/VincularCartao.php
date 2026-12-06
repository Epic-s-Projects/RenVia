<?php

namespace App\Console\Commands;

use App\Models\Usuario;
use App\Services\CartaoRfid;
use Illuminate\Console\Command;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Vincula um cartão RFID (UID) a um usuário EXISTENTE, para a coleta por RFID (Etapa 41).
 *
 * Não existe rota nem tela para isto (decisão da etapa): o vínculo é feito por quem administra o
 * servidor, que já tem acesso ao banco. O comando nunca cria conta e nunca escolhe usuário: quem e
 * qual cartão são argumentos explícitos.
 *
 * SIMULAÇÃO POR PADRÃO: sem --gravar, o comando só valida e mostra o que faria; nada é alterado.
 * Para gravar: --gravar mais confirmação interativa (ou --confirmar, em modo não interativo).
 *
 * Validações (todas antes de gravar, e de novo sob lock na gravação):
 * - o usuário existe, é admin ou operador, está ativo e a organização dele também (superadmin não tem
 *   cartão: chk_usuarios_superadmin_sem_rfid);
 * - o UID tem formato válido (CartaoRfid) e é normalizado para maiúsculas;
 * - o UID não pertence a OUTRO usuário da mesma organização (uq_usuarios_org_rfid). O mesmo UID em
 *   outra organização não conflita, e nunca é consultado nem revelado.
 * Se o usuário já tem outro cartão, o comando avisa que ele será SUBSTITUÍDO (o antigo deixa de valer).
 *
 * O que o comando NÃO faz: não grava o UID em log (só quem e quando), não toca em coletas, eventos nem
 * leituras. O UID não é segredo nem prova de identidade (CartaoRfid): é um número de série copiável.
 */
class VincularCartao extends Command
{
    protected $signature = 'renvia:vincular-cartao
        {usuario : Id do usuário EXISTENTE (admin ou operador) que receberá o cartão}
        {uid : UID do cartão, em hexadecimal sem separadores (8, 14 ou 20 caracteres), como o monitor serial mostra}
        {--gravar : Grava o vínculo (sem esta opção o comando só simula e nada é alterado)}
        {--confirmar : Confirma sem perguntar (necessário com --gravar em modo não interativo)}';

    protected $description = 'Vincula um cartão RFID a um usuário existente (simulação por padrão; use --gravar para gravar)';

    public function handle(): int
    {
        $uid = CartaoRfid::normalizar((string) $this->argument('uid'));
        if ($uid === null) {
            $this->error('UID inválido. Use hexadecimal sem separadores com 8, 14 ou 20 caracteres (4, 7 ou 10 bytes), como 769F8C06.');

            return self::FAILURE;
        }

        $idInformado = (string) $this->argument('usuario');
        $usuario = ctype_digit($idInformado) ? Usuario::with('organizacao')->find((int) $idInformado) : null;
        if ($usuario === null) {
            $this->error('Usuário não encontrado.');

            return self::FAILURE;
        }

        if ($motivo = $this->motivoDeRecusa($usuario)) {
            $this->error($motivo);

            return self::FAILURE;
        }

        $conflito = $this->donoDoCartao($usuario, $uid);
        if ($conflito !== null && (int) $conflito !== (int) $usuario->id) {
            $this->error("Este UID já está vinculado a outro usuário da mesma organização (id {$conflito}). Nada foi alterado.");

            return self::FAILURE;
        }

        $jaVinculado = $usuario->tag_rfid_uid === $uid;
        $substitui = $usuario->tag_rfid_uid !== null && ! $jaVinculado;

        $gravar = (bool) $this->option('gravar');
        $this->warn($gravar ? 'VÍNCULO DE CARTÃO RFID' : 'SIMULAÇÃO (nada será alterado; repita com --gravar para gravar)');
        $this->line("Usuário: {$usuario->name} (id {$usuario->id}, {$usuario->papel})");
        $this->line("Organização: {$usuario->organizacao->nome} (id {$usuario->organizacao_id})");
        $this->line("Cartão (UID): {$uid}");
        $this->line($jaVinculado
            ? 'Situação: este cartão JÁ está vinculado a este usuário; nada mudaria.'
            : ($substitui ? 'Situação: o usuário já tem OUTRO cartão; ele seria SUBSTITUÍDO e o antigo deixaria de valer.' : 'Situação: o usuário não tem cartão; este seria vinculado.'));
        $this->line('Lembrete: o UID é um número de série copiável, não uma senha. Ele só localiza o cadastro; a coleta ainda exige o dispositivo autenticado da mesma organização.');

        if (! $gravar) {
            $this->info('Simulação concluída: nenhuma alteração foi feita.');

            return self::SUCCESS;
        }

        if ($jaVinculado) {
            $this->info('Nada a fazer.');

            return self::SUCCESS;
        }

        if (! $this->option('confirmar') && ! $this->confirm('Confirma o vínculo?', false)) {
            $this->error('Cancelado: nada foi alterado.');

            return self::FAILURE;
        }

        try {
            $erro = DB::transaction(function () use ($usuario, $uid): ?string {
                // Revalida sob lock: entre a simulação e a gravação o cenário pode ter mudado.
                $alvo = Usuario::with('organizacao')->whereKey($usuario->id)->lockForUpdate()->firstOrFail();

                if ($motivo = $this->motivoDeRecusa($alvo)) {
                    return $motivo;
                }

                $dono = $this->donoDoCartao($alvo, $uid);
                if ($dono !== null && (int) $dono !== (int) $alvo->id) {
                    return "Este UID já está vinculado a outro usuário da mesma organização (id {$dono}). Nada foi alterado.";
                }

                $alvo->forceFill(['tag_rfid_uid' => $uid])->save();

                return null;
            });
        } catch (UniqueConstraintViolationException) {
            // Corrida com outro vínculo do mesmo UID: o índice único é a última barreira.
            $erro = 'Este UID acabou de ser vinculado a outro usuário da mesma organização. Nada foi alterado.';
        }

        if ($erro !== null) {
            $this->error($erro);

            return self::FAILURE;
        }

        // Registro da operação, SEM o UID.
        Log::warning('renvia.vinculo_cartao', [
            'organizacao_id' => $usuario->organizacao_id,
            'usuario_id' => $usuario->id,
            'substituiu_cartao' => $substitui,
            'executado_em' => now('UTC')->toIso8601ZuluString(),
            'origem' => 'artisan renvia:vincular-cartao',
        ]);

        $this->info('Cartão vinculado.');

        return self::SUCCESS;
    }

    /** Por que este usuário não pode receber um cartão, ou null se pode. */
    private function motivoDeRecusa(Usuario $usuario): ?string
    {
        if ($usuario->ehSuperadmin() || $usuario->organizacao_id === null) {
            return 'O superadmin não participa de coleta por RFID e não recebe cartão.';
        }

        if (! in_array($usuario->papel, ['admin', 'operador'], true)) {
            return 'Só admin e operador podem receber um cartão.';
        }

        if (! $usuario->ativo) {
            return 'O usuário está desativado. Ative a conta antes de vincular um cartão.';
        }

        if ($usuario->organizacao?->ativo !== true) {
            return 'A organização do usuário está desativada.';
        }

        return null;
    }

    /** Id do usuário DA MESMA ORGANIZAÇÃO que já tem este UID, ou null. */
    private function donoDoCartao(Usuario $usuario, string $uid): ?int
    {
        $id = Usuario::where('organizacao_id', $usuario->organizacao_id)->where('tag_rfid_uid', $uid)->value('id');

        return $id === null ? null : (int) $id;
    }
}
