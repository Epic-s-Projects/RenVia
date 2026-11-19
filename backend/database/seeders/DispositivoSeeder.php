<?php

namespace Database\Seeders;

use App\Models\Dispositivo;
use App\Models\Organizacao;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Cria o dispositivo real ESP32-001 e o token de autenticação dele.
 * Idempotente: a chave natural é (organizacao_id, codigo).
 *
 * Token (contrato §2): "<dispositivo_id>.<segredo>"; o banco guarda só o bcrypt do segredo.
 * O token em claro só existe no momento da criação: é impresso na saída e gravado em
 * storage/app/private/seed-tokens.txt (ignorado pelo Git, uso exclusivo de desenvolvimento).
 * Se o dispositivo já existe, o token NÃO é recriado nem rotacionado (a rotação é pela API de
 * dispositivos, POST /dispositivos/{id}/token).
 */
class DispositivoSeeder extends Seeder
{
    public const CODIGO = 'ESP32-001';

    public function run(): void
    {
        $organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();

        $existente = Dispositivo::where('organizacao_id', $organizacao->id)
            ->where('codigo', self::CODIGO)
            ->first();

        if ($existente) {
            $this->command?->info('Dispositivo já existe: '.self::CODIGO.' (token não alterado).');

            return;
        }

        // 32 bytes aleatórios em base64url (43 caracteres, sem ponto), como no contrato §2.3.
        // O hash depende só do segredo; o id só entra na montagem final do token.
        $segredo = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');

        $dispositivo = Dispositivo::create([
            'organizacao_id' => $organizacao->id,
            'codigo' => self::CODIGO,
            'tipo' => 'real',
            'token_hash' => Hash::make($segredo),
            // Valor deliberadamente não-versão: nenhum dispositivo reportou firmware ainda.
            // O payload de telemetria atualiza este campo.
            'firmware' => 'nao-reportado',
        ]);

        $token = "{$dispositivo->id}.{$segredo}";

        $this->gravarToken($token);

        $this->command?->info('Dispositivo criado: '.self::CODIGO);
        $this->command?->warn("Token (exibido UMA vez): {$token}");
        $this->command?->warn('Também gravado em storage/app/private/seed-tokens.txt.');
        $this->command?->warn('ATENÇÃO: esse arquivo contém segredo em claro e serve apenas para desenvolvimento.');
    }

    /** Mantém uma linha "<codigo> <token>" por dispositivo no arquivo. */
    private function gravarToken(string $token): void
    {
        $caminho = storage_path('app/private/seed-tokens.txt');

        $linhas = is_file($caminho) ? file($caminho, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) : [];
        $linhas = array_filter($linhas, fn (string $l) => ! str_starts_with($l, self::CODIGO.' '));
        $linhas[] = self::CODIGO.' '.$token;

        file_put_contents($caminho, implode("\n", $linhas)."\n", LOCK_EX);
    }
}
