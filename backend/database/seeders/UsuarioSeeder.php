<?php

namespace Database\Seeders;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * Cria superadmin, admin e operador de desenvolvimento.
 * Idempotente: a chave natural é o e-mail (UNIQUE no banco).
 *
 * As senhas vêm do .env (SEED_*_PASSWORD); não existe senha padrão no código.
 * O hash é feito pelo cast 'hashed' do Model Usuario.
 * E-mails com domínio .invalid não são segredo e ficam fixos aqui.
 */
class UsuarioSeeder extends Seeder
{
    public function run(): void
    {
        $organizacao = Organizacao::where('cnpj', OrganizacaoSeeder::CNPJ)->firstOrFail();

        $this->criar('superadmin@renvia.invalid', 'SEED_SUPERADMIN_PASSWORD', [
            'name' => 'Superadmin RenVia',
            'papel' => 'superadmin',
            'organizacao_id' => null, // superadmin é global (chk_usuarios_papel_organizacao)
        ]);

        $this->criar('admin@renvia.invalid', 'SEED_ADMIN_PASSWORD', [
            'name' => 'Admin FHO',
            'papel' => 'admin',
            'organizacao_id' => $organizacao->id,
        ]);

        $this->criar('operador@renvia.invalid', 'SEED_OPERADOR_PASSWORD', [
            'name' => 'Operador FHO',
            'papel' => 'operador',
            'organizacao_id' => $organizacao->id,
        ]);
    }

    private function criar(string $email, string $variavelSenha, array $dados): void
    {
        if (Usuario::where('email', $email)->exists()) {
            $this->command?->info("Usuário já existe: {$email}");

            return;
        }

        // A senha só é exigida quando o usuário precisa ser criado.
        $senha = env($variavelSenha);
        if (! is_string($senha) || $senha === '') {
            throw new RuntimeException(
                "Defina {$variavelSenha} no .env antes de rodar o seeder (senha não pode ser vazia)."
            );
        }

        Usuario::create($dados + ['email' => $email, 'password' => $senha]);

        $this->command?->info("Usuário criado: {$email} ({$dados['papel']})");
    }
}
